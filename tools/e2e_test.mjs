// Teste ponta a ponta de todas as telas (Playwright), com o Firestore simulado em memória
// (não toca no progresso real) e o relógio controlado (pra testar os timers sem esperar).
//   python3 -m http.server 8766 &            (na raiz do repo)
//   TREINO_KEY=... node tools/e2e_test.mjs   (BASE=http://... opcional)
// Precisa do pacote `playwright` (local ou global; com global use NODE_PATH=$(npm root -g)).
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = process.env.TREINO_KEY;
if (!KEY) throw new Error('defina TREINO_KEY');
const BASE = process.env.BASE || 'http://localhost:8766/';
const URL_ = BASE + '#k=' + KEY;
const NOW = new Date('2026-12-08T10:00:00-03:00'); // uma terça-feira

// ---------- plano (pra conferir nomes e conteúdo sem escrever nada disso aqui) ----------
async function decryptPlan(text = readFileSync(join(ROOT, 'data/plan.enc'), 'utf8')) {
  const bytes = Buffer.from(text.trim(), 'base64url');
  const k = await crypto.subtle.importKey('raw', Buffer.from(KEY, 'base64url'), 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, k, bytes.subarray(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
const PLAN = await decryptPlan();
const { owner, author } = PLAN.info;

// ---------- infraestrutura ----------
const results = [];
const ok = (name, cond, extra = '') => results.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra)]);
const errs = [];
const external = new Set();

const browser = await chromium.launch({ args: ['--no-sandbox'] });

function mockFirestore(db) {
  return async (route) => {
    const req = route.request();
    const path = req.url().split('/documents/')[1].split('?')[0];
    if (req.method() === 'GET') {
      return db[path]
        ? route.fulfill({ status: 200, body: JSON.stringify(db[path]), contentType: 'application/json' })
        : route.fulfill({ status: 404, body: '{}', contentType: 'application/json' });
    }
    if (req.method() === 'PATCH') {
      db[path] = JSON.parse(req.postData());
      return route.fulfill({ status: 200, body: req.postData(), contentType: 'application/json' });
    }
    return route.fulfill({ status: 403, body: '{}' });
  };
}

