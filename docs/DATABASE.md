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

## Exclusão de dados

`delete_event` remove em cascata participantes, telefones, preferências, sorteios, links, histórico e auditoria do evento. Excluir a conta do organizador em *Authentication* remove todos os eventos dele.

## Fuso horário

Datas e horas são armazenadas em UTC (`timestamptz`) e exibidas no formato brasileiro, no fuso do evento (padrão `America/Fortaleza`). A data do evento (`date`) não sofre conversão.
