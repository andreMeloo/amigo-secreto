# Arquitetura

## Visão geral

```
┌─────────────────────────────┐        HTTPS (supabase-js)        ┌──────────────────────────────────┐
│ GitHub Pages (estático)     │ ────────────────────────────────▶ │ Supabase (plano gratuito)        │
│ React + Vite, rotas com "#" │                                   │  • Auth (só organizadores)       │
│                             │ ◀──────────────────────────────── │  • PostgREST: tabelas com RLS    │
│ Organizador  /#/events/...  │      JSON (nunca o mapa todo)     │  • Funções RPC SECURITY DEFINER  │
│ Participante /#/reveal/<t>  │                                   │  • PostgreSQL (dados + sorteio)  │
└─────────────────────────────┘                                   └──────────────────────────────────┘
```

A arquitetura é deliberadamente pequena: um SPA estático e um banco PostgreSQL. **Não há Edge Functions nem servidor próprio**. Toda a lógica sensível roda **dentro do banco**, em funções PL/pgSQL `SECURITY DEFINER`, que executam de forma atômica na mesma transação que grava os dados.

### Por que funções no banco em vez de Edge Functions?

| Critério | Funções RPC no PostgreSQL | Edge Functions |
| --- | --- | --- |
| Atomicidade do sorteio | Nativa (uma transação) | Exigiria uma RPC de qualquer forma |
| Implantação | Só rodar as migrações SQL | CLI, login e deploy separado |
| Chave `service_role` | Nunca é usada | Precisaria ficar na função |
| Testabilidade local | PGlite (Postgres em WASM), sem Docker | Exige runtime Deno e emulação |

## Frontend

- **Roteamento com hash** (`createHashRouter`): funciona no GitHub Pages sob `/<repositório>/` e mantém tokens no fragmento `#`, que **não é enviado ao servidor** nem aparece no cabeçalho `Referer`.
- **Divisão de código por rota**: a página de revelação baixa só alguns KB além do núcleo.
- **TanStack Query** para cache e atualização periódica (20 s) do painel de revelações.
- **`src/lib/api.ts`** é a única camada de acesso a dados. Erros do backend chegam como códigos estáveis (`DRAW_IMPOSSIBLE`, `CATEGORY_DRAWN`…) e são traduzidos para PT-BR em `src/lib/errors.ts`. Mensagens cruas do banco nunca aparecem para o usuário.
- **Design system** em `src/index.css` (tokens do Tailwind 4) e `src/components/ui`.
- **Acessibilidade**: rótulos associados, foco visível, diálogos com foco preso e Esc, `aria-live` para avisos e `prefers-reduced-motion` respeitado (animações e confete desligados).

## Fluxos principais

### Sorteio (`perform_draw`)
1. Bloqueia a linha do evento com `SELECT … FOR UPDATE`, o que serializa pedidos concorrentes.
2. Para cada brincadeira (em ordem de id, para evitar deadlocks): confere se já foi sorteada, carrega os participantes **aprovados**, monta a matriz de pares permitidos e calcula a atribuição.
3. Grava `draws` e `draw_assignments`. A restrição `unique(category_id)` em `draws` garante que **dois sorteios nunca coexistam**, mesmo sob concorrência.
4. Se qualquer brincadeira for impossível, a transação inteira é desfeita. Nada parcial é gravado.
5. Devolve apenas um resumo (contagens e método), **nunca os pares**.

### Revelação
1. `get_reveal_landing(token)`: valida o token e devolve evento, nome e brincadeiras. **Não** registra revelação e **não** contém resultados. Prévias de link do WhatsApp e robôs não executam JavaScript; mesmo que executassem, só chegariam até aqui.
2. `reveal_results(token)`: só é chamada quando a pessoa toca em “Revelar meu sorteio”. Registra a revelação (preserva o primeiro horário, atualiza o último e incrementa o contador) e devolve **somente** os resultados do dono do token.
3. **Reabertura:** se a resposta de boas-vindas indicar que a pessoa **já revelou antes**, o app abre o resultado direto, sem animação e sem confete. O horário da primeira revelação nunca muda; só o último acesso e o contador são atualizados.

### Pessoa incluída depois do sorteio (`add_participant_to_drawn_category`)
A nova pessoa P é inserida num par existente G → R, que vira G → P → R. O par é escolhido de forma uniforme (CSPRNG) entre os que respeitam as restrições **e cujo G ainda não revelou**. Assim nenhum resultado já visto fica errado, ninguém precisa de link novo e a resposta não identifica G, então o organizador continua sem ver os pares. Se não houver par possível, o organizador recebe a sugestão de refazer o sorteio.