async function open(db, { url = URL_, state = null, sw = 'allow', init = null, viewport = { width: 390, height: 844 }, time = NOW, slowGet = 0 } = {}) {
  const ctx = await browser.newContext({
    viewport,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: sw,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  ctx.setDefaultTimeout(8000);
  await ctx.clock.install({ time });
  const mock = mockFirestore(db);
  await ctx.route('**firestore.googleapis.com**', async (route) => {
    // slowGet: a leitura da nuvem demora (internet ruim), em tempo real.
    if (slowGet && route.request().method() === 'GET') await new Promise((r) => setTimeout(r, slowGet));
    return mock(route);
  });
  if (state) await ctx.addInitScript((s) => localStorage.getItem('treino.state') || localStorage.setItem('treino.state', s), JSON.stringify(state));
  if (init) await ctx.addInitScript(init);
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
  pg.on('console', (m) => m.type() === 'error' && !/404|OperationError|net::ERR_INTERNET_DISCONNECTED/.test(m.text()) && errs.push('console: ' + m.text()));
  pg.on('request', (r) => {
    const h = new URL(r.url()).host;
    if (h !== new URL(BASE).host && !h.endsWith('firestore.googleapis.com')) external.add(h);
  });
  await pg.goto(url);
  await pg.waitForTimeout(1200);
  return { ctx, pg };
}

const txt = (pg, sel) => pg.locator(sel).first().innerText();
const count = (pg, sel) => pg.locator(sel).count();
const tap = async (pg, sel, wait = 250) => {
  await pg.locator(sel).first().click();
  await pg.waitForTimeout(wait);
};
const CARD = '#view > .stack .wcard-main'; // treinos da própria semana (fora da lista de pendências)
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const section = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    ok(`${name}: rodou até o fim`, false, e.message.split('\n').slice(0, process.env.DEBUG ? 30 : 1).join(' | '));
    if (process.env.DEBUG_SHOTS) await pg.screenshot({ path: `${process.env.DEBUG_SHOTS}/falha-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  }
};

// =====================================================================================
// 1. Fluxo principal (boas-vindas, semanas, marcar, pendências, histórico, dicas)
// =====================================================================================
const DB = {};
const { ctx, pg } = await open(DB);

await section('boas-vindas', async () => {
  ok('boas-vindas mostra o nome', (await txt(pg, '.welcome h1')).includes(owner));
  ok('rodapé com o autor', (await txt(pg, '.love')).includes(author));
  await pg.selectOption('#start-week', '2');
  await tap(pg, '[data-action=start]', 1300);
  const hero = flat(await txt(pg, '.hero'));
  ok('início na semana 2', hero.includes('Semana 2'), hero);
  ok('não cobra semana anterior ao começo', !hero.includes('semana passada'));
  ok('subiu pra nuvem', Object.keys(DB).length === 1);
  ok('saudação com o nome', (await txt(pg, '.greet h2')).includes(owner));
  ok('trilha das 12 semanas', (await count(pg, '.jdot')) === 12 && (await count(pg, '.jdot.is-now')) === 1);
  const sug = flat(await txt(pg, '.suggest'));
  ok('sugestão de hoje é a corrida de terça', /hoje/i.test(sug) && sug.includes('Intervalado 1:1'), sug);
});

await section('semana', async () => {
  await tap(pg, '.hero');
  ok('semana 2 tem 7 treinos', (await count(pg, '.wcard')) === 7);
  ok('semana 2 sem pendências herdadas', (await count(pg, '.carried')) === 0);
  ok('treino D com descrição', (await pg.locator('.wcard').nth(6).innerText()).includes('Membros inferiores'));
  await tap(pg, '[data-action=toggle-done]');
  ok('progresso 1/7', flat(await txt(pg, '.big-count')).includes('1 de 7'));
  await tap(pg, '[data-action=toggle-done]');
  ok('desmarcar volta pra 0/7', flat(await txt(pg, '.big-count')).includes('0 de 7'));
});

await section('exercícios e descanso', async () => {
  await tap(pg, '.wcard-main >> nth=3'); // Treino A
  const chips = await pg.locator('.rest-chip').allInnerTexts();
  const expected = PLAN.weeks[1].workouts[3].blocks.map((b) => b.rest);
  ok('cada bloco mostra o descanso do plano', chips.length === expected.length && chips.every((c, i) => c.includes(expected[i])), chips.join('|'));
  ok('explica o método do bloco (bi-set)', (await txt(pg, '.block >> nth=1')).includes('sem descanso entre eles'));
  await tap(pg, '.rest-chip >> nth=1');
  ok('descanso abre a contagem', (await count(pg, '.pill-rest')) === 1 && /^0:5\d|^1:00/.test(await txt(pg, '#rest-time')), await txt(pg, '#rest-time').catch(() => ''));
  await tap(pg, '[data-action=rest-add]');
  ok('+15s soma no descanso', /^1:1\d/.test(await txt(pg, '#rest-time')), await txt(pg, '#rest-time'));
  await ctx.clock.fastForward(76_000);
  await pg.waitForTimeout(300);
  ok('descanso avisa quando acaba', (await count(pg, '.pill-rest.is-done')) === 1);
  await ctx.clock.fastForward(5_000);
  await pg.waitForTimeout(300);
  ok('aviso de descanso some sozinho', (await count(pg, '.pill-rest')) === 0);
  await tap(pg, '.rest-chip >> nth=0');
  await tap(pg, '[data-action=rest-stop]');
  ok('dá pra fechar o descanso', (await count(pg, '.pill-rest')) === 0);

  const n = await count(pg, '[data-action=toggle-item]');
  for (let i = 0; i < n; i++) await tap(pg, `[data-action=toggle-item] >> nth=${i}`, 100);
  ok('todos os exercícios marcam o treino', (await txt(pg, '.sticky-cta')).includes('Feito'));
  await tap(pg, '[data-action=close-modal]', 150).catch(() => {});
  await pg.goBack();
  await pg.waitForTimeout(300);
  ok('volta pra semana com 1/7', flat(await txt(pg, '.big-count')).includes('1 de 7'));
});

await section('corrida e vídeo', async () => {
  await tap(pg, '.wcard-main >> nth=0');
  const steps = flat(await txt(pg, '.steps'));
  ok('passos da corrida (15x)', steps.includes('15x'), steps.slice(0, 80));
  await tap(pg, '.video-row');
  ok('player manda só a origem como referer', (await pg.locator('#modal iframe').getAttribute('referrerpolicy')) === 'strict-origin-when-cross-origin');
  ok('player sem cookies', (await pg.locator('#modal iframe').getAttribute('src')).startsWith('https://www.youtube-nocookie.com/embed/'));
  await pg.mouse.click(195, 60);
  await pg.waitForTimeout(200);
  ok('tocar fora fecha o vídeo', await pg.locator('#modal').isHidden());
  await pg.goBack();
  await pg.goBack();
  await pg.waitForTimeout(300);
  ok('volta pro início', (await count(pg, '.hero')) === 1);
});

await section('semana 12 e pendências', async () => {
  await tap(pg, '.week-row >> nth=11');
  const w12 = await txt(pg, '#view');
  ok('semana 12 tem a prova', w12.includes('Prova alvo 5 km'));
  ok('prova mostra a distância', /5 km \+ 10 min/.test(w12));
  ok('semana 12 tem 6 treinos', (await count(pg, '.wcard')) === 6);
  ok('semana futura não herda pendência', (await count(pg, '.carried')) === 0);
  await pg.goBack();
  await pg.waitForTimeout(200);

  await tap(pg, '.tab[data-tab=settings]');
  await pg.selectOption('[data-change=set-week]', '3');
  await pg.waitForTimeout(300);
  await tap(pg, '.tab[data-tab=home]');
  const hero = flat(await txt(pg, '.hero'));
  ok('início avisa das pendências', hero.includes('+6 da semana passada'), hero);
  await tap(pg, '.hero');
  ok('pendências aparecem fechadas na semana seguinte', (await count(pg, 'details.carried:not([open])')) === 1);
  await tap(pg, '.carried summary');
  await tap(pg, '.carried [data-action=toggle-done]');
  ok('lista de pendências continua aberta depois de marcar', (await count(pg, 'details.carried[open]')) === 1);
  await pg.goBack();
  await pg.waitForTimeout(200);
  const row = flat(await pg.locator('.week-row').nth(1).innerText());
  ok('pendência feita conta na semana dela (2/7)', row.includes('2/7'), row);
});

await section('histórico e dicas', async () => {
  await tap(pg, '.tab[data-tab=history]');
  ok('histórico conta 2 treinos', (await txt(pg, '.stat strong')) === '2');
  ok('histórico lista 2 treinos', (await count(pg, '.hist-item')) === 2);
  ok('calendário marca o dia de hoje', (await count(pg, '.cal-day.has.today')) === 1 && (await txt(pg, '.cal-day.has')).startsWith('8'));
  ok('calendário mostra o mês', /dezembro de 2026/i.test(await txt(pg, '.cal-head')));
  await tap(pg, '[data-action=cal]');
  ok('calendário volta um mês', /novembro de 2026/i.test(await txt(pg, '.cal-head')) && (await count(pg, '.cal-day.has')) === 0);
  await tap(pg, '.tab[data-tab=tips]');
  ok('dicas: 5 zonas', (await count(pg, '.zone-card')) === 5);
  ok('dicas: 3 vídeos', (await count(pg, '#view .video-row')) === 3);
});

// =====================================================================================
// 2. Editor visual
// =====================================================================================
await section('editor', async () => {
  await tap(pg, '.tab[data-tab=home]');
  await tap(pg, '.week-row >> nth=2');
  await tap(pg, '[data-action=toggle-edit]');
  await tap(pg, '[data-action=new-workout]');
  ok('editor abre com um bloco em branco', (await count(pg, '.ed-block')) === 1 && (await count(pg, 'textarea')) === 0);
  await tap(pg, '#edit-form button.btn-main');
  ok('não salva sem nome', (await count(pg, '#edit-form')) === 1);
  await pg.fill('[data-f="title"]', '<img src=x onerror="window.__x=1">Teste');
  await pg.fill('[data-f="blocks.0.name"]', 'Bloco A');
  await pg.selectOption('[data-f="blocks.0.rest"]', '45 seg');
  await pg.fill('[data-f="blocks.0.items.0.name"]', 'Agachamento');
  await pg.fill('[data-f="blocks.0.items.0.detail"]', '3 x 10');
  await tap(pg, '[data-ed=video-item]');
  await pg.fill('[data-f="blocks.0.items.0.video"]', 'javascript:alert(1)');
  await tap(pg, '[data-ed=add-item]');
  ok('novo exercício já vem com o foco', await pg.evaluate(() => document.activeElement?.dataset.f === 'blocks.0.items.1.name'));
  await pg.fill('[data-f="blocks.0.items.1.name"]', 'Prancha');
  await pg.fill('[data-f="blocks.0.items.1.detail"]', '30 seg');
  await tap(pg, '[data-ed=video-item] >> nth=1');
  await pg.fill('[data-f="blocks.0.items.1.video"]', 'https://www.youtube.com/watch?v=dL8YAQLmKDY');
  await tap(pg, '[data-ed=up-item] >> nth=1');
  ok('mover exercício pra cima', (await pg.inputValue('[data-f="blocks.0.items.0.name"]')) === 'Prancha' && (await pg.inputValue('[data-f="blocks.0.items.1.detail"]')) === '3 x 10');
  await tap(pg, '[data-ed=add-block]');
  await pg.fill('[data-f="blocks.1.items.0.name"]', 'Alongamento');
  await tap(pg, '#edit-form button.btn-main', 400);
  ok('texto digitado não vira código', (await pg.evaluate('window.__x')) !== 1);
  ok('treino novo aparece na semana', (await count(pg, '.wcard')) === 8);
  await tap(pg, '[data-action=toggle-edit]');
  await pg.locator('.wcard-main').last().click();
  await pg.waitForTimeout(300);
  ok('treino novo: 2 blocos, 3 exercícios', (await count(pg, '.block')) === 2 && (await count(pg, '.item')) === 3);
  ok('link perigoso é descartado (só 1 vídeo)', (await count(pg, '.items .mini-play')) === 1);
  ok('descanso escolhido aparece', (await txt(pg, '.rest-chip')).includes('45 seg'));

  // marca "Agachamento" (2º), depois inverte a ordem no editor: a marcação acompanha o exercício
  await tap(pg, '[data-action=toggle-item] >> nth=1');
  await pg.goBack();
  await pg.waitForTimeout(200);
  await tap(pg, '[data-action=toggle-edit]');
  await pg.locator('.wcard-main').last().click();
  await pg.waitForTimeout(300);
  ok('tocar no treino em modo edição abre o editor', (await count(pg, '#edit-form')) === 1);
  await tap(pg, '[data-ed=down-item] >> nth=0');
  await tap(pg, '#edit-form button.btn-main', 400);
  await tap(pg, '[data-action=toggle-edit]');
  await pg.locator('.wcard-main').last().click();
  await pg.waitForTimeout(300);
  const first = pg.locator('.item').first();
  ok('marcação acompanha o exercício ao reordenar', (await first.innerText()).includes('Agachamento') && (await first.getAttribute('class')).includes('on'));
  await pg.goBack();
  await pg.waitForTimeout(200);

  // corrida: muda as repetições e o nome, os passos continuam
  await tap(pg, '[data-action=toggle-edit]');
  await tap(pg, '.wcard-tools [data-action=edit-workout]');
  ok('corrida abre com etapas', (await count(pg, '.stepper')) === 3 && (await txt(pg, '.stepper output >> nth=1')) === '16x');
  await tap(pg, '[data-ed=reps-minus] >> nth=1');
  await pg.fill('[data-f="title"]', 'Intervalado 1:1 ✨');
  await tap(pg, '#edit-form button.btn-main', 400);
  await tap(pg, '[data-action=toggle-edit]');
  await tap(pg, CARD);
  ok('corrida editada mantém os passos', (await count(pg, '.steps')) === 1 && (await txt(pg, '.wo-head')).includes('✨') && flat(await txt(pg, '.steps')).includes('15x'));
  await pg.goBack();
  await pg.waitForTimeout(200);

  // reordenar treinos
  await tap(pg, '[data-action=toggle-edit]');
  await tap(pg, '[data-action=move-workout][data-d="1"]');
  ok('reordenar treinos da semana', (await pg.locator('.wcard').first().innerText()).includes('Intervalado 2:1'));

  // voltar ao original
  await tap(pg, '[data-action=restore-week]');
  await tap(pg, '[data-confirm="1"]', 300);
  ok('voltar ao original: 7 treinos', (await count(pg, '.wcard')) === 7 && (await pg.locator('.wcard').first().innerText()).includes('Intervalado 1:1'));
  await tap(pg, '[data-action=toggle-edit]');
  await pg.goBack();
  await pg.waitForTimeout(200);
});

await section('criar semana', async () => {
  const before = await count(pg, '.week-row');
  await tap(pg, '[data-action=add-week]');
  await pg.mouse.click(195, 60);
  await pg.waitForTimeout(300);
  ok('tocar fora cancela a semana nova', (await count(pg, '.week-row')) === before);
  await tap(pg, '[data-action=add-week]');
  await tap(pg, '[data-choose=copy]', 300);
  ok('semana 13 criada copiando a 12 (6 treinos)', (await count(pg, '.wcard')) === 6, await txt(pg, '#top-title'));
  await tap(pg, '[data-action=toggle-edit]');
  await pg.locator('.wcard-main').nth(4).click(); // Treino C copiado
  await pg.waitForTimeout(300);
  ok('semana copiada mantém o circuito com timer', (await count(pg, '.block [data-action=timer-start]')) === 1);
  await pg.goBack();
  await pg.waitForTimeout(200);
  await tap(pg, '[data-action=toggle-edit]');
  await tap(pg, '[data-action=delete-week]');
  await tap(pg, '[data-confirm="1"]', 300);
  ok('semana 13 apagada', (await count(pg, '.week-row')) === before);
});

// =====================================================================================
// 3. Timers guiados (corrida e HIIT), com o relógio controlado
// =====================================================================================
await section('timer de corrida', async () => {
  await tap(pg, '.week-row >> nth=2');
  await tap(pg, `${CARD} >> nth=1`); // Intervalado 2:1: 5 + 12x(2+1) + 5 = 46 min
  await tap(pg, '[data-action=timer-start]', 400);
  ok('timer abre na primeira etapa', (await txt(pg, '.timer-label')) === 'Aquecimento' && /^(5:00|4:59)$/.test(await txt(pg, '#t-time')), await txt(pg, '#t-time'));
  ok('timer esconde as abas', await pg.locator('#tabs').isHidden());
  ok('timer mostra o que vem depois', flat(await txt(pg, '.timer-next')).includes('Corrida · 2 min'));
  await ctx.clock.runFor(10_000);
  ok('contagem anda', /^4:(49|50)$/.test(await txt(pg, '#t-time')), await txt(pg, '#t-time'));
  await tap(pg, '[data-action=timer-toggle]');
  await ctx.clock.runFor(30_000);
  ok('pausa segura o tempo', /^4:(49|50)$/.test(await txt(pg, '#t-time')) && (await count(pg, '.timer.is-paused')) === 1);
  await tap(pg, '[data-action=timer-toggle]');
  await tap(pg, '[data-action=timer-next]');
  ok('pular vai pra corrida', (await txt(pg, '.timer-label')) === 'Corrida' && flat(await txt(pg, '.timer-count')).includes('Repetição 1 de 12'));
  await tap(pg, '[data-action=timer-prev]');
  ok('voltar retorna uma etapa', (await txt(pg, '.timer-label')) === 'Aquecimento');
  await tap(pg, '[data-action=timer-next]');

  // tela apagada por 7 min: ao voltar, está na etapa certa (2+1+2+1 = 6 min -> 3ª repetição, corrida, 1 min dentro)
  await ctx.clock.fastForward(7 * 60_000);
  await pg.waitForTimeout(300);
  ok('depois de um tempo parado, cai na etapa certa', flat(await txt(pg, '.timer-count')).includes('Repetição 3 de 12') && (await txt(pg, '.timer-label')) === 'Corrida' && /^(1:00|0:59)$/.test(await txt(pg, '#t-time')), flat(await txt(pg, '.timer')).slice(0, 80));

  // sai da tela: o aviso flutuante leva de volta
  await pg.goBack();
  await pg.waitForTimeout(300);
  ok('fora do timer aparece o atalho pra voltar', (await count(pg, '.pill-timer')) === 1 && (await count(pg, '[data-action=timer-open]')) === 2);
  // recarrega: o timer continua
  await pg.reload();
  await pg.waitForTimeout(1200);
  ok('timer sobrevive a recarregar a página', (await count(pg, '.pill-timer')) === 1);
  await tap(pg, '.pill-timer');
  ok('atalho abre o timer', (await count(pg, '.timer')) === 1 && (await txt(pg, '.timer-label')) === 'Corrida');

  // vai até o fim
  await ctx.clock.runFor(60 * 60_000);
  await pg.waitForTimeout(400);
  ok('fim do timer comemora', (await count(pg, '.timer-done')) === 1);
  await tap(pg, '[data-action=timer-close]', 400);
  ok('timer concluído marca o treino', (await txt(pg, '.sticky-cta')).includes('Feito'));
  ok('timer encerrado some', (await count(pg, '.pill-timer')) === 0 && (await pg.evaluate(() => localStorage.getItem('treino.timer'))) === null);
  await pg.goBack();
  await pg.waitForTimeout(200);
});

await section('timer do HIIT', async () => {
  await tap(pg, `${CARD} >> nth=5`); // Treino C
  ok('HIIT explica os 10 seg de intervalo', (await txt(pg, '.block .note')).includes('10 seg de intervalo'));
  await tap(pg, '.block [data-action=timer-start]', 400);
  const phases = 1 + PLAN.weeks[2].workouts[5].blocks[0].hiit.rounds * 16 - 1;
  ok('HIIT começa com 5 seg de preparo', (await txt(pg, '.timer-label')) === 'Prepara' && flat(await txt(pg, '.timer-count')).includes(`de ${phases}`), flat(await txt(pg, '.timer-count')));
  await ctx.clock.fastForward(6_000);
  await pg.waitForTimeout(300);
  ok('HIIT: 20 seg de exercício', (await txt(pg, '.timer-label')) === 'Abdominal crunch' && /^0:(19|20)$/.test(await txt(pg, '#t-time')));
  await ctx.clock.fastForward(20_000);
  await pg.waitForTimeout(300);
  ok('HIIT: 10 seg de intervalo', (await txt(pg, '.timer-label')) === 'Respira' && /^0:(09|10)$/.test(await txt(pg, '#t-time')), await txt(pg, '#t-time'));
  await tap(pg, '[data-action=pref][data-k=voice]');
  ok('dá pra desligar a voz no timer', (await pg.evaluate(() => JSON.parse(localStorage.getItem('treino.prefs')).voice)) === false);
  await tap(pg, '[data-action=timer-stop]');
  await tap(pg, '[data-confirm="0"]');
  ok('cancelar o encerramento mantém o timer', (await count(pg, '.timer')) === 1);
  await ctx.clock.runFor(20 * 60_000);
  await pg.waitForTimeout(400);
  ok('HIIT termina sozinho', (await count(pg, '.timer-done')) === 1);
  await tap(pg, '[data-action=timer-close]', 400);
  ok('HIIT concluído marca exercícios e treino', (await count(pg, '.item.on')) === 4 && (await txt(pg, '.sticky-cta')).includes('Feito'));
  await pg.goBack();
  await pg.goBack();
  await pg.waitForTimeout(300);
});

await section('timer da prova (cronômetro)', async () => {
  await tap(pg, '.week-row >> nth=11');
  await tap(pg, `${CARD} >> nth=1`);
  await tap(pg, '[data-action=timer-start]', 300);
  await tap(pg, '[data-action=timer-next]');
  ok('prova vira cronômetro (conta pra cima)', (await txt(pg, '.timer-label')) === 'Prova' && (await count(pg, '.tr-fg.is-free')) === 1);
  await ctx.clock.fastForward(31 * 60_000);
  await pg.waitForTimeout(300);
  ok('cronômetro não troca de etapa sozinho', (await txt(pg, '.timer-label')) === 'Prova' && /^31:0\d$/.test(await txt(pg, '#t-time')), await txt(pg, '#t-time'));
  await tap(pg, '.timer .btn-main');
  ok('"Terminei" vai pro desaquecimento', (await txt(pg, '.timer-label')) === 'Desaquecimento');
  await tap(pg, '[data-action=timer-stop]');
  await tap(pg, '[data-confirm="1"]', 400);
  ok('encerrar não marca o treino', (await txt(pg, '.sticky-cta')).includes('Marcar treino como feito'));
  await pg.goBack();
  await pg.goBack();
  await pg.waitForTimeout(300);
});

// =====================================================================================
// 4. Comemoração, nuvem, segundo aparelho, apagar, offline, cadeado
// =====================================================================================
await section('semana completa', async () => {
  await tap(pg, '.week-row >> nth=2');
  const pending = '#view > .stack [data-action=toggle-done][aria-pressed=false]';
  const left = await count(pg, pending);
  for (let i = 0; i < left; i++) await tap(pg, pending, 120);
  ok('semana completa abre a comemoração', (await count(pg, '.sheet-party')) === 1 && (await txt(pg, '.sheet-party')).includes('Semana 3 completa'));
  await tap(pg, '.sheet-party [data-action=close-modal]');
  await pg.goBack();
  await pg.waitForTimeout(200);
  ok('trilha marca a semana completa', (await count(pg, '.jdot.is-done')) === 1);
});

await section('nuvem e segundo aparelho', async () => {
  await pg.waitForTimeout(1300);
  const { ctx: c2, pg: pg2 } = await open(DB);
  await pg2.waitForTimeout(800);
  const hero2 = (await count(pg2, '.hero')) ? flat(await txt(pg2, '.hero')) : 'sem início';
  ok('segundo aparelho recebe o progresso (semana 3)', hero2.includes('Semana 3'), hero2);
  await tap(pg2, '.tab[data-tab=history]');
  ok('segundo aparelho vê o histórico', (await count(pg2, '.hist-item')) === 9, await count(pg2, '.hist-item'));
  await c2.close();
  const raw = JSON.stringify(DB);
  ok('nuvem não guarda nada legível', [owner, author, 'Treino', 'done', 'startDate', 'corrida'].every((w) => !raw.includes(w)));
  const doc = Object.values(DB)[0];
  ok('documento na nuvem só tem data e updatedAt', Object.keys(doc.fields).sort().join() === 'data,updatedAt' && /^[0-9a-f]{40}$/.test(Object.keys(DB)[0].split('/')[1]));
});

await section('apagar e offline', async () => {
  await tap(pg, '.tab[data-tab=settings]');
  ok('ajustes: som, voz e vibração', (await count(pg, '.switch-row')) >= 2);
  await tap(pg, '[data-action=copy-link]');
  ok('copiar link traz a chave', (await pg.evaluate(() => navigator.clipboard.readText())).endsWith('#k=' + KEY));
  await tap(pg, '[data-action=reset]');
  await tap(pg, '[data-confirm="1"]', 300);
  await tap(pg, '.tab[data-tab=history]');
  ok('apagar limpa o histórico', (await count(pg, '.hist-item')) === 0);
  await pg.waitForTimeout(500);
  await ctx.setOffline(true);
  await pg.reload();
  await pg.waitForTimeout(1500);
  ok('abre sem internet (cache do service worker)', await pg.locator('.tabs').isVisible());
  ok('sem internet: fontes e telas continuam', (await pg.evaluate(() => document.fonts.check('600 20px Fredoka'))) === true);
  await ctx.setOffline(false);
});

await section('cadeado', async () => {
  const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pg3 = await c3.newPage();
  await pg3.goto(BASE);
  await pg3.waitForTimeout(800);
  ok('sem chave: tela de cadeado', (await count(pg3, '#key-form')) === 1);
  const html = await pg3.content();
  ok('cadeado não mostra nomes', !html.includes(owner) && !html.includes(author));
  await pg3.goto(BASE + '#k=' + 'A'.repeat(43));
  await pg3.reload();
  await pg3.waitForTimeout(800);
  ok('chave errada: avisa e não abre', (await count(pg3, '#key-form')) === 1 && (await txt(pg3, '.welcome')).includes('não abriu'));
  await c3.close();
});
await ctx.close();

// =====================================================================================
// 5. Compatibilidade com o progresso já salvo e segurança
// =====================================================================================
await section('progresso antigo', async () => {
  // Estado no formato da 1ª versão: semana 1 editada (sem descanso nos blocos), treinos marcados.
  const w1 = structuredClone(PLAN.weeks[0]);
  for (const x of w1.workouts) for (const b of x.blocks || []) (delete b.rest, delete b.hiit);
  const old = {
    v: 1,
    updatedAt: NOW.getTime() - 3600_000,
    startDate: '2026-12-07',
    trackFrom: 1,
    done: { 's1-corrida-1': '2026-12-07T21:00:00.000Z', 's1-treino-a': '2026-12-07T22:00:00.000Z' },
    checks: { 's1-treino-b': { '1-0': true } },
    weeks: { 1: w1 },
  };
  const db = {};
  const { ctx: c4, pg: p4 } = await open(db, { state: old, sw: 'block' });
  ok('progresso antigo abre direto no início', flat(await txt(p4, '.hero')).includes('Semana 1') && flat(await txt(p4, '.hero')).includes('5 treinos pendentes'), flat(await txt(p4, '.hero').catch(() => '')));
  await tap(p4, '.hero');
  ok('treinos marcados continuam marcados', (await count(p4, '.wcard.is-done')) === 2);
  await tap(p4, '.wcard-main >> nth=4');
  ok('exercício marcado continua marcado', (await count(p4, '.item.on')) === 1);
  ok('semana editada na versão antiga ganha os descansos', (await count(p4, '.rest-chip')) === 6 && (await txt(p4, '.rest-chip >> nth=5')).includes('90 seg'));
  await c4.close();
});

await section('segurança', async () => {
  const res = await fetch(BASE);
  const html = await res.text();
  ok('página tem política de segurança (CSP)', /Content-Security-Policy/.test(html) && /script-src 'self'/.test(html));
  ok('nenhum pedido pra fora (só o app e a nuvem)', external.size === 0 || [...external].every((h) => h.includes('youtube-nocookie.com')), [...external].join(','));
  ok('todo bloco de musculação tem descanso', PLAN.weeks.every((w) => w.workouts.every((x) => (x.blocks || []).every((b) => b.rest))));

  // Arquivos públicos: sem nomes, sem a chave, sem dados pessoais.
  const files = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      if (['.git', 'node_modules'].includes(f)) continue;
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|mjs|py|html|css|json|webmanifest|md|rules|enc)$/.test(f) || f === '.gitignore') files.push(p);
    }
  };
  walk(ROOT);
  const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
  ok('arquivos públicos sem os nomes', !new RegExp(`\\b(${owner}|${author})\\b`, 'i').test(all));
  ok('arquivos públicos sem a chave', !all.includes(KEY));
  ok('arquivos públicos sem CPF, e-mail ou telefone', !/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(all) && !/[\w.+-]+@(?!anthropic)[\w-]+\.(com|br|net|org)\b/i.test(all) && !/\(?\b\d{2}\)?\s?9\d{4}[-\s]?\d{4}\b/.test(all));
  const rules = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');
  ok('regras da nuvem continuam fechadas', /allow list, delete: if false/.test(rules) && /hasOnly\(\['data', 'updatedAt'\]\)/.test(rules) && !/allow (read|write)/.test(rules));
});

// =====================================================================================
// 6. Caça a bugs: cada teste aqui reproduz uma falha que já existiu
// =====================================================================================
const cloudState = async (db) => decryptPlan(Object.values(db)[0].fields.data.stringValue);
const doneCount = (pg) => pg.locator('#view > .stack .wcard.is-done').count();
const HEART = '#view > .stack [data-action=toggle-done]';
const startAt = async (pg, week) => {
  await pg.selectOption('#start-week', String(week));
  await tap(pg, '[data-action=start]', 1500);
};

await section('dois aparelhos ao mesmo tempo', async () => {
  const db = {};
  const a = await open(db, { sw: 'block' });
  await startAt(a.pg, 1);
  const b = await open(db, { sw: 'block' });
  ok('aparelho B recebe o começo do A', (await count(b.pg, '.hero')) === 1);
  // A fica sem internet e marca o 1º treino; B, com internet, marca o 2º.
  await a.ctx.setOffline(true);
  await tap(a.pg, '.hero');
  await tap(a.pg, `${HEART} >> nth=0`, 1200);
  await tap(b.pg, '.hero');
  await tap(b.pg, `${HEART} >> nth=1`, 1500);
  ok('nuvem tem o treino do B', Object.keys((await cloudState(db)).done).length === 1);
  await a.ctx.setOffline(false);
  await a.pg.waitForTimeout(1500);
  const merged = await cloudState(db);
  ok('A voltou e não apagou o treino do B (nuvem com os dois)', Object.keys(merged.done).length === 2, JSON.stringify(merged.done));
  ok('A mostra os dois treinos', (await doneCount(a.pg)) === 2, await doneCount(a.pg));
  await tap(b.pg, '.tab[data-tab=settings]');
  await tap(b.pg, '[data-action=sync-now]', 800);
  await tap(b.pg, '.tab[data-tab=home]');
  await tap(b.pg, '.hero');
  ok('B também fica com os dois', (await doneCount(b.pg)) === 2, await doneCount(b.pg));

  // Os dois editam offline coisas diferentes e os dois desmarcam/mexem: nada marcado some.
  await a.ctx.setOffline(true);
  await b.ctx.setOffline(true);
  await tap(a.pg, `${HEART} >> nth=2`, 300);
  await tap(b.pg, `${HEART} >> nth=3`, 300);
  await a.ctx.setOffline(false);
  await a.pg.waitForTimeout(1500);
  await b.ctx.setOffline(false);
  await b.pg.waitForTimeout(1800);
  ok('dois offline ao mesmo tempo: nuvem fica com os quatro', Object.keys((await cloudState(db)).done).length === 4, JSON.stringify((await cloudState(db)).done));
  ok('B mostra os quatro', (await doneCount(b.pg)) === 4, await doneCount(b.pg));
  await a.ctx.close();
  await b.ctx.close();

  // Relógio errado: C está uma hora atrasado, marca um treino; D (relógio certo) não pode passar por cima.
  const c = await open(db, { sw: 'block', time: new Date(NOW.getTime() - 3600_000) });
  await tap(c.pg, '.hero');
  await tap(c.pg, `${HEART} >> nth=4`, 1500);
  ok('aparelho com relógio atrasado consegue salvar', Object.keys((await cloudState(db)).done).length === 5);
  const d = await open(db, { sw: 'block' });
  await tap(d.pg, '.hero');
  ok('outro aparelho recebe o treino do relógio atrasado', (await doneCount(d.pg)) === 5, await doneCount(d.pg));
  await tap(d.pg, `${HEART} >> nth=5`, 1500);
  await c.pg.evaluate(() => window.dispatchEvent(new Event('online')));
  await c.pg.waitForTimeout(1200);
  ok('e o atrasado recebe de volta', (await doneCount(c.pg)) === 6, await doneCount(c.pg));
  ok('nuvem termina com os seis', Object.keys((await cloudState(db)).done).length === 6);
  await c.ctx.close();
  await d.ctx.close();
});

await section('aparelho novo com internet lenta', async () => {
  const db = {};
  const a = await open(db, { sw: 'block' });
  await startAt(a.pg, 3);
  await tap(a.pg, '.hero');
  await tap(a.pg, `${HEART} >> nth=0`, 1500);
  await a.ctx.close();
  // Aparelho novo: a nuvem demora 3 s pra responder e ela toca em "Bora começar" antes.
  const n = await open(db, { sw: 'block', slowGet: 3000 });
  ok('aparelho novo ainda está nas boas-vindas', (await count(n.pg, '[data-action=start]')) === 1);
  await n.pg.selectOption('#start-week', '9');
  await n.pg.locator('[data-action=start]').click();
  await n.pg.waitForTimeout(4500);
  const hero = flat(await txt(n.pg, '.hero'));
  ok('progresso da nuvem ganha do "começar do zero"', hero.includes('Semana 3'), hero);
  const st = await cloudState(db);
  ok('nuvem continua com o treino feito e a semana certa', Object.keys(st.done).length === 1 && st.trackFrom === 3, JSON.stringify([st.done, st.trackFrom]));
  await n.ctx.close();

  // Celular que perdeu a cópia local (mas lembra que já sincronizou) não sobe um estado vazio.
  const lost = await open(db, { sw: 'block', init: () => localStorage.getItem('treino.synced') || localStorage.setItem('treino.synced', '1') });
  await lost.pg.waitForTimeout(800);
  ok('cópia local perdida: recupera da nuvem em vez de apagar', Object.keys((await cloudState(db)).done).length === 1 && (await count(lost.pg, '.hero')) === 1);
  await lost.ctx.close();
});

await section('editor: Enter e sair sem salvar', async () => {
  const db = {};
  const e = await open(db, { sw: 'block' });
  await startAt(e.pg, 1);
  await tap(e.pg, '.hero');
  await tap(e.pg, '[data-action=toggle-edit]');
  await tap(e.pg, '[data-action=new-workout]');
  await tap(e.pg, '#back-btn');
  ok('sair sem ter mexido não pergunta nada', (await count(e.pg, '#edit-form')) === 0 && (await e.pg.locator('#modal').isHidden()));
  await tap(e.pg, '[data-action=new-workout]');
  await e.pg.locator('[data-f="title"]').pressSequentially('Treino X');
  await e.pg.keyboard.press('Enter');
  await e.pg.waitForTimeout(300);
  ok('Enter não salva o treino', (await count(e.pg, '#edit-form')) === 1);
  ok('Enter pula pro próximo campo', await e.pg.evaluate(() => document.activeElement?.dataset.f === 'subtitle'));
  await tap(e.pg, '#back-btn');
  ok('voltar com mudança pergunta antes', (await count(e.pg, '#modal [data-confirm]')) === 2);
  await tap(e.pg, '#modal [data-confirm="0"]');
  ok('cancelar mantém o que ela digitou', (await e.pg.inputValue('[data-f="title"]')) === 'Treino X');
  await e.pg.goBack();
  await e.pg.waitForTimeout(400);
  ok('botão voltar do celular também pergunta', (await count(e.pg, '#modal [data-confirm]')) === 2 && (await count(e.pg, '#edit-form')) === 1);
  await e.pg.goBack(); // voltar de novo com a pergunta aberta: fecha a pergunta e pergunta outra vez
  await e.pg.waitForTimeout(400);
  ok('voltar duas vezes não escapa da pergunta', (await count(e.pg, '#modal [data-confirm]')) === 2 && (await e.pg.inputValue('[data-f="title"]')) === 'Treino X');
  await tap(e.pg, '#modal [data-confirm="1"]', 500);
  ok('confirmar sai da edição sem salvar', (await count(e.pg, '#edit-form')) === 0 && (await count(e.pg, '.wcard')) === 7, await count(e.pg, '.wcard'));
  // Trocar de aba no meio da edição também pergunta.
  await tap(e.pg, '[data-action=new-workout]');
  await e.pg.fill('[data-f="title"]', 'Treino Y');
  await tap(e.pg, '.tab[data-tab=history]');
  ok('trocar de aba com mudança pergunta', (await count(e.pg, '#modal [data-confirm]')) === 2);
  await tap(e.pg, '#modal [data-confirm="0"]');
  await e.pg.fill('[data-f="blocks.0.items.0.name"]', 'Prancha');
  await tap(e.pg, '#edit-form button.btn-main', 500);
  ok('salvar não pergunta e guarda o treino', (await e.pg.locator('#modal').isHidden()) && (await count(e.pg, '.wcard')) === 8);

  // Semanas criadas: só a última pode ser apagada (senão a numeração fica com buraco).
  await tap(e.pg, '.tab[data-tab=home]');
  for (const _ of [1, 2]) {
    await tap(e.pg, '[data-action=add-week]');
    await tap(e.pg, '[data-choose=blank]');
    await tap(e.pg, '.tab[data-tab=home]');
  }
  await tap(e.pg, '[data-action=open-week][data-n="13"].week-row');
  await tap(e.pg, '[data-action=toggle-edit]');
  ok('semana 13 (do meio) não pode ser apagada', (await count(e.pg, '[data-action=delete-week]')) === 0);
  await tap(e.pg, '.tab[data-tab=home]');
  await tap(e.pg, '[data-action=open-week][data-n="14"].week-row');
  await tap(e.pg, '[data-action=toggle-edit]');
  ok('semana 14 (a última) pode', (await count(e.pg, '[data-action=delete-week]')) === 1);
  await e.ctx.close();
});

await section('timer que terminou com o app parado', async () => {
  const db = {};
  const t = await open(db, { sw: 'block' });
  await startAt(t.pg, 1);
  await tap(t.pg, '.hero');
  await tap(t.pg, `${CARD} >> nth=0`);
  await tap(t.pg, '[data-action=timer-start]', 400);
  await t.ctx.clock.runFor(20_000);
  await t.ctx.clock.fastForward(3 * 3600_000); // celular dormiu por 3 horas
  await t.pg.waitForTimeout(400);
  ok('não comemora nem marca sozinho', (await txt(t.pg, '.timer-done h1')).includes('chegou ao fim') && Object.keys((await t.pg.evaluate(() => JSON.parse(localStorage.getItem('treino.state')).done))).length === 0, await txt(t.pg, '.timer-done h1').catch(() => ''));
  await tap(t.pg, '[data-action=timer-close]', 500);
  ok('"ainda não" volta pro treino sem marcar', (await count(t.pg, '.btn-done')) === 0 && (await count(t.pg, '[data-action=timer-start]')) === 1);
  await tap(t.pg, '[data-action=timer-start]', 400);
  await t.ctx.clock.fastForward(3 * 3600_000);
  await t.pg.waitForTimeout(400);
  await tap(t.pg, '[data-action=timer-confirm]', 500);
  ok('"fiz sim" marca o treino', (await count(t.pg, '.btn-done')) === 1);
  // Com ela em outra tela: avisa, encerra e não marca.
  await t.pg.goBack();
  await tap(t.pg, `${CARD} >> nth=1`);
  await tap(t.pg, '[data-action=timer-start]', 400);
  await t.pg.goBack();
  await t.pg.waitForTimeout(300);
  await t.ctx.clock.fastForward(3 * 3600_000);
  await t.pg.waitForTimeout(400);
  const doneNow = Object.keys(await t.pg.evaluate(() => JSON.parse(localStorage.getItem('treino.state')).done)).length;
  ok('em outra tela: some o timer e não marca', (await count(t.pg, '.pill-timer')) === 0 && doneNow === 1, doneNow);

  const calc = await t.pg.evaluate(async () => {
    const { runMinutes } = await import('./js/plan.js');
    const { mergeStates } = await import('./js/store.js');
    const m = mergeStates(
      { startDate: '2026-11-30', trackFrom: 2, done: { a: '2026-12-01T10:00:00Z', b: '2026-12-02T10:00:00Z' }, checks: { x: { '0-0': true } }, weeks: { 13: { n: 13, workouts: [] } } },
      { startDate: '2026-12-07', trackFrom: 1, done: { b: '2026-12-01T09:00:00Z', c: '2026-12-03T10:00:00Z' }, checks: { x: { '0-1': true, '0-2': false } }, weeks: { 14: { n: 14, workouts: [] } } },
      false
    );
    return {
      seg: runMinutes({ steps: [{ reps: 8, dur: '30 seg', pair: { dur: '30 seg' } }, { reps: 1, dur: '5 min' }, { reps: 1, dur: '5 km' }] }),
      frac: runMinutes({ steps: [{ reps: 2, dur: '2,5 min' }] }),
      m,
    };
  });
  ok('etapas em segundos contam como segundos no total', calc.seg === 13 && calc.frac === 5, JSON.stringify([calc.seg, calc.frac]));
  ok('juntar estados: une os feitos (data mais antiga), os marcados e as semanas', Object.keys(calc.m.done).join() === 'a,b,c' && calc.m.done.b.includes('T09') && calc.m.checks.x['0-0'] && calc.m.checks.x['0-1'] && !calc.m.checks.x['0-2'] && calc.m.weeks[13] && calc.m.weeks[14] && calc.m.startDate === '2026-11-30' && calc.m.trackFrom === 2, JSON.stringify(calc.m));
  await t.ctx.close();
});

await section('tela pequena (320 px)', async () => {
  const db = {};
  const s = await open(db, { sw: 'block', viewport: { width: 320, height: 568 } });
  const overflow = (where) =>
    s.pg.evaluate((where) => {
      const out = [];
      for (const el of document.querySelectorAll('#view *, #tabs *, .topbar *, #float *, #modal *')) {
        if (el.closest('.fly-heart, svg, details:not([open]) > :not(summary)')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${where}: ${el.tagName}.${String(el.className).slice(0, 30)} ${Math.round(r.left)}..${Math.round(r.right)}`);
      }
      return out.slice(0, 3);
    }, where);
  const bad = [];
  const check = async (where) => bad.push(...(await overflow(where)));
  await check('boas-vindas');
  await startAt(s.pg, 6);
  await check('início');
  const dots = await s.pg.evaluate(() => [...document.querySelectorAll('.jdot:not(.is-now)')].map((d) => d.getBoundingClientRect()).map((r) => [r.left, r.right, r.width]));
  ok('bolinhas da trilha não se encostam', dots.every((d, i) => i === 0 || d[0] >= dots[i - 1][1] - 0.5 || d[0] - dots[i - 1][1] > 10) && dots.every((d) => d[2] >= 14), JSON.stringify(dots.map((d) => d.map(Math.round))));
  await tap(s.pg, '.hero');
  await check('semana');
  await tap(s.pg, '[data-action=toggle-edit]');
  await check('semana em edição');
  await tap(s.pg, `[data-action=edit-workout] >> nth=0`);
  await check('editor de corrida');
  await s.pg.goBack();
  await tap(s.pg, '.wcard-main >> nth=4');
  await check('editor de musculação');
  const segs = await s.pg.evaluate(() => [...document.querySelectorAll('.seg button')].map((b) => Math.round(b.getBoundingClientRect().height)));
  ok('nomes dos tipos de treino não quebram no meio', new Set(segs).size === 1, segs.join());
  await s.pg.goBack();
  await tap(s.pg, '[data-action=toggle-edit]');
  await tap(s.pg, `${CARD} >> nth=4`);
  await tap(s.pg, '.rest-chip >> nth=0');
  await check('musculação com descanso');
  await s.pg.goBack();
  await tap(s.pg, `${CARD} >> nth=0`);
  await check('corrida');
  await tap(s.pg, '[data-action=timer-start]', 400);
  await check('timer');
  const fits = await s.pg.evaluate(() => {
    const r = document.querySelector('.timer-opts').getBoundingClientRect();
    const ring = document.querySelector('.timer-ring').getBoundingClientRect();
    const time = document.querySelector('#t-time').getBoundingClientRect();
    return { optsBottom: r.bottom, h: innerHeight, scrollH: document.documentElement.scrollHeight, timeIn: time.left >= ring.left && time.right <= ring.right };
  });
  ok('timer: o tempo cabe dentro do anel', fits.timeIn, JSON.stringify(fits));
  await tap(s.pg, '[data-action=timer-stop]');
  await tap(s.pg, '#modal [data-confirm="1"]', 500);
  for (const tab of ['history', 'tips', 'settings']) {
    await tap(s.pg, `.tab[data-tab=${tab}]`);
    await check(tab);
  }
  ok('nada passa da largura da tela em 320 px', bad.length === 0, bad.join(' ; '));
  await s.ctx.close();
});

await browser.close();

// ---------- resultado ----------
const fails = results.filter((r) => r[0] === 'FAIL');
console.log(results.map((r) => `${r[0]}  ${r[1]}${r[2] ? '  -> ' + r[2] : ''}`).join('\n'));
console.log(`\n${results.length - fails.length} de ${results.length} passaram`);
if (errs.length) console.log('erros no console:', errs.slice(0, 8));
process.exit(fails.length || errs.length ? 1 : 0);
