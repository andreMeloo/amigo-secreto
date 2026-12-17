# Banco de dados

PostgreSQL (Supabase). As migrações versionadas ficam em `supabase/migrations/` e devem ser aplicadas **em ordem**:

| Arquivo | Conteúdo |
| --- | --- |
| `…0001_schema.sql` | Tabelas, chaves, índices e restrições |
| `…0002_guards.sql` | Funções de propriedade e triggers de validação e ciclo de vida |
| `…0003_draw_engine.sql` | Motor de sorteio, prévia, refazer, arquivar e excluir |
| `…0004_links_reveal_registration.sql` | Tokens, revelação, autoinscrição e limite de requisições |
| `…0005_rls_and_grants.sql` | RLS, privilégios por coluna e exposição de funções |
| `…0006_late_participants.sql` | Inclusão de pessoa depois do sorteio |

## Tabelas

| Tabela | Descrição | Acesso pela API |
| --- | --- | --- |
| `profiles` | Um perfil por organizador (criado por trigger em `auth.users`) | Dono: leitura e nome |
| `events` | Eventos (nome, data, local, instruções, fuso, situação, modelo de mensagem) | Dono; exclusão só via `delete_event` |
| `gift_exchange_categories` | Brincadeiras do evento (ícone, valores, instruções, `drawn_at`) | Dono; `drawn_at` só leitura |
| `category_custom_fields` | Perguntas por brincadeira (`text`, `long_text`, `number`, `select`) | Dono |
| `participants` | Pessoas (nome, apelido, WhatsApp opcional, situação, estatísticas de revelação) | Dono; colunas de revelação só leitura |
| `category_participants` | Quem participa de qual brincadeira | Dono; travada após o sorteio |
| `participant_field_values` | Respostas às perguntas | Dono |
| `draw_restrictions` | Exclusões (direcionais ou bidirecionais, globais ou por brincadeira) | Dono; travadas após o sorteio da brincadeira |
| `draws` | Metadados do sorteio (contagem, método, data) — **sem pares** | Dono: só leitura |
| `draw_assignments` | **Pares sorteados** | **Nenhum** (só funções internas) |
| `participant_access_tokens` | **Hash SHA-256** dos links secretos | **Nenhum** |
| `reveal_events` | Histórico de cada “Revelar meu sorteio” | Dono: só leitura |
| `registration_links` | Hash do link de autoinscrição | **Nenhum** |
| `rate_limits` | Contadores por janela (chave = SHA-256 de IP + tipo) | **Nenhum** |
| `audit_events` | Auditoria (sem tokens, sem pares) | Dono: só leitura |

## Integridade garantida pelo banco

- **Chaves estrangeiras compostas** `(id, event_id)`: é impossível associar um participante a uma brincadeira de outro evento, ou criar restrição entre eventos.
- `draw_assignments`:
  - `primary key (draw_id, giver)`: cada pessoa tira **exatamente uma**;
  - `unique (draw_id, receiver)`: cada pessoa é tirada **exatamente uma vez**;
  - `check (giver <> receiver)`: ninguém tira a si mesmo;
  - FKs para `category_participants`: só membros da brincadeira participam.
- `draws.unique(category_id)`: um único sorteio ativo por brincadeira, o que impede sorteios duplicados mesmo com requisições concorrentes.
- `participant_access_tokens`: índice único parcial, **no máximo um link ativo** por participante.
- Triggers bloqueiam: alterações em evento arquivado; mudança de membros, restrições ou exclusão de pessoas em brincadeira já sorteada; escrita nas colunas de revelação; transições de situação inválidas.

## Funções expostas

Organizador (`authenticated`, sempre verificando o dono do evento):

| Função | Descrição |
| --- | --- |
| `preview_draw(event)` | Contagens, pendências, informações faltando, viabilidade |
| `perform_draw(event, categories[])` | Sorteio atômico de uma ou mais brincadeiras |
| `reset_draw(category, 'REFAZER SORTEIO')` | Desfaz o sorteio, invalida links e zera revelações dos afetados |
| `add_participant_to_drawn_category(category, participant)` | Inclui pessoa sem refazer o sorteio |
| `generate_access_links(event)` | Cria links para quem ainda não tem (devolve o token **uma única vez**) |
| `regenerate_access_link(participant)` | Revoga o link atual e cria outro (mesmo resultado, mesmo histórico) |
| `get_link_statuses(event)` | Quem tem link ativo (sem tokens) |
| `create_registration_link` / `revoke_registration_link` / `get_registration_link_status` | Autoinscrição |
| `archive_event` / `unarchive_event` / `delete_event(event, nome)` | Ciclo de vida e exclusão de dados |

Públicas (`anon`, com limite de requisições):

| Função | Descrição |
| --- | --- |
| `get_reveal_landing(token)` | Boas-vindas, sem resultados e sem contar revelação |
| `reveal_results(token)` | Registra a revelação e devolve só os resultados do dono do token |
| `get_registration_form(token)` | Formulário de inscrição (sem lista de participantes) |
| `submit_registration(token, payload)` | Cria inscrição **pendente** |

**Não existe** função que devolva o mapa completo do sorteio. Um teste automatizado (`tests/db/security.test.ts`) verifica a lista exata de funções executáveis por cada papel.

## Módulos e Campeonatos de LoL (migração 0007)

- `module_access(user_id, module)`: quais módulos (`gift_exchange`, `lol`) cada conta pode usar. Só o administrador grava (SQL Editor); o usuário lê as próprias linhas. `private.has_module()` entra nas políticas de RLS e nas funções: criar evento exige `gift_exchange`; tudo de LoL exige `lol`.
- Tabelas: `lol_seasons`, `lol_players`, `lol_player_restrictions` (par único, nos dois sentidos), `lol_tournaments` (formato, nº de times, MD, situação, campeão e `public_slug`), `lol_teams`, `lol_tournament_players` (inscrição; `team_id` nulo = reserva) e `lol_matches` (fase, grupo, rodada, placar, vencedor, bye e ligação com a próxima partida da chave).
- Situação do campeonato, campeão, times e partidas só mudam por funções; o cliente grava diretamente apenas cadastros e campos simples (nome do time, capitão, horário da partida).

| Função (`authenticated`, dono + módulo) | Descrição |
| --- | --- |
| `lol_save_teams(t, teams)` | Salva o sorteio (no máximo 5 por time, sem repetição); bloqueado se já há partidas |
| `lol_move_player` / `lol_swap_players` | Move para time/reserva (time cheio é recusado) ou troca dois jogadores |
| `lol_save_matches(t, 'all' \| 'knockout', partidas)` | Grava a tabela/chave gerada no cliente e resolve os byes; lista vazia apaga as partidas |
| `lol_report_result` / `lol_clear_result` | Valida o placar da série (ex.: MD3 → 2 vitórias), avança o vencedor e atualiza campeão/situação |
| `lol_set_champion` | Campeão dos pontos corridos (líder da tabela, calculado no cliente) |
| `lol_regenerate_public_link` | Troca o código da página pública |
| `lol_get_public_view(código)` (`anon`) | Visão pública, com limite de 120 acessos/min por IP; não inclui observações nem dados do organizador |

## Exclusão de dados

`delete_event` remove em cascata participantes, telefones, preferências, sorteios, links, histórico e auditoria do evento. Excluir a conta do organizador em *Authentication* remove todos os eventos dele.

## Fuso horário

Datas e horas são armazenadas em UTC (`timestamptz`) e exibidas no formato brasileiro, no fuso do evento (padrão `America/Fortaleza`). A data do evento (`date`) não sofre conversão.
