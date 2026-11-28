# 🎁 Amigo Secreto da Família

Aplicação web para organizar amigos secretos em família, como **Amigo Doce** (chocolates e doces) e **Amigo Havaiana** (sandálias), ou qualquer outra brincadeira que você criar.

O organizador cadastra as pessoas, faz o sorteio com segurança no servidor e envia pelo WhatsApp um **link exclusivo** para cada participante. Cada pessoa toca em “Revelar meu sorteio” e descobre quem tirou em todas as brincadeiras de que participa. O organizador acompanha quem já revelou, mas **nunca vê quem tirou quem**.

- Participantes não precisam de conta nem instalar nada.
- Sem e-mail, sem API paga de WhatsApp: os links são enviados manualmente (wa.me, compartilhamento do celular ou copiar e colar).
- Custo zero para uso familiar: frontend no **GitHub Pages** e backend no **plano gratuito do Supabase**.

## Funcionalidades

| Para o organizador | Para os participantes |
| --- | --- |
| Login seguro (Supabase Auth, sem cadastro público) | Link secreto individual, funciona direto no navegador do celular |
| Vários eventos e várias brincadeiras por evento | Tela de boas-vindas com nome, evento e brincadeiras |
| Modelos prontos: Amigo Doce, Amigo Havaiana, Amigo Secreto e personalizada | Resultado mostrado só depois de tocar em “Revelar meu sorteio” |
| Perguntas personalizadas por brincadeira (texto, número, lista) | Preferências de quem tirou (só da brincadeira certa) |
| Participantes individuais, em lote ou por autoinscrição | Pode reabrir o link e ver o resultado de novo |
| Restrições (casais etc.), em um ou nos dois sentidos, globais ou por brincadeira | Autoinscrição com preferências, sem ver a lista de inscritos |
| Sorteio no servidor, atômico, com aleatoriedade criptográfica | |
| Incluir quem chegou atrasado **sem refazer o sorteio** | |
| Refazer sorteio com confirmação reforçada | |
| Links via WhatsApp, copiar link ou copiar mensagem | |
| Acompanhamento de revelações em tempo quase real | |
| Arquivar evento e excluir dados pessoais | |

## Tecnologias

React 19 + TypeScript (strict) + Vite + Tailwind CSS 4 + Lucide · React Router (rotas com `#`) · TanStack Query · Supabase (PostgreSQL, Auth, RLS e funções RPC) · Vitest + Testing Library + PGlite · GitHub Actions + GitHub Pages.

## Começando

### Pré-requisitos

- Node.js 22 ou mais recente
- (Para publicar) conta gratuita no [Supabase](https://supabase.com) e no GitHub

### Rodar localmente **sem** Supabase (modo demonstração)

O projeto tem um backend de desenvolvimento que roda o banco real (as mesmas migrações, com RLS) em memória via PGlite:

```bash
npm install
npm run dev:backend      # terminal 1 — API local em http://localhost:54321
npm run dev:local        # terminal 2 — app em http://localhost:5173
```

Entre com o organizador fictício `organizador@exemplo.test` / `senha-demo-123`. Os dados de exemplo (`supabase/seed.sql`) são fictícios e somem quando o backend é reiniciado.

### Rodar localmente com um projeto Supabase

```bash
cp .env.example .env     # preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

### Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento usando o `.env` |
| `npm run dev:backend` / `npm run dev:local` | Modo demonstração local (sem Supabase) |
| `npm test` | Todos os testes (unidade, componentes e banco) |
| `npm run test:db` | Só os testes de banco (sorteio, RLS, links, revelação) |
| `npm run typecheck` | Verificação de tipos |
| `npm run build` | Build de produção em `dist/` |

## Como usar

1. **Crie o evento** (ex.: “Natal da Família 2026”).
2. **Crie as brincadeiras** a partir dos modelos e ajuste valores e perguntas.
3. **Cadastre os participantes**: um a um, colando uma lista de nomes ou abrindo a autoinscrição em *Configurações* (você aprova cada inscrição).
4. **Restrições** (opcional): por exemplo, casais não se tiram.
5. **Sorteio**: revise o resumo, confirme e pronto. Os pares ficam travados.
6. **Links e revelações**: gere os links e toque em “Compartilhar pelo WhatsApp” para cada pessoa.
7. **Acompanhe** quem já revelou. A tela se atualiza sozinha a cada 20 segundos.

Chegou alguém depois do sorteio? Cadastre a pessoa e use **Sorteio → Incluir pessoa**. Ela entra no lugar de um par já sorteado, sem refazer tudo e sem mudar o resultado de quem já revelou.

> Os links ficam salvos **apenas no aparelho** em que foram gerados (o servidor guarda só um hash). Em outro aparelho, use “Gerar novo link”: o resultado da pessoa não muda.

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md): decisões, algoritmo do sorteio e garantias de aleatoriedade
- [Banco de dados](docs/DATABASE.md): tabelas, restrições e funções
- [Segurança e privacidade](docs/SECURITY.md)
- [Publicação passo a passo](docs/DEPLOYMENT.md): Supabase, conta do organizador, GitHub Pages
- [Plano de implementação](docs/IMPLEMENTATION_PLAN.md)
- [Histórico de mudanças](docs/CHANGELOG.md)

## Privacidade

Nenhum dado real de participantes é versionado neste repositório. Os dados de exemplo são fictícios. Veja [docs/SECURITY.md](docs/SECURITY.md) para saber o que a aplicação protege e o que ela **não** promete: quem administra o banco de dados no Supabase tem acesso técnico aos dados armazenados.
