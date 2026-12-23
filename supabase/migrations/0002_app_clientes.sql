-- App do cliente (autoatendimento): empresas, planos, contrato, mês grátis, ativação e ajustes da IA.
-- Regra geral: o cliente só LÊ as tabelas; toda escrita passa por funções app_* que conferem
-- quem é, de qual empresa e em que etapa está. Preço, status e datas nunca vêm do aparelho.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Equipe da IONEXT: só ela usa o Agent Builder e libera ativações
-- ---------------------------------------------------------------------------
create table private.staff (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);
revoke all on private.staff from public, anon, authenticated;

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.staff where user_id = auth.uid());
$$;
revoke all on function private.is_staff() from public, anon;
grant execute on function private.is_staff() to authenticated, service_role;

create function public.app_is_staff() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.is_staff(); $$;
revoke all on function public.app_is_staff() from public, anon;
grant execute on function public.app_is_staff() to authenticated;

-- Antes bastava estar logado para criar e implantar agentes no n8n. Agora exige equipe.
create policy "staff only" on public.clients           as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff only" on public.agents            as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff only" on public.knowledge_sources as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff only" on public.knowledge_items   as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff only" on public.builds            as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff only" on public.build_logs        as restrictive for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
revoke all on public.clients, public.agents, public.knowledge_sources, public.knowledge_items, public.builds, public.build_logs from anon;
revoke truncate, references, trigger on public.clients, public.agents, public.knowledge_sources, public.knowledge_items, public.builds, public.build_logs from authenticated;

-- ---------------------------------------------------------------------------
-- 2. CPF ou CNPJ (inclusive alfanumérico) — mesmas funções do CRM
-- ---------------------------------------------------------------------------
create or replace function private.documento_normaliza(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(upper(coalesce(p, '')), '[^0-9A-Z]', '', 'g'), '');
$$;

-- Dígito do CNPJ: pesos 2..9 da direita para a esquerda; valor = ascii - 48
create or replace function private.cnpj_digito(p_base text)
returns int language plpgsql immutable set search_path = '' as $$
declare
  v_sum int := 0;
  v_w   int := 2;
  i     int;
begin
  for i in reverse length(p_base)..1 loop
    v_sum := v_sum + (ascii(substr(p_base, i, 1)) - 48) * v_w;
    v_w := case when v_w = 9 then 2 else v_w + 1 end;
  end loop;
  return case when v_sum % 11 < 2 then 0 else 11 - v_sum % 11 end;
end $$;

-- Dígito do CPF: pesos (n+1)..2 da esquerda para a direita
create or replace function private.cpf_digito(p_base text)
returns int language plpgsql immutable set search_path = '' as $$
declare
  v_sum int := 0;
  n     int := length(p_base);
  i     int;
begin
  for i in 1..n loop
    v_sum := v_sum + substr(p_base, i, 1)::int * (n + 2 - i);
  end loop;
  return case when (v_sum * 10) % 11 = 10 then 0 else (v_sum * 10) % 11 end;
end $$;

