-- Pix do pedido: o servidor gera o copia e cola com o total e o fluxo do n8n envia, sem passar pela IA.
alter table public.agent_orders
  add column delivery_fee_cents bigint check (delivery_fee_cents >= 0),  -- null = taxa a confirmar
  add column pix_requested_at   timestamptz,                             -- pedido com valor fechado: enviar o Pix
  add column pix_claimed_at     timestamptz,
  add column pix_sent_at        timestamptz,
  add column pix_code           text;                                    -- último código enviado

-- Entrega o Pix do último pedido confirmado do contato uma vez. Se o envio falhar, volta depois de 2 minutos.
create function public.claim_order_pix(p_agent_id uuid, p_jid text) returns setof public.agent_orders
language sql volatile security invoker set search_path = '' as $$
  update public.agent_orders o set pix_claimed_at = now()
   where o.id = (
     select i.id from public.agent_orders i
      where i.agent_id = p_agent_id and i.contact_jid = p_jid and i.status = 'confirmado'
      order by i.confirmed_at desc limit 1)
     and o.pix_requested_at is not null and o.pix_sent_at is null
     and o.confirmed_at > now() - interval '24 hours'
     and (o.pix_claimed_at is null or o.pix_claimed_at < now() - interval '2 minutes')
  returning o.*;
$$;
revoke all on function public.claim_order_pix(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_order_pix(uuid, text) to service_role;

-- continua "em breve" no app do cliente até ser testado numa conversa real
update public.app_features set capabilities = array['catalog_lookup', 'order_capture', 'pix_charge'] where slug = 'pagamento';
