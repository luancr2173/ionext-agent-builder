-- Contratação e mensalidade pelo app do cliente (Asaas). Vai antes do deploy: nada aqui muda o que já está no ar.
-- Os ids do serviço de pagamento e a situação da cobrança só são escritos pelo servidor.
alter table public.companies     add column if not exists gateway_cliente text unique;
alter table public.subscriptions add column if not exists gateway_checkouts text[] not null default '{}'; -- telas de cartão abertas
alter table public.subscriptions add column if not exists gateway_reserva timestamptz;                    -- evita duas assinaturas com dois toques
alter table public.subscriptions add column if not exists gateway_encerrado boolean not null default false;
create unique index if not exists subscriptions_gateway_idx on public.subscriptions(gateway_id) where gateway_id is not null;
comment on column public.subscriptions.gateway_id is 'Assinatura no Asaas (sub_...). Vazio = o cliente ainda não cadastrou o pagamento.';

-- Multa por sair antes do fim da fidelidade: um percentual das mensalidades que ainda faltam vencer.
-- O percentual fica no plano e é copiado para o contrato no aceite: mudar o plano não muda quem já contratou.
-- Para trocar: update public.app_plans set multa_pct = 20 where fidelidade_meses > 0;
alter table public.app_plans     add column if not exists multa_pct int not null default 0 check (multa_pct between 0 and 100);
update public.app_plans set multa_pct = 30 where fidelidade_meses > 0;
alter table public.subscriptions add column if not exists multa_pct int not null default 0 check (multa_pct between 0 and 100);
alter table public.subscriptions add column if not exists multa int check (multa >= 0); -- centavos, fixada no dia do pedido
alter table public.subscriptions add column if not exists multa_cobranca text;          -- cobrança da multa no Asaas

create function private.exit_fee(s public.subscriptions) returns int
language sql stable security definer set search_path = '' as $$
  select case when s.fidelidade_meses = 0 or s.primeira_cobranca is null or h.hoje <= coalesce(s.gratis_ate, h.hoje - 1) then 0
    else round((select count(*) from generate_series(0, s.fidelidade_meses - 1) m where (s.primeira_cobranca + make_interval(months => m))::date > h.hoje) * s.mensalidade * s.multa_pct / 100.0)::int end
  from (select (now() at time zone 'America/Sao_Paulo')::date as hoje) h;
$$;
revoke all on function private.exit_fee(public.subscriptions) from public, anon, authenticated;

-- Quanto custa sair hoje (ou o valor já fixado no pedido). O cliente vê a dele; a equipe, a de todos.
create function public.app_exit_fee(p_sub uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare s public.subscriptions;
begin
  select * into s from public.subscriptions where id = p_sub and (company_id = private.my_company() or private.is_staff());
  if not found then raise exception 'Plano não encontrado' using errcode = 'P0002'; end if;
  return coalesce(s.multa, private.exit_fee(s));
end $$;

-- Mesmas funções da 0002, agora com a multa
create or replace function public.app_accept_contract(p_plan text, p_features text[], p_forma text, p_versao text, p_aceite_dados boolean)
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
  insert into public.subscriptions (company_id, plan_slug, features, mensalidade, fidelidade_meses, multa_pct, forma_pagamento)
  values (v_co, p_plan, v_f, v_valor, p.fidelidade_meses, p.multa_pct, p_forma) returning id into v_sub;
  -- quem cancelou e voltou recomeça do rascunho
  update public.company_agents set status = 'rascunho', atualizado_em = now() where company_id = v_co and status = 'encerrado';
  insert into public.contract_acceptances (company_id, subscription_id, user_id, versao, aceite_dados, resumo)
  values (v_co, v_sub, auth.uid(), p_versao, true, jsonb_build_object(
    'contratante', c.nome, 'documento', c.documento, 'plano', p.nome, 'funcoes', v_f, 'mensalidade_centavos', v_valor,
    'fidelidade_meses', p.fidelidade_meses, 'multa_pct', p.multa_pct, 'forma_pagamento', p_forma,
    'mes_gratis', not exists (select 1 from private.free_month_used where documento = c.documento)));
  return v_sub;
end $$;

create or replace function public.app_cancel(p_motivo text default null) returns text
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
  update public.subscriptions set status = 'cancelamento_pedido', motivo_cancelamento = p_motivo, multa = coalesce(multa, private.exit_fee(s)) where id = s.id;
  return 'cancelamento_pedido';
end $$;

-- O contrato na tela precisa dizer a verdade sobre o mês grátis antes do aceite
create function public.app_free_month() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_co uuid := private.need_company();
begin
  return not exists (select 1 from private.free_month_used f join public.companies c on c.documento = f.documento where c.id = v_co);
end $$;

-- Outra forma de pagamento, enquanto nada está cadastrado no serviço de pagamento
create function public.app_change_payment(p_forma text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := private.need_company();
begin
  if p_forma is null or p_forma not in ('cartao','pix_automatico','boleto') then raise exception 'Escolha a forma de pagamento' using errcode = '22023'; end if;
  update public.subscriptions set forma_pagamento = p_forma
   where company_id = v_co and status in ('aguardando_ativacao','gratis','ativa','inadimplente') and gateway_id is null
     and (gateway_reserva is null or gateway_reserva < now() - interval '2 minutes');
  if not found then raise exception 'Não dá para trocar a forma de pagamento agora' using errcode = '22023'; end if;
end $$;

-- A equipe conectou o WhatsApp e construiu o agente: coloca no ar e começa o mês grátis
create function public.app_staff_go_live(p_agent uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.company_agents; s public.subscriptions; v_f text[];
begin
  perform private.need_staff();
  select * into a from public.company_agents where id = p_agent for update;
  if not found or a.status not in ('rascunho','em_revisao') then raise exception 'Este agente não está esperando ativação' using errcode = '22023'; end if;
  select * into s from public.subscriptions where company_id = a.company_id and status <> 'cancelada';
  if not found then raise exception 'O cliente ainda não aceitou o contrato' using errcode = '22023'; end if;
  v_f := coalesce((select array_agg(distinct f order by f) from jsonb_array_elements_text(
           case when jsonb_typeof(a.config -> 'funcoes') = 'array' then a.config -> 'funcoes' else '[]'::jsonb end) f), '{}');
  if v_f is distinct from coalesce((select array_agg(distinct f order by f) from unnest(s.features) f), '{}') then
    raise exception 'As funções do cadastro são diferentes das contratadas. Peça ao cliente para atualizar a contratação no app' using errcode = '22023';
  end if;
  update public.company_agents set numero_conectado = true, status = 'em_revisao' where id = a.id;
  return public.app_activate(a.id);
end $$;

-- Encerra um contrato depois do mês grátis (o cliente pediu e a equipe tratou)
create function public.app_staff_end(p_sub uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_co uuid;
begin
  perform private.need_staff();
  update public.subscriptions set status = 'cancelada', cancelada_em = now(), multa = coalesce(multa, private.exit_fee(subscriptions)) where id = p_sub and status in ('cancelamento_pedido','inadimplente') returning company_id into v_co;
  if v_co is null then raise exception 'Só dá para encerrar quem pediu para cancelar ou está em atraso' using errcode = '22023'; end if;
  update public.company_agents set status = 'encerrado', atualizado_em = now() where company_id = v_co;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app_exit_fee(uuid)','app_free_month()','app_change_payment(text)','app_staff_go_live(uuid)','app_staff_end(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
