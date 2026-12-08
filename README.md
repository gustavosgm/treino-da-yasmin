# Meu Treino 💖

App de treino pessoal (PWA), rosa e lilás, feito pra usar no celular.
Mostra as 12 semanas do plano (corrida até 5 km + musculação 4x/semana), deixa marcar
treinos e exercícios, mostra progresso, pendências e histórico, e permite editar ou
criar semanas depois que o plano acabar.

Sem build, sem framework: HTML + CSS + ES modules. Abre direto de qualquer servidor estático.

## Estrutura

```
index.html              casca do app (topo, área de conteúdo, avisos flutuantes, abas, modal, toast) + CSP
css/styles.css          todo o visual (variáveis de cor no topo)
js/app.js               entrada: chave, carregamento, navegação e as telas
js/plan.js              regras: semanas efetivas, semana atual, progresso, pendências, sugestão do dia, edição
js/store.js             estado + salvamento (localStorage + Firestore REST)
js/crypto.js            AES-GCM (plano e progresso) e id da nuvem derivado da chave
js/timer.js             timers: guiado (corrida e HIIT) e descanso; som, voz, vibração, tela ligada
js/editor.js            editor visual de treino (blocos/exercícios ou etapas de corrida)
js/ui.js                helpers: escape, anel/barra de progresso, toast, corações, comemoração, modal de vídeo
js/icons.js             ícones em SVG
js/config.js            projeto Firebase
data/plan.enc           conteúdo do plano, criptografado
fonts/                  Fredoka e Nunito (SIL Open Font License), servidas pelo próprio app
sw.js                   offline (rede primeiro, cache se offline; nuvem e YouTube vão direto pra rede)
manifest.webmanifest    instalação na tela inicial
icons/                  ícones (coração branco em degradê)
tools/parse_pdf.py      extrai o plano do PDF original (o PDF NÃO vai pro repo); tem a tabela de descansos
tools/encrypt.mjs       plan.json -> data/plan.enc
tools/decrypt.mjs       data/plan.enc -> plan.json
tools/e2e_test.mjs      teste ponta a ponta (Playwright) de todas as telas, nuvem simulada e relógio controlado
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
  Antes de gravar, o app sempre lê a nuvem. Se ela mudou desde a última sincronização deste
  aparelho (`treino.synced`) e ele não tem nada pendente, adota a nuvem; se os dois lados
  mudaram, junta (treino feito ou exercício marcado em qualquer lado continua; o resto vem do
  mais recente). Não há "apagados" na junção: desmarcar offline em conflito pode voltar marcado.
  Quem abrir o link de verdade mexe no progresso de verdade.
- **Semana atual.** No primeiro acesso ela escolhe em que semana está; isso vira `startDate`
  (segunda-feira da semana 1). Muda sozinho toda segunda. Dá pra ajustar em Ajustes.
- **Pendências.** Treino não feito continua pendente na semana dele E aparece na semana seguinte
  (só na seguinte, pra não acumular). Semanas antes de ela começar a usar (`trackFrom`) não cobram.
- **Marcação.** O treino inteiro (coração no card ou botão no fim) é o principal. Exercícios
  podem ser marcados um a um; marcar todos marca o treino. Corrida é só o treino inteiro.
- **Ordem livre.** O dia do PDF aparece só como "sugestão".
- **Edição.** "Editar esta semana" copia a semana pro estado (`state.weeks[n]`) e permite
  adicionar, editar, reordenar e apagar treinos; "Voltar ao original" descarta. "Criar nova semana" (13+)
  copia a última ou começa em branco. O editor é visual (`js/editor.js`): blocos com descanso, exercícios
  e link de vídeo, ou etapas de corrida (repetições, duração, zona, alternância com caminhada).
  O rascunho fica em memória e só redesenha quando a estrutura muda (o teclado não fecha a cada tecla).
  A marcação dos exercícios é por posição (`"bloco-item"`), então ao salvar ela é reposicionada.
- **Descanso.** Cada bloco tem `rest` ("45 seg", "2 min", "1 a 3 min"). No PDF isso é desenho, não texto:
  os valores foram lidos das páginas e estão na tabela `REST` do `tools/parse_pdf.py`. Tocar no descanso
  abre uma contagem regressiva flutuante (+15s, fechar). Semanas editadas antes de o plano ter descanso
  herdam o valor do plano enquanto o bloco continuar igual (`withPlanExtras` em `plan.js`).
- **Timer guiado.** `js/timer.js` transforma os passos da corrida (ou o circuito HIIT, `block.hiit`) numa
  lista de fases e segue pelo relógio (`Date.now`), então acerta a etapa mesmo se a tela apagar um tempo.
  Avisa cada troca com bipe, voz (`speechSynthesis`, pt-BR) e vibração, pede pra tela ficar ligada
  (Wake Lock) e guarda o andamento em `localStorage` (`treino.timer`) pra sobreviver a um recarregar.
  Etapa sem tempo (os 5 km da prova) vira cronômetro com "Terminei!". Ao chegar no fim, marca o treino.
  Preferências (som, voz, vibração) ficam em `treino.prefs`, só no aparelho; nada disso vai pra nuvem.
- **Sem terceiros.** Fontes dentro do repo e CSP no `index.html`: o app só fala com a própria origem,
  com o Firestore e (ao abrir um vídeo) com o player do YouTube sem cookies.
- **Vídeos.** Os links do PDF foram associados a cada exercício pela posição na página.
  Abrem num modal com o player (youtube-nocookie) e link pro YouTube. O iframe precisa de
  `referrerpolicy="strict-origin-when-cross-origin"` (a página usa `no-referrer`); sem isso o YouTube dá erro 153.
  Só a origem vai no referer, nunca o `#k=`.