-- Mesma regra de src/app/crm/core/documento.ts
create or replace function private.documento_valido(p text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  c  text := private.documento_normaliza(p);
  d1 int;
begin
  if c is null then return false; end if;
  if c ~ '^[0-9]{11}$' then
    if c ~ '^(.)\1{10}$' then return false; end if;
    d1 := private.cpf_digito(left(c, 9));
    return right(c, 2) = d1::text || private.cpf_digito(left(c, 9) || d1::text)::text;
  end if;
  if c ~ '^[0-9A-Z]{12}[0-9]{2}$' then
    if c ~ '^(.)\1{13}$' then return false; end if;
    d1 := private.cnpj_digito(left(c, 12));
    return right(c, 2) = d1::text || private.cnpj_digito(left(c, 12) || d1::text)::text;
  end if;
  return false;
end $$;

revoke all on function private.documento_normaliza(text) from public, anon, authenticated;
revoke all on function private.cnpj_digito(text) from public, anon, authenticated;
revoke all on function private.cpf_digito(text) from public, anon, authenticated;
revoke all on function private.documento_valido(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Planos e funções (valores em centavos)
-- ---------------------------------------------------------------------------
create table public.app_plans (
  slug             text primary key,
  nome             text not null,
  preco_base       int  not null check (preco_base > 0),
  preco_funcao     int  not null check (preco_funcao >= 0),
  fidelidade_meses int  not null default 0 check (fidelidade_meses >= 0),
  ordem            int  not null,
  ativo            boolean not null default true
);
insert into public.app_plans (slug, nome, preco_base, preco_funcao, fidelidade_meses, ordem) values
  ('mensal',    'Mensal',    46000, 23000, 0,  1),
  ('semestral', 'Semestral', 40000, 20000, 6,  2),
  ('anual',     'Anual',     36000, 18000, 12, 3);

create table public.app_features (
  slug       text primary key,
  nome       text not null,
  capability text,                         -- capacidade correspondente no Agent Builder
  disponivel boolean not null default false, -- só vende o que o agente já faz
  ordem      int not null
);
insert into public.app_features (slug, nome, capability, disponivel, ordem) values
  ('agendamento',  'Agendamento',              'scheduling', true,  1),
  ('followup',     'Follow-up',                'followup',   true,  2),
  ('audio_imagem', 'Áudio e imagem',           null,         false, 3),
  ('pedidos',      'Pedidos e orçamentos',     null,         false, 4),
  ('pagamento',    'Cobrança por Pix ou link', null,         false, 5),
  ('canais',       'Instagram e site',         null,         false, 6);

-- ---------------------------------------------------------------------------
-- 4. Empresas, agentes e assinaturas
-- ---------------------------------------------------------------------------
create table public.companies (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null check (length(nome) between 2 and 120),
  documento     text not null,             -- CPF ou CNPJ sem máscara
  cidade        text check (length(cidade) <= 80),
  uf            text check (uf ~ '^[A-Z]{2}$'),
  segmento      text check (length(segmento) <= 60),
  criado_em     timestamptz not null default now()
);
create index companies_documento_idx on public.companies(documento);

create table public.company_members (
  user_id    uuid primary key references auth.users(id) on delete cascade, -- uma empresa por login
  company_id uuid not null references public.companies(id) on delete cascade,
  papel      text not null default 'dono' check (papel in ('dono','equipe')),
  criado_em  timestamptz not null default now()
);
create index company_members_company_idx on public.company_members(company_id);

create function private.my_company() returns uuid
language sql stable security definer set search_path = '' as $$
  select company_id from public.company_members where user_id = auth.uid();
$$;
revoke all on function private.my_company() from public, anon;
grant execute on function private.my_company() to authenticated, service_role;

create table public.company_agents (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null unique references public.companies(id) on delete cascade,
  nome               text not null check (length(nome) between 1 and 60),
  config             jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) < 100000),
  config_publicada   jsonb,                -- a que está atendendo de verdade
  status             text not null default 'rascunho'
                     check (status in ('rascunho','em_revisao','no_ar','pausado','desconectado','encerrado')),
  whatsapp           text check (whatsapp ~ '^55[0-9]{10,11}$'),
  numero_conectado   boolean not null default false,
  evolution_instance text unique,
  builder_agent_id   uuid references public.agents(id) on delete set null,
  ajuste_automatico  boolean not null default true, -- só tamanho e clareza do texto
  no_ar_desde        timestamptz,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now()
);
create index company_agents_builder_idx on public.company_agents(builder_agent_id);

create table public.subscriptions (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  plan_slug         text not null references public.app_plans(slug),
  features          text[] not null default '{}',
  mensalidade       int not null check (mensalidade > 0), -- valor congelado no aceite
  fidelidade_meses  int not null,
  forma_pagamento   text check (forma_pagamento in ('cartao','pix_automatico','boleto')),
  status            text not null default 'aguardando_ativacao'
                    check (status in ('aguardando_ativacao','gratis','ativa','inadimplente','cancelamento_pedido','cancelada')),
  gratis_ate        date,
  primeira_cobranca date,
  fidelidade_ate    date,
  gateway_id        text,
  cancelada_em      timestamptz,
  motivo_cancelamento text check (length(motivo_cancelamento) <= 500),
  criado_em         timestamptz not null default now()
);
create index subscriptions_company_idx on public.subscriptions(company_id);
create index subscriptions_plan_idx on public.subscriptions(plan_slug);
create unique index subscriptions_uma_aberta on public.subscriptions(company_id) where status <> 'cancelada';

