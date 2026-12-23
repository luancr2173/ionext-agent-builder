begin;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', m; end if; end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000a');
insert into public.agents(id, owner_id, name, agent_key) values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a','t','t');
insert into public.agent_orders(agent_id, code, contact_jid, status, items, total_cents, delivery, summary, draft_message_id, confirmed_at, pix_requested_at)
select '00000000-0000-0000-0000-0000000000a1', c, j, 'confirmado', '[]', 100, 'retirada', '', 'm', now() - a, case when p then now() end
from (values ('ANTIGO','x', interval '1 hour', true),('NOVO','x', interval '1 minute', true),('SEMPIX','y', interval '1 minute', false),('VELHO','z', interval '25 hours', true)) v(c,j,a,p);
grant all on all functions in schema pg_temp to public;
set local role service_role;
select pg_temp.ok((select string_agg(code, ',') = 'NOVO' from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','x')), 'só o último pedido do contato');
select pg_temp.ok((select count(*) = 0 from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','x')), 'não envia duas vezes');
update public.agent_orders set pix_claimed_at = now() - interval '3 minutes' where code = 'NOVO';
select pg_temp.ok((select count(*) = 1 from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','x')), 'envio que falhou volta');
update public.agent_orders set pix_claimed_at = null, pix_sent_at = now() where code = 'NOVO';
select pg_temp.ok((select count(*) = 0 from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','x')), 'enviado não volta');
select pg_temp.ok((select count(*) = 0 from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','y')), 'sem Pix pedido não envia');
select pg_temp.ok((select count(*) = 0 from public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','z')), 'pedido velho não envia');
set local role authenticated;
do $$ begin
  begin perform public.claim_order_pix('00000000-0000-0000-0000-0000000000a1','x'); exception when insufficient_privilege then return; end;
  raise exception 'FALHOU: cliente do app não pode chamar claim_order_pix';
end $$;
rollback;
