# Histórico de mudanças

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa versionamento semântico.

## [Não lançado]

### Adicionado
- Aba **Relatório** no evento: nome, apelido e respostas às perguntas de cada brincadeira, com filtro por brincadeira, opção de incluir inscrições pendentes, download de planilha (CSV para Excel) e impressão/PDF. Telefones nunca aparecem no relatório.

## [1.1.0] — 2026-11-28

### Alterado
- Ao reabrir o link depois da primeira revelação, o resultado aparece direto, sem a animação do presente e sem confete.

### Corrigido
- Erro de permissão ("Esta alteração não é permitida") ao salvar preferências de participantes.
- Login falhando quando `VITE_SUPABASE_URL` era cadastrada com `/rest/v1/` no final.
- Página em branco quando as variáveis do Supabase estavam vazias.

## [1.0.0] — 2026-11-28

### Adicionado
- Login de organizadores com Supabase Auth (sem cadastro público).
- Eventos com data, horário, local, instruções, fuso horário e situação (rascunho, inscrições abertas/encerradas, sorteio realizado, arquivado).
- Brincadeiras configuráveis com modelos (Amigo Doce, Amigo Havaiana, Amigo Secreto, personalizada), ícones, faixa de valor, instruções e perguntas personalizadas.
- Participantes: cadastro individual e em lote, WhatsApp opcional com normalização de números brasileiros, busca, filtros e indicação de informações faltando.
- Autoinscrição pública com aprovação pelo organizador, sem expor a lista de inscritos.
- Restrições direcionais e bidirecionais, globais ou por brincadeira.
- Motor de sorteio no servidor: viabilidade por emparelhamento bipartido, amostragem por rejeição uniforme, fallback garantido, CSPRNG, atomicidade e proteção contra concorrência.
- Prévia e confirmação do sorteio; refazer sorteio com confirmação digitada e avisos.
- Inclusão de pessoa após o sorteio sem refazer, alterando apenas um participante que ainda não revelou.
- Links secretos de 256 bits (somente hash no banco), regeneração, compartilhamento por WhatsApp, Web Share API e cópia.
- Tela de revelação mobile-first com animação e confete (respeita movimento reduzido).
- Painel de revelações com primeira e última revelação, contagem, filtros e atualização automática.
- Arquivamento e exclusão definitiva de eventos e dados pessoais.
- Limite de requisições nas funções públicas.
- Testes automatizados (banco com PGlite, unitários e de componente) e backend de desenvolvimento local.
- Workflow do GitHub Actions para testes e publicação no GitHub Pages.
- Documentação em português.