-- O que foi aceito, exatamente como apareceu na tela
create table public.contract_acceptances (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  user_id         uuid references auth.users(id) on delete set null,
  versao          text not null check (length(versao) between 1 and 40),
  resumo          jsonb not null,
  aceite_dados    boolean not null check (aceite_dados),
  aceito_em       timestamptz not null default now()
);
create index contract_acceptances_company_idx on public.contract_acceptances(company_id);
create index contract_acceptances_sub_idx on public.contract_acceptances(subscription_id);
create index contract_acceptances_user_idx on public.contract_acceptances(user_id);

-- Um mês grátis por CPF/CNPJ, mesmo que a pessoa crie outra conta
create table private.free_month_used (
  documento text primary key,
  usado_em  timestamptz not null default now()
);
revoke all on private.free_month_used from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Ajustes da IA: pedidos, sugestões e regras
-- ---------------------------------------------------------------------------
create table public.agent_requests (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  agent_id      uuid not null references public.company_agents(id) on delete cascade,
  tipo          text not null check (tipo in ('mudanca','correcao','erro')),
  origem        text not null default 'texto' check (origem in ('texto','conversa','print')),
  texto         text not null check (length(texto) between 3 and 2000),
  motivo        text check (length(motivo) <= 60),
  conversa_ref  text check (length(conversa_ref) <= 120),
  trecho        jsonb check (pg_column_size(trecho) < 20000),
  print_path    text check (length(print_path) <= 300),
  -- preenchidos pelo servidor, para o cliente conferir antes de aplicar
  antes         text,
  depois        text,
  regra         text check (length(regra) <= 1000),
  status        text not null default 'preparando'
                check (status in ('preparando','aguardando_ok','aplicado','desfeito','descartado','em_analise','corrigido')),
  resposta      text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check (origem <> 'print' or print_path is not null),
  check (status not in ('aguardando_ok','aplicado') or (regra is not null and depois is not null))
);
create index agent_requests_company_idx on public.agent_requests(company_id, criado_em desc);
create index agent_requests_agent_idx on public.agent_requests(agent_id);

create table public.agent_suggestions (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  agent_id          uuid not null references public.company_agents(id) on delete cascade,
  categoria         text not null check (categoria in ('tamanho','clareza','conhecimento','atendimento')),
  titulo            text not null check (length(titulo) <= 120),
  motivo            text not null check (length(motivo) <= 300),
  ocorrencias       int not null default 1 check (ocorrencias > 0),
  pergunta          text,
  resposta_atual    text,
  resposta_sugerida text,
  regra             text not null check (length(regra) <= 1000),
  status            text not null default 'pendente' check (status in ('pendente','aprovada','recusada','automatica','desfeita')),
  criado_em         timestamptz not null default now(),
  decidido_em       timestamptz,
  -- sozinha, a IA só mexe em tamanho e clareza; o resto sempre precisa do ok do cliente
  check (status <> 'automatica' or categoria in ('tamanho','clareza'))
);
create index agent_suggestions_company_idx on public.agent_suggestions(company_id, criado_em desc);
create index agent_suggestions_agent_idx on public.agent_suggestions(agent_id);

create table public.agent_rules (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  agent_id      uuid not null references public.company_agents(id) on delete cascade,
  texto         text not null check (length(texto) between 3 and 1000),
  request_id    uuid unique references public.agent_requests(id) on delete cascade,
  suggestion_id uuid unique references public.agent_suggestions(id) on delete cascade,
  ativa         boolean not null default true,
  criado_em     timestamptz not null default now()
);
create index agent_rules_agent_idx on public.agent_rules(agent_id) where ativa;
create index agent_rules_company_idx on public.agent_rules(company_id);

-- ---------------------------------------------------------------------------
-- 6. Leitura: cada cliente vê só a própria empresa; a equipe vê todas
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['app_plans','app_features','companies','company_members','company_agents','subscriptions',
                           'contract_acceptances','agent_requests','agent_suggestions','agent_rules'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select on public.app_plans, public.app_features to anon;
create policy "todos leem planos"  on public.app_plans    for select to anon, authenticated using (ativo);
create policy "todos leem funcoes" on public.app_features for select to anon, authenticated using (true);
create policy "propria empresa" on public.companies            for select to authenticated using (id         = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.company_members      for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.company_agents       for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.subscriptions        for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.contract_acceptances for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.agent_requests       for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.agent_suggestions    for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));
create policy "propria empresa" on public.agent_rules          for select to authenticated using (company_id = (select private.my_company()) or (select private.is_staff()));

