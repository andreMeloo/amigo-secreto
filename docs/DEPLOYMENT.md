# Publicação passo a passo

Ao final você terá:
- o **backend** no Supabase (plano gratuito);
- o **site** em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`, publicado automaticamente pelo GitHub Actions a cada `push` na branch `main`.

Tempo estimado: 20 a 30 minutos.

---

## 1. Criar o projeto no Supabase

1. Acesse <https://supabase.com>, entre (pode ser com a conta do GitHub) e clique em **New project**.
2. Escolha um nome (ex.: `amigo-secreto`), crie uma **senha forte para o banco** (guarde num gerenciador de senhas; ela **não** vai para o app) e escolha a região **South America (São Paulo)**.
3. Aguarde o projeto ficar pronto (1 a 2 minutos).

## 2. Aplicar as migrações do banco

### Opção A — pelo painel (mais simples)
1. No menu lateral, abra **SQL Editor** → **New query**.
2. Abra cada arquivo de `supabase/migrations/` **em ordem** (0001, 0002, … 0007), cole o conteúdo e clique em **Run**. Cada um deve terminar com “Success. No rows returned”.

### Opção B — pela CLI
```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push
```

> O arquivo `supabase/seed.sql` contém **dados fictícios** opcionais, só para teste. Não rode em produção se não quiser o evento de exemplo.

## 3. Configurar a autenticação (somente organizadores)

1. **Authentication → Sign In / Providers** (ou *Providers → Email*):
   - mantenha o provedor **Email** habilitado;
   - **desative “Allow new users to sign up”**. Ninguém consegue criar conta pelo site; as contas são criadas só por você no painel.
2. **Authentication → Users → Add user → Create new user**:
   - informe **seu e-mail** e **sua senha** de organizador;
   - marque **Auto Confirm User** (a aplicação não envia e-mails).
3. Pronto: esse e-mail e essa senha são o login do organizador no site.

> 🔒 Nunca coloque e-mail ou senha do organizador em arquivos do repositório, no `.env` ou nas variáveis do GitHub. Eles existem apenas no Supabase Auth.

Para ter mais de um organizador (ex.: dois irmãos organizando eventos diferentes), crie mais usuários da mesma forma. Cada um vê apenas os próprios eventos.

### 3.1 Liberar os módulos de cada conta

O app tem dois módulos independentes: **Amigo secreto** e **Campeonatos de LoL**. Cada conta só vê o que foi liberado para ela (o banco também bloqueia o resto).

- Contas que já existiam quando a migração `0007` foi aplicada recebem automaticamente o **Amigo secreto**.
- Contas criadas **depois** não recebem nada: libere no **SQL Editor** trocando o e-mail:

```sql
-- conta exclusiva dos campeonatos de LoL
insert into public.module_access (user_id, module)
select id, 'lol' from auth.users where email = 'email-da-conta@exemplo.com';

-- (opcional) liberar também o amigo secreto para a mesma conta
insert into public.module_access (user_id, module)
select id, 'gift_exchange' from auth.users where email = 'email-da-conta@exemplo.com';
```

Para retirar um módulo: `delete from public.module_access where module = 'lol' and user_id = (select id from auth.users where email = '...');`

Ordem recomendada para criar a conta dos campeonatos: **1)** aplique a migração 0007; **2)** crie o usuário em *Authentication → Users*; **3)** rode o `insert` com `'lol'` acima. Ao entrar, a conta vai direto para os campeonatos; uma conta com os dois módulos vê uma tela de escolha.

## 4. Copiar as chaves públicas

Em **Project Settings → API** (ou *Connect*):
- **Project URL** → será `VITE_SUPABASE_URL`;
- **Publishable key** (`sb_publishable_…`), ou a antiga **anon public key** → será `VITE_SUPABASE_PUBLISHABLE_KEY`.

Essas duas informações são **públicas** por natureza: ficam no JavaScript do site e a proteção vem do RLS. **Nunca** use a `service_role`/*secret key* no frontend.

## 5. Configurar o repositório no GitHub

1. Crie o repositório e envie o código para a branch `main`.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions → aba Variables → New repository variable**:

| Nome | Valor | Obrigatória |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `https://xxxx.supabase.co` | Sim |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (ou anon key) | Sim |
| `VITE_PUBLIC_SITE_URL` | `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/` | Não (recomendado) |

