-- Contratação e mensalidade pelo app do cliente (Asaas). Vai antes do deploy: nada aqui muda o que já está no ar.
-- Os ids do serviço de pagamento e a situação da cobrança só são escritos pelo servidor.
alter table public.companies     add column if not exists gateway_cliente text unique;
alter table public.subscriptions add column if not exists gateway_checkouts text[] not null default '{}'; -- telas de cartão abertas
alter table public.subscriptions add column if not exists gateway_reserva timestamptz;                    -- evita duas assinaturas com dois toques
alter table public.subscriptions add column if not exists gateway_encerrado boolean not null default false;
create unique index if not exists subscriptions_gateway_idx on public.subscriptions(gateway_id) where gateway_id is not null;
comment on column public.subscriptions.gateway_id is 'Assinatura no Asaas (sub_...). Vazio = o cliente ainda não cadastrou o pagamento.';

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
  update public.subscriptions set status = 'cancelada', cancelada_em = now() where id = p_sub and status in ('cancelamento_pedido','inadimplente') returning company_id into v_co;
  if v_co is null then raise exception 'Só dá para encerrar quem pediu para cancelar ou está em atraso' using errcode = '22023'; end if;
  update public.company_agents set status = 'encerrado', atualizado_em = now() where company_id = v_co;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app_free_month()','app_change_payment(text)','app_staff_go_live(uuid)','app_staff_end(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