## Modelo de dados (plano)

```js
{ version, info: { zones: [...], videos: [...] },
  weeks: [{ n, stage, workouts: [
    { id, type: 'corrida', title, intensity, day, steps: [{ reps, zone, dur, label, pair? }], video, warmupVideo },
    { id, type: 'academia', title, subtitle, blocks: [{ name, rest, note?, video?, hiit?, items: [{ name, detail, video? }] }] }
  ]}]}
// hiit (circuito com timer): { work: 20, rest: 10, laps: 2, rounds: 2 }  -> (exercícios x laps) por volta, `rounds` voltas
```

Estado salvo: `{ v, updatedAt, startDate, trackFrom, done: {id: iso}, checks: {id: {"bloco-item": true}}, weeks: {n: semana} }`.

## Rodar e publicar

```sh
python3 -m http.server 8000          # abrir http://localhost:8000/#k=CHAVE
```

Publicação: GitHub Pages direto da branch `main` (raiz). Todo push na `main` vai pro ar.
Regras do Firestore: console do Firebase (projeto `meu-treino-rosa`) ou
`npx firebase-tools deploy --only firestore:rules --project meu-treino-rosa`.

Testes: `python3 -m http.server 8766 &` e `TREINO_KEY=... node tools/e2e_test.mjs` (precisa do pacote
`playwright`). A nuvem é simulada, então o progresso de verdade não é tocado.

Editar o conteúdo do plano: `TREINO_KEY=... node tools/decrypt.mjs > plan.json`, editar,
`TREINO_KEY=... node tools/encrypt.mjs plan.json` (sempre com a MESMA chave). `plan.json` está no `.gitignore`.
Ao mudar arquivos do app, suba a versão do `CACHE` em `sw.js`.

## Ideias pra próxima rodada

- Montar um circuito com timer do zero pelo editor (hoje o circuito vem do plano e é mantido ao copiar/editar).
- Avisar antes de sair do editor com alterações não salvas.
- Notificação quando o descanso acaba com o app em segundo plano (a web não deixa tocar som com a tela apagada).