> São *variables* (não *secrets*) porque os valores são públicos. Secrets também funcionariam; nesse caso, troque `vars.` por `secrets.` no workflow.

4. Faça um `push` na `main` (ou rode o workflow manualmente em **Actions → Testar e publicar no GitHub Pages → Run workflow**).
5. O workflow roda verificação de tipos, todos os testes (incluindo os de banco com PGlite) e o build; se tudo passar, publica. A URL aparece no resumo do job **Publicar**.

O caminho base (`/NOME-DO-REPOSITORIO/`) é configurado automaticamente pelo workflow. As rotas usam `#`, então links como `…/#/reveal/<token>` funcionam ao serem abertos diretamente, sem configuração extra de servidor.

> **GitHub Pages em conta gratuita exige repositório público.** O código pode ser público sem problema: não há credenciais nem dados de pessoas no repositório. Com GitHub Pro/Team/Enterprise, o repositório pode ser privado.

## 6. Primeiro acesso

1. Abra o site e entre com o e-mail e a senha criados no passo 3.
2. **Novo evento** → preencha nome e data.
3. **Brincadeiras → Nova brincadeira** → escolha *Amigo Doce* e/ou *Amigo Havaiana*.
4. **Participantes** → cadastre a família (ou abra a autoinscrição em *Configurações*).
5. **Restrições** (opcional) → casais etc.
6. **Sorteio** → confira o resumo e confirme.
7. **Links e revelações** → *Gerar links* → *Compartilhar pelo WhatsApp* para cada pessoa.
8. Acompanhe as revelações na mesma tela.

Se alguém chegar depois: cadastre a pessoa em *Participantes* (sem marcar a brincadeira) e use **Sorteio → Incluir pessoa**.

## 7. Desenvolvimento local

```bash
npm install
cp .env.example .env    # preencha com os valores do passo 4 e VITE_BASE_PATH=/
npm run dev
```

Sem Supabase, use o modo demonstração: `npm run dev:backend` e, em outro terminal, `npm run dev:local`. Contas fictícias (senha `senha-demo-123`): `organizador@exemplo.test` (amigo secreto), `lol@exemplo.test` (campeonatos, com jogadores de exemplo) e `ambos@exemplo.test` (os dois).

## Limites do plano gratuito

| Serviço | Limite relevante | Impacto para uso familiar |
| --- | --- | --- |
| Supabase Free | **Projeto pausado após ~7 dias sem atividade** | Antes da confraternização, abra o painel do Supabase e clique em **Restore** se estiver pausado. Usar o site durante a semana mantém o projeto ativo. |
| Supabase Free | 500 MB de banco, 2 projetos ativos, API com limites generosos | Muito acima do necessário |
| Supabase Auth | Envio de e-mails limitado | Não usamos e-mail (usuários criados com *Auto Confirm*) |
| GitHub Pages | Site público, ~100 GB de banda/mês, 10 builds/hora | Suficiente |
| GitHub Actions | Minutos ilimitados em repositório público | Suficiente |

Os limites podem mudar. Confira a página de preços de cada serviço.

## Problemas comuns

| Sintoma | Causa provável | Solução |
| --- | --- | --- |
| Tela “Configuração necessária” | Variáveis do GitHub ausentes | Confira o passo 5 e rode o workflow de novo |
| “E-mail ou senha incorretos” | Usuário não criado ou não confirmado | Passo 3 (marque *Auto Confirm User*) |
| “Sem conexão com o servidor” | Projeto Supabase pausado | Painel do Supabase → **Restore project** |
| Página em branco com erro 404 nos arquivos | Caminho base incorreto | O workflow define o caminho; se usar domínio próprio, ajuste `VITE_BASE_PATH=/` |
| Links não aparecem em outro aparelho | Links ficam salvos só no aparelho que os gerou | Use “Gerar novo link” (o resultado não muda) |
