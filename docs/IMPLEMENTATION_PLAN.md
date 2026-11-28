# Plano de implementação

Situação: ✅ concluído · 🔜 próximo passo sugerido

## Fase 1 — Planejamento ✅
- Workspace vazio; Node 24 disponível; sem Docker. Decisão: testar o banco com **PGlite** (PostgreSQL em WASM) em vez do Supabase local.
- Arquitetura: SPA estático no GitHub Pages + Supabase, com lógica sensível em **funções PL/pgSQL** (ver ARCHITECTURE.md).
- Modelo de segurança: RLS em tudo, privilégios por coluna, tabelas sensíveis sem acesso pela API, tokens com hash.

## Fase 2 — Fundação ✅
- Vite 8, React 19, TypeScript strict, Tailwind 4, Lucide, React Router (hash), TanStack Query.
- Design system (tokens de cor acessíveis, fonte Nunito local, componentes de UI).
- Migrações SQL versionadas (0001–0005).

## Fase 3 — Administração ✅
- Login do organizador, eventos, brincadeiras com modelos e perguntas personalizadas, participantes (individual e em lote), autoinscrição com aprovação, restrições.

## Fase 4 — Motor de sorteio ✅
- Viabilidade por emparelhamento bipartido, amostragem por rejeição uniforme e fallback com oráculo de emparelhamento; CSPRNG; atomicidade; proteção contra concorrência (lock e `unique`); travas de ciclo de vida; refazer sorteio com confirmação digitada.

## Fase 5 — Links e experiência do participante ✅
- Tokens de 256 bits com hash SHA-256, regeneração, WhatsApp (wa.me), Web Share API e copiar; tela de boas-vindas, animação da caixa de presente, confete (respeita movimento reduzido) e resultados.

## Fase 6 — Monitoramento ✅
- Estados “Aguardando sorteio / Link não gerado / Aguardando revelação / Revelado”, primeira e última revelação, contagem, filtros e atualização automática a cada 20 s.
- **Extra:** inclusão de pessoa após o sorteio sem refazer (migração 0006).

## Fase 7 — Qualidade ✅
- Testes de banco (sorteio, segurança, links, revelação, inscrição e inclusão tardia), unitários e de componente.
- Verificação manual de ponta a ponta no navegador com o backend de desenvolvimento (login → sorteio → links → revelação no celular → painel).

## Fase 8 — Publicação ✅ / 🔜
- ✅ Workflow do GitHub Actions (tipos, testes, build, Pages).
- ✅ Documentação completa.
- 🔜 Ações manuais do dono do projeto: criar o projeto Supabase, aplicar as migrações, criar a conta do organizador, configurar as variáveis do GitHub (ver DEPLOYMENT.md).

## Possíveis evoluções futuras
- Testes E2E com Playwright contra um projeto Supabase de homologação.
- Exportar e importar participantes entre eventos (ex.: reaproveitar a família de 2026 em 2027).
- PWA (ícone na tela inicial) para o organizador.