-- ---------------------------------------------------------------------------
-- 7. Ações do cliente
-- ---------------------------------------------------------------------------
create function private.need_company() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.my_company();
begin
  if auth.uid() is null then raise exception 'Faça login para continuar' using errcode = '42501'; end if;
  if v is null then raise exception 'Cadastre sua empresa primeiro' using errcode = 'P0002'; end if;
  return v;
end $$;

create function private.need_staff() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then raise exception 'Só a equipe da IONEXT pode fazer isso' using errcode = '42501'; end if;
end $$;

create function public.app_create_company(p_nome text, p_documento text, p_cidade text, p_uf text, p_segmento text, p_nome_ia text default 'Assistente')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_id uuid;
begin
  if v_user is null then raise exception 'Faça login para continuar' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('ionext-app-user:' || v_user));
  select company_id into v_id from public.company_members where user_id = v_user;
  if v_id is not null then return v_id; end if;
  if not private.documento_valido(p_documento) then raise exception 'CPF ou CNPJ inválido' using errcode = '22023'; end if;
  insert into public.companies (nome, documento, cidade, uf, segmento)
  values (trim(p_nome), private.documento_normaliza(p_documento), trim(p_cidade), upper(trim(p_uf)), p_segmento) returning id into v_id;
  insert into public.company_members (user_id, company_id) values (v_user, v_id);
  insert into public.company_agents (company_id, nome) values (v_id, trim(p_nome_ia));
  return v_id;
end $$;

-- Salva o rascunho. O que está no ar só muda quando a IONEXT publica.
create function public.app_save_agent(p_nome text, p_config jsonb, p_whatsapp text default null, p_ajuste_automatico boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); v_tel text := nullif(regexp_replace(coalesce(p_whatsapp,''), '\D', '', 'g'), '');
begin
  if length(v_tel) in (10, 11) then v_tel := '55' || v_tel; end if;
  update public.company_agents set
    nome = trim(p_nome), config = p_config,
    numero_conectado = numero_conectado and (v_tel is null or v_tel is not distinct from whatsapp),
    whatsapp = coalesce(v_tel, whatsapp),
    ajuste_automatico = coalesce(p_ajuste_automatico, ajuste_automatico),
    atualizado_em = now()
  where company_id = v_co and status <> 'encerrado';
  if not found then raise exception 'Agente não encontrado' using errcode = 'P0002'; end if;
end $$;

create function public.app_quote(p_plan text, p_features text[] default '{}') returns int
language plpgsql stable security definer set search_path = '' as $$
declare p public.app_plans; v_f text[] := coalesce((select array_agg(distinct f) from unnest(p_features) f), '{}');
begin
  select * into p from public.app_plans where slug = p_plan and ativo;
  if not found then raise exception 'Plano desconhecido' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_f) f where not exists (select 1 from public.app_features a where a.slug = f and a.disponivel)) then
    raise exception 'Uma das funções ainda não está disponível' using errcode = '22023';
  end if;
  return p.preco_base + p.preco_funcao * cardinality(v_f);
end $$;

create function public.app_accept_contract(p_plan text, p_features text[], p_forma text, p_versao text, p_aceite_dados boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_co uuid := private.need_company(); v_valor int := public.app_quote(p_plan, p_features);
  p public.app_plans; c public.companies; v_sub uuid;
  v_f text[] := coalesce((select array_agg(distinct f order by f) from unnest(p_features) f), '{}');
begin
  if p_aceite_dados is not true then raise exception 'É preciso autorizar o tratamento dos dados' using errcode = '22023'; end if;
  if p_forma is null then raise exception 'Escolha a forma de pagamento' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('ionext-app-sub:' || v_co));
  if exists (select 1 from public.subscriptions where company_id = v_co and status not in ('cancelada','aguardando_ativacao')) then
    raise exception 'Já existe um plano em andamento' using errcode = '23505';
  end if;
  -- antes da ativação dá para trocar de plano: o aceite anterior fica guardado
  update public.subscriptions set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = 'Trocou de plano antes de ativar'
   where company_id = v_co and status = 'aguardando_ativacao';
  select * into p from public.app_plans where slug = p_plan;
  select * into c from public.companies where id = v_co;
  insert into public.subscriptions (company_id, plan_slug, features, mensalidade, fidelidade_meses, forma_pagamento)
  values (v_co, p_plan, v_f, v_valor, p.fidelidade_meses, p_forma) returning id into v_sub;
  -- quem cancelou e voltou recomeça do rascunho
  update public.company_agents set status = 'rascunho', atualizado_em = now() where company_id = v_co and status = 'encerrado';
  insert into public.contract_acceptances (company_id, subscription_id, user_id, versao, aceite_dados, resumo)
  values (v_co, v_sub, auth.uid(), p_versao, true, jsonb_build_object(
    'contratante', c.nome, 'documento', c.documento, 'plano', p.nome, 'funcoes', v_f, 'mensalidade_centavos', v_valor,
    'fidelidade_meses', p.fidelidade_meses, 'forma_pagamento', p_forma,
    'mes_gratis', not exists (select 1 from private.free_month_used where documento = c.documento)));
  return v_sub;
