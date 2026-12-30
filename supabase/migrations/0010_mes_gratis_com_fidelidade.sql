-- O mês grátis vale só nos planos com fidelidade e fica fora do prazo: 1 mês grátis + 6 (ou 12) meses pagos.
-- O mensal cobra desde o dia em que a IA entra no ar e não gasta o mês grátis do CPF ou CNPJ.
-- Mesmas funções da 0009 (aceite) e da 0002 (ativação); quem já foi ativado não muda.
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
    'mes_gratis', p.fidelidade_meses > 0 and not exists (select 1 from private.free_month_used where documento = c.documento)));
  return v_sub;
end $$;

create or replace function public.app_activate(p_agent uuid) returns jsonb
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
    v_gratis := false;
    if s.fidelidade_meses > 0 then
      insert into private.free_month_used (documento) values (v_doc) on conflict do nothing;
      v_gratis := found;
    end if;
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
