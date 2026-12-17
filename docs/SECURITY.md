# Segurança e privacidade

A segurança faz parte da arquitetura: as regras ficam no **banco de dados** (RLS, privilégios e funções), não no frontend.

## Modelo de ameaças (resumo)

| Quem | O que pode | O que **não** pode |
| --- | --- | --- |
| Participante com seu link | Ver o evento e os **próprios** resultados | Ver resultados de outras pessoas, listar participantes, descobrir outros links |
| Visitante sem link | Nada além de mensagens de link inválido | Enumerar tokens (256 bits + limite de requisições) |
| Organizador | Gerenciar os próprios eventos, gerar links, ver **quem** revelou e **quando** | Ver pares pela interface ou pela API, acessar eventos de outros organizadores |
| Outro organizador | Seus próprios eventos | Ler ou alterar qualquer dado de eventos alheios (RLS) |
| Administrador do projeto Supabase | **Tudo**: tem acesso privilegiado ao banco | — |

> ⚠️ **Limitação honesta:** a aplicação impede a descoberta *casual* dos resultados pela interface e pela API normais. Quem tem acesso privilegiado ao banco (o dono do projeto Supabase, pelo SQL Editor ou com a chave `service_role`) consegue tecnicamente ler a tabela `draw_assignments`. **Não há criptografia de ponta a ponta nem anonimato absoluto.** Para uso familiar, o organizador é o dono do projeto: basta não consultar essa tabela.
>
> O organizador também tem os links secretos (é ele quem os envia). Se abrir o link de alguém e tocar em “Revelar”, isso fica **registrado como revelação** daquela pessoa, o que torna o uso indevido visível.

## Controles implementados

### Autenticação e autorização
- Organizadores autenticam pelo **Supabase Auth** (e-mail e senha). **Não há tela de cadastro**, e o cadastro público deve ficar **desativado** no Supabase (veja DEPLOYMENT.md). Contas são criadas manualmente pelo painel.
- **RLS habilitado em todas as tabelas**. Políticas restringem tudo ao dono do evento (`events.owner_id = auth.uid()`).
- **Privilégios por coluna**: o organizador não consegue escrever `reveal_count`, `first_revealed_at`, `drawn_at`, `owner_id` nem a origem da inscrição.
- O papel `anon` **não tem acesso a nenhuma tabela**, só a 5 funções públicas (4 do amigo secreto e a página pública dos campeonatos).
- **Módulos por conta** (`module_access`): as políticas e funções exigem o módulo além de ser o dono. Uma conta só de LoL não cria eventos de amigo secreto nem lê os dados deles, e vice-versa. Somente o administrador libera módulos, pelo SQL Editor.
- Tabelas sensíveis (`draw_assignments`, `participant_access_tokens`, `registration_links`, `rate_limits`) **não têm política nem privilégio** para os papéis da API.
- Funções `SECURITY DEFINER` usam `search_path = ''` (proteção contra sequestro de `search_path`) e verificam o dono do evento.

### Página pública dos campeonatos
- Endereço com código aleatório de 16 caracteres (96 bits, CSPRNG), que o organizador pode trocar a qualquer momento.
- Somente leitura e com limite de requisições; mostra times, elo, Riot ID, partidas e tabela. **Não** mostra observações sobre jogadores, dados do organizador nem identificadores internos de outros campeonatos.

### Links secretos
- Tokens de **32 bytes aleatórios (256 bits)** de `gen_random_bytes` (CSPRNG), em base64url com 43 caracteres.
- O banco guarda **apenas o hash SHA-256**. O token em texto aparece uma única vez, na resposta ao organizador autenticado.
- Os tokens não contêm resultados nem identificadores sequenciais.
- Ficam no **fragmento da URL** (`#/reveal/…`), que os navegadores não enviam ao servidor do GitHub Pages nem no `Referer`.
- `<meta name="referrer" content="no-referrer">` e cabeçalho `Referrer-Policy: no-referrer` nas respostas privadas.
- Regenerar um link revoga o anterior sem alterar o resultado nem o histórico.
- Link inválido ou revogado mostra uma mensagem amigável. Tentativas falhas **não** contam como revelação.

### Revelação
- Abrir o link **não** conta. Só o toque em “Revelar meu sorteio” chama `reveal_results`.
- A resposta inicial (`get_reveal_landing`) **não contém resultados**. Um teste de componente verifica que nada é pedido nem renderizado antes do toque.
- Respostas privadas com `Cache-Control: no-store`.

### Limite de requisições
- Janela fixa por IP: 60 consultas por minuto aos links de participante, 60 por minuto ao formulário de inscrição e 10 inscrições a cada 10 minutos.
- O IP **não é armazenado em texto**: a chave é o SHA-256 de “tipo + IP”. Registros antigos são limpos automaticamente.
- As funções públicas devolvem `{status: …}` em vez de lançar erro, para que tentativas inválidas também sejam contadas.

### Frontend e publicação
- Só configurações **públicas** no frontend (`VITE_SUPABASE_URL` e a chave *publishable*/*anon*). A chave `service_role` **nunca** é usada.
- **Content-Security-Policy** estrita injetada no build (scripts só do próprio site; conexões só com o Supabase).
- Sem analytics, sem rastreadores, fontes servidas localmente, `robots: noindex` e `robots.txt` bloqueando indexação.
- Os erros mostrados são traduzidos a partir de códigos. Mensagens cruas do banco nunca aparecem.

### Privacidade e minimização de dados
- **E-mail de participante não é coletado.** WhatsApp é opcional.
- A página de inscrição pública não mostra a lista de inscritos, telefones ou outros dados.
- As preferências de uma pessoa aparecem apenas para quem a tirou, e só as da brincadeira correspondente.
- A auditoria registra ações (sorteio, links gerados, reset), **nunca** tokens nem pares.
- O organizador pode **excluir o evento e todos os dados pessoais** a qualquer momento.
- **Nenhum dado real é versionado.** Os dados de exemplo são fictícios.

## O que fazer se um link vazar

Em *Links e revelações*, use **“Gerar novo link”** para a pessoa. O link vazado deixa de funcionar imediatamente e o resultado continua o mesmo.

## Testes de segurança automatizados

`tests/db/security.test.ts`, `links.test.ts`, `registration.test.ts` e `late-participants.test.ts` verificam, entre outros:
- a lista exata de funções executáveis por `anon` e `authenticated`;
- ausência de privilégios em tabelas sensíveis;
- isolamento entre organizadores e entre eventos;
- tokens inválidos e revogados, regeneração e histórico preservado;
- que abrir o link não conta como revelação;
- que respostas nunca incluem pares de outras pessoas;
- limite de requisições e IP não armazenado em texto.

## Reportar problemas

Abra uma *issue* privada no GitHub ou fale diretamente com o mantenedor. Não publique tokens reais.