end $$;

create function public.app_send_to_review() returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company();
begin
  if not exists (select 1 from public.subscriptions where company_id = v_co and status in ('aguardando_ativacao','gratis','ativa')) then
    raise exception 'Aceite o contrato antes de ativar' using errcode = '22023';
  end if;
  update public.company_agents set status = 'em_revisao', atualizado_em = now()
   where company_id = v_co and numero_conectado and status in ('rascunho','em_revisao');
  if not found then raise exception 'Conecte o número antes de enviar para revisão' using errcode = '22023'; end if;
end $$;

create function public.app_pause_agent(p_pausar boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); v text;
begin
  if not p_pausar and not exists (select 1 from public.subscriptions where company_id = v_co and status in ('gratis','ativa','cancelamento_pedido')) then
    raise exception 'O plano não está ativo' using errcode = '22023';
  end if;
  update public.company_agents set status = case when p_pausar then 'pausado' else 'no_ar' end, atualizado_em = now()
   where company_id = v_co and status = case when p_pausar then 'no_ar' else 'pausado' end returning status into v;
  if v is null then raise exception 'Não dá para mudar a situação da IA agora' using errcode = '22023'; end if;
  return v;
end $$;

-- No mês grátis (ou antes de ativar) cancela na hora, sem cobrança. Depois, vira um pedido para a IONEXT tratar.
create function public.app_cancel(p_motivo text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); s public.subscriptions; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into s from public.subscriptions where company_id = v_co and status <> 'cancelada' for update;
  if not found then raise exception 'Não há plano para cancelar' using errcode = 'P0002'; end if;
  if s.status = 'aguardando_ativacao' or (s.status = 'gratis' and v_hoje <= s.gratis_ate) then
    update public.subscriptions set status = 'cancelada', cancelada_em = now(), motivo_cancelamento = p_motivo where id = s.id;
    update public.company_agents set status = 'encerrado', atualizado_em = now() where company_id = v_co;
    return 'cancelada';
  end if;
  update public.subscriptions set status = 'cancelamento_pedido', motivo_cancelamento = p_motivo where id = s.id;
  return 'cancelamento_pedido';
end $$;

create function public.app_new_request(p_tipo text, p_texto text, p_origem text default 'texto', p_conversa text default null,
  p_trecho jsonb default null, p_print text default null, p_motivo text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); v_ag uuid; v_id uuid;
begin
  if p_print is not null and split_part(p_print, '/', 1) <> v_co::text then raise exception 'Print inválido' using errcode = '42501'; end if;
  if (select count(*) from public.agent_requests where company_id = v_co and criado_em > now() - interval '1 day') >= 50 then
    raise exception 'Limite de 50 pedidos por dia atingido' using errcode = '54000';
  end if;
  select id into v_ag from public.company_agents where company_id = v_co;
  insert into public.agent_requests (company_id, agent_id, tipo, texto, origem, conversa_ref, trecho, print_path, motivo, status)
  values (v_co, v_ag, p_tipo, p_texto, p_origem, p_conversa, p_trecho, p_print, p_motivo,
          case when p_tipo = 'erro' then 'em_analise' else 'preparando' end) returning id into v_id;
  return v_id;
end $$;

create function public.app_decide_request(p_id uuid, p_aplicar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); r public.agent_requests;
begin
  update public.agent_requests set status = case when p_aplicar then 'aplicado' else 'descartado' end, atualizado_em = now()
   where id = p_id and company_id = v_co and status = 'aguardando_ok' returning * into r;
  if not found then raise exception 'Este pedido não está esperando o seu ok' using errcode = 'P0002'; end if;
  if p_aplicar then
    insert into public.agent_rules (company_id, agent_id, texto, request_id) values (v_co, r.agent_id, r.regra, r.id);
  end if;
end $$;

