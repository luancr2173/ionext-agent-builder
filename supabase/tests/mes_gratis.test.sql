-- Mês grátis só com fidelidade: o mensal cobra na hora e não gasta o mês grátis do documento.
begin;
create function pg_temp.sou(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p::text,''), true) $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', m; end if; end $$;
grant all on all functions in schema pg_temp to public;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-0000000000ff','s@x');
insert into private.staff(user_id) values ('00000000-0000-0000-0000-0000000000ff');

set local role authenticated; select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select public.app_create_company('Clinica A','529.982.247-25','Brasília','df','Clínica','Bia');
select public.app_save_agent('Bia','{"funcoes":[]}','(61) 90000-0000');
select public.app_accept_contract('mensal','{}','boleto','v1',true);
select pg_temp.ok((select (resumo->>'mes_gratis')='false' from public.contract_acceptances),'aceite do mensal não promete mês grátis');
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select public.app_staff_go_live((select id from public.company_agents));
select pg_temp.ok((select status='ativa' and gratis_ate is null and fidelidade_ate is null and primeira_cobranca=(now() at time zone 'America/Sao_Paulo')::date from public.subscriptions),'mensal cobra desde a ativação');
select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(public.app_free_month(),'mensal não gasta o mês grátis');

-- depois, no anual, ganha o mês grátis antes dos 12 meses
reset role; update public.subscriptions set status='cancelada'; update public.company_agents set status='encerrado'; set local role authenticated;
select public.app_accept_contract('anual','{}','boleto','v1',true);
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select public.app_staff_go_live((select id from public.company_agents));
select pg_temp.ok((select status='gratis' and primeira_cobranca=(h+interval '1 month')::date and fidelidade_ate=(primeira_cobranca+interval '12 months')::date-1
  from public.subscriptions, (select (now() at time zone 'America/Sao_Paulo')::date h) x where status<>'cancelada'),'anual: 1 mês grátis + 12 de fidelidade');
rollback;
\echo 'OK: mês grátis'