## Algoritmo do sorteio e garantias de aleatoriedade

Um sorteio válido é uma **permutação sem pontos fixos** dos participantes que respeita as restrições. Equivale a um **emparelhamento perfeito** num grafo bipartido “quem dá → quem recebe”, em que as arestas proibidas (a própria pessoa e as restrições) são removidas.

1. **Viabilidade**: algoritmo de caminhos aumentantes (Kuhn), O(V·E). Se não existe emparelhamento perfeito, o sorteio é **impossível** e isso é detectado com certeza, sem laços infinitos. A tela de confirmação já mostra essa verificação antes do sorteio (`preview_draw`).
2. **Amostragem por rejeição (caminho normal)**: gera uma permutação uniforme (Fisher–Yates) e aceita se todas as arestas forem permitidas, com até 200 tentativas. **Quando aceita, o resultado é exatamente uniforme entre todas as atribuições válidas** (amostragem por rejeição a partir da distribuição uniforme, condicionada à validade). Sem restrições, cerca de 37% (≈ 1/e) das permutações são válidas. A chance de 200 falhas seguidas é da ordem de 10⁻⁴⁰.
3. **Fallback (só com muitas restrições)**: fixa os participantes em ordem aleatória, cada um com um candidato sorteado, e mantém a escolha apenas se ainda existir emparelhamento perfeito para o restante (um caminho aumentante incremental). **Sempre termina, sempre encontra uma atribuição válida e toda atribuição válida tem probabilidade maior que zero**, mas **a distribuição não é garantidamente uniforme**. O método usado fica registrado em `draws.method` (`rejection_sampling` ou `constrained_matching`).

Toda escolha aleatória usa `gen_random_bytes` do pgcrypto (CSPRNG) com rejeição para evitar viés de módulo. O `random()` do PostgreSQL **não** é usado no sorteio.

Observações:
- Pares recíprocos (A tira B e B tira A) são permitidos, como no amigo secreto tradicional.
- Cada brincadeira é sorteada de forma independente. Tirar a mesma pessoa em duas brincadeiras é permitido, a menos que uma restrição impeça.

## Módulo Campeonatos de LoL

Independente do amigo secreto: rotas `#/lol/...` (organizador) e `#/t/<código>` (pública), carregadas sob demanda. A rota `/` encaminha cada conta para o módulo liberado (ou mostra a escolha) e `RequireModule` protege as rotas — o banco bloqueia de qualquer forma.

- **Balanceamento** (`src/lib/lol/balance.ts`): cada elo vale pontos (Ferro IV = 1 … Diamante I = 28, Mestre 30, Grão-Mestre 33, Desafiante 36; sem elo = Prata IV). A busca combina reinícios aleatórios (CSPRNG) com trocas que melhoram a nota: diferença entre o time mais forte e o mais fraco, variância, custo de rotas (principal 0, secundária 1, fora 3) e penalidade alta para restrições. As rotas de cada time são atribuídas testando as 120 permutações.
- **Tabelas e chaves** (`schedule.ts`): pontos corridos pelo método do círculo; mata-mata com semeadura padrão e byes para os primeiros; grupos sorteados e mata-mata semeado com 1º colocados contra 2º de outros grupos.
- **Classificação** (`standings.ts`): 3 pontos por série; desempate por confronto direto, saldo de jogos e jogos vencidos.
- O cliente gera a tabela/chave e o banco valida, grava e propaga os resultados (`lol_report_result`).

## Ambiente de desenvolvimento

`scripts/dev-backend.mjs` emula o subconjunto da API do Supabase usado pelo app (login por senha, leitura e escrita em tabelas e RPC) sobre o PGlite, aplicando as **migrações reais**, os papéis `anon` e `authenticated` e as claims do JWT. Assim, RLS, permissões e triggers se comportam como no Supabase. É uma ferramenta de desenvolvimento e **não** é publicada.

## Estrutura de pastas

```
src/
  lib/            acesso a dados, erros, telefone, datas, compartilhamento, links locais
  hooks/          autenticação e consultas
  components/     UI (botões, formulários, diálogos), ícones e ilustrações
  lib/lol/        regras dos campeonatos (elo, balanceamento, tabelas, classificação, histórico)
  pages/          telas do organizador (event/, lol/) e públicas (public/, lol/PublicTournamentPage)
supabase/
  migrations/     schema, guardas, motor de sorteio, links/revelação, RLS, inclusão tardia
  seed.sql        dados fictícios
tests/
  db/             testes de banco com PGlite (sorteio, segurança, links, inscrição)
  support/        emulação mínima do ambiente Supabase (papéis, auth.uid)
scripts/          backend de desenvolvimento
```