create function public.app_decide_suggestion(p_id uuid, p_aprovar boolean, p_texto text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company(); s public.agent_suggestions;
begin
  update public.agent_suggestions set status = case when p_aprovar then 'aprovada' else 'recusada' end, decidido_em = now()
   where id = p_id and company_id = v_co and status = 'pendente' returning * into s;
  if not found then raise exception 'Esta sugestão já foi decidida' using errcode = 'P0002'; end if;
  if p_aprovar then
    insert into public.agent_rules (company_id, agent_id, texto, suggestion_id)
    values (v_co, s.agent_id, coalesce(nullif(trim(p_texto), ''), s.regra), s.id);
  end if;
end $$;

create function public.app_undo(p_request uuid default null, p_suggestion uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company();
begin
  update public.agent_rules set ativa = false where company_id = v_co and ativa and (request_id = p_request or suggestion_id = p_suggestion);
  if not found then raise exception 'Não há ajuste para desfazer' using errcode = 'P0002'; end if;
  update public.agent_requests set status = 'desfeito', atualizado_em = now() where id = p_request and company_id = v_co;
  update public.agent_suggestions set status = 'desfeita', decidido_em = now() where id = p_suggestion and company_id = v_co;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Ações da equipe da IONEXT
-- ---------------------------------------------------------------------------
-- Coloca no ar e só então começa o mês grátis
create function public.app_activate(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.company_agents; s public.subscriptions; v_doc text; v_gratis boolean; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_cob date;
begin
  perform private.need_staff();
  select * into a from public.company_agents where id = p_agent for update;
  if not found or a.status <> 'em_revisao' then raise exception 'Este agente não está em revisão' using errcode = '22023'; end if;
  if not a.numero_conectado then raise exception 'O número não está conectado' using errcode = '22023'; end if;
  select * into s from public.subscriptions where company_id = a.company_id and status <> 'cancelada' for update;
  if not found then raise exception 'O cliente ainda não aceitou o contrato' using errcode = '22023'; end if;
  if s.status = 'aguardando_ativacao' then
    select documento into v_doc from public.companies where id = a.company_id;
    insert into private.free_month_used (documento) values (v_doc) on conflict do nothing;
    v_gratis := found;
    v_cob := case when v_gratis then (v_hoje + interval '1 month')::date else v_hoje end;
    update public.subscriptions set
      status = case when v_gratis then 'gratis' else 'ativa' end,
      gratis_ate = case when v_gratis then v_cob - 1 end, primeira_cobranca = v_cob,
      fidelidade_ate = case when fidelidade_meses > 0 then (v_cob + make_interval(months => fidelidade_meses))::date - 1 end
    where id = s.id returning * into s;
  end if;
  update public.company_agents set status = 'no_ar', config_publicada = config, no_ar_desde = coalesce(no_ar_desde, now()), atualizado_em = now() where id = a.id;
  return jsonb_build_object('status', s.status, 'gratis_ate', s.gratis_ate, 'primeira_cobranca', s.primeira_cobranca, 'fidelidade_ate', s.fidelidade_ate);
end $$;

create function public.app_return_to_client(p_agent uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_staff();
  update public.company_agents set status = 'rascunho', atualizado_em = now() where id = p_agent and status = 'em_revisao';
  if not found then raise exception 'Este agente não está em revisão' using errcode = '22023'; end if;
end $$;

create function public.app_resolve_error(p_id uuid, p_resposta text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_staff();
  update public.agent_requests set status = 'corrigido', resposta = p_resposta, atualizado_em = now() where id = p_id and tipo = 'erro' and status = 'em_analise';
  if not found then raise exception 'Erro não encontrado ou já corrigido' using errcode = 'P0002'; end if;
end $$;

-- Funções: nada para visitantes; o login decide o resto dentro de cada uma
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and p.proname like 'app\_%') or (n.nspname = 'private' and p.proname in ('need_company','need_staff')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.app_quote(text, text[]) to anon;

-- ---------------------------------------------------------------------------
-- 9. Prints das conversas: bucket privado, uma pasta por empresa
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prints', 'prints', false, 8388608, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;
create policy "envia print da propria empresa" on storage.objects for insert to authenticated
  with check (bucket_id = 'prints' and (storage.foldername(name))[1] = (select private.my_company())::text);
create policy "le print da propria empresa" on storage.objects for select to authenticated
  using (bucket_id = 'prints' and ((storage.foldername(name))[1] = (select private.my_company())::text or (select private.is_staff())));
