# Meu Treino 💖

App de treino pessoal (PWA), rosa e lilás, feito pra usar no celular.
Mostra as 12 semanas do plano (corrida até 5 km + musculação 4x/semana), deixa marcar
treinos e exercícios, mostra progresso, pendências e histórico, e permite editar ou
criar semanas depois que o plano acabar.

Sem build, sem framework: HTML + CSS + ES modules. Abre direto de qualquer servidor estático.

## Estrutura

```
index.html              casca do app (topo, área de conteúdo, abas, modal, toast)
css/styles.css          todo o visual (variáveis de cor no topo)
js/app.js               entrada: chave, carregamento, navegação e TODAS as telas
js/plan.js              regras: semanas efetivas, semana atual, progresso, pendências, edição
js/store.js             estado + salvamento (localStorage + Firestore REST)
js/crypto.js            AES-GCM (plano e progresso) e id da nuvem derivado da chave
js/ui.js                helpers: escape, anel/barra de progresso, toast, corações, modal de vídeo
js/config.js            projeto Firebase
data/plan.enc           conteúdo do plano, criptografado
sw.js                   offline (rede primeiro, cache se offline; nuvem e YouTube vão direto pra rede)
manifest.webmanifest    instalação na tela inicial
icons/                  ícones (gerados por script, coração branco em degradê)
tools/parse_pdf.py      extrai o plano do PDF original (rodar uma vez; o PDF NÃO vai pro repo)
tools/encrypt.mjs       plan.json -> data/plan.enc
tools/decrypt.mjs       data/plan.enc -> plan.json
tools/e2e_test.py       teste ponta a ponta (Playwright) de todas as telas, nuvem simulada
firebase.json           regras do Firestore (o site fica no GitHub Pages)
firestore.rules         só get/create/update em progresso/{id de 40 hex}; sem list/delete
```

## Decisões

- **Privacidade.** Nenhum dado pessoal no app (nome completo, documentos, contato,
  avaliação física ficaram de fora). O conteúdo do plano fica criptografado em
  `data/plan.enc`; a chave só existe no link secreto (`#k=...`, o fragmento não vai pro servidor)
  e no aparelho. Sem a chave, o app mostra uma tela pra colar o link.
- **Nomes também criptografados.** O nome no título ("Treino da …") e o do rodapé ("Feito com amor por …")
  vêm de `plan.info.owner` / `plan.info.author`, dentro do `plan.enc`. Os arquivos públicos só dizem "Meu Treino".
- **Sem login.** O id do documento na nuvem é `SHA-256("treino-progresso:" + chave)`, e o
  progresso sobe criptografado com a mesma chave. Quem não tem o link não lê nem acha o documento.
- **Local-first.** Toda ação salva no `localStorage` na hora e sobe pro Firestore 800 ms depois.
  Ao abrir/voltar pro app, busca a nuvem; vence quem tiver `updatedAt` maior (uma pessoa só usa).
- **Semana atual.** No primeiro acesso ela escolhe em que semana está; isso vira `startDate`
  (segunda-feira da semana 1). Muda sozinho toda segunda. Dá pra ajustar em Ajustes.
- **Pendências.** Treino não feito continua pendente na semana dele E aparece na semana seguinte
  (só na seguinte, pra não acumular). Semanas antes de ela começar a usar (`trackFrom`) não cobram.
- **Marcação.** O treino inteiro (coração no card ou botão no fim) é o principal. Exercícios
  podem ser marcados um a um; marcar todos marca o treino. Corrida é só o treino inteiro.
- **Ordem livre.** O dia do PDF aparece só como "sugestão".
- **Edição.** "✏️ Editar esta semana" copia a semana pro estado (`state.weeks[n]`) e permite
  adicionar, editar e apagar treinos; "Voltar ao original" descarta. "Criar nova semana" (13+)
  copia a última ou começa em branco. O editor é texto: `nome | detalhe | link`, `#` = bloco.
- **Vídeos.** Os links do PDF foram associados a cada exercício pela posição na página.
  Abrem num modal com o player (youtube-nocookie) e link pro YouTube. O iframe precisa de
  `referrerpolicy="strict-origin-when-cross-origin"` (a página usa `no-referrer`); sem isso o YouTube dá erro 153.
  Só a origem vai no referer, nunca o `#k=`.

## Modelo de dados (plano)

```js
{ version, info: { zones: [...], videos: [...] },
  weeks: [{ n, stage, workouts: [
    { id, type: 'corrida', title, intensity, day, steps: [{ reps, zone, dur, label, pair? }], video, warmupVideo },
    { id, type: 'academia', title, subtitle, blocks: [{ name, note?, video?, items: [{ name, detail, video? }] }] }
  ]}]}
```

Estado salvo: `{ v, updatedAt, startDate, trackFrom, done: {id: iso}, checks: {id: {"bloco-item": true}}, weeks: {n: semana} }`.

## Rodar e publicar

```sh
python3 -m http.server 8000          # abrir http://localhost:8000/#k=CHAVE
```

Publicação: GitHub Pages direto da branch `main` (raiz). Todo push na `main` vai pro ar.
Regras do Firestore: console do Firebase (projeto `meu-treino-rosa`) ou
`npx firebase-tools deploy --only firestore:rules --project meu-treino-rosa`.

Editar o conteúdo do plano: `TREINO_KEY=... node tools/decrypt.mjs > plan.json`, editar,
`TREINO_KEY=... node tools/encrypt.mjs plan.json` (sempre com a MESMA chave). `plan.json` está no `.gitignore`.
Ao mudar arquivos do app, suba a versão do `CACHE` em `sw.js`.

## Ideias pra próxima rodada

- Intervalos de descanso por bloco (no PDF estão como imagem, ex.: "Intervalo: 45 seg").
- Editor visual (em vez de texto) e reordenar treinos.
- Timer de corrida/HIIT guiado pelos passos.
