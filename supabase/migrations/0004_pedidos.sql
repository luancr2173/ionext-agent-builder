-- Pedidos montados pelos agentes. O servidor calcula o total com o preço do catálogo;
-- o agente só informa itens e quantidades.
create table public.agent_orders (
  id               uuid primary key default gen_random_uuid(),
  agent_id         uuid not null references public.agents(id) on delete cascade,
  code             text not null,
  contact_jid      text not null,
  contact_phone    text not null default '',
  contact_name     text not null default '',
  status           text not null default 'rascunho' check (status in ('rascunho', 'substituido', 'confirmado')),
  items            jsonb not null,
  total_cents      bigint not null check (total_cents >= 0),
  has_pending      boolean not null default false,     -- item sem preço no catálogo
  delivery         text not null check (delivery in ('entrega', 'retirada', 'a_combinar')),
  address          text not null default '',
  notes            text not null default '',
  summary          text not null,
  draft_message_id text not null,                      -- mensagem do cliente que gerou o resumo
  confirmation     text,                               -- frase em que o cliente confirmou
  created_at       timestamptz not null default now(),
  confirmed_at     timestamptz,
  notice_claimed_at timestamptz,
  notified_at      timestamptz,
  unique (agent_id, code)
);
create index agent_orders_contact_idx on public.agent_orders (agent_id, contact_jid, created_at desc);

alter table public.agent_orders enable row level security;
revoke all on public.agent_orders from anon, authenticated;
grant select on public.agent_orders to authenticated;
grant all on public.agent_orders to service_role;
create policy "equipe le" on public.agent_orders for select to authenticated using ((select private.is_staff()));

-- Entrega cada pedido confirmado uma vez para o fluxo avisar a equipe. Se o envio falhar,
-- o pedido volta a aparecer depois de 2 minutos.
create function public.claim_order_notices(p_agent_id uuid) returns setof public.agent_orders
language sql volatile security invoker set search_path = '' as $$
  update public.agent_orders o set notice_claimed_at = now()
   where o.id in (
     select i.id from public.agent_orders i
      where i.agent_id = p_agent_id and i.status = 'confirmado' and i.notified_at is null
        and (i.notice_claimed_at is null or i.notice_claimed_at < now() - interval '2 minutes')
      order by i.confirmed_at limit 10 for update skip locked)
  returning o.*;
$$;
revoke all on function public.claim_order_notices(uuid) from public, anon, authenticated;
grant execute on function public.claim_order_notices(uuid) to service_role;

-- continua "em breve" no app do cliente até ser testado numa conversa real
update public.app_features set capabilities = array['catalog_lookup', 'order_capture'] where slug = 'pedidos';
