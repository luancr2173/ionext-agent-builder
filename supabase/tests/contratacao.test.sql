-- Contratação: mês grátis na tela, troca de forma, ativação pela equipe e encerramento.
begin;
create function pg_temp.sou(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p::text,''), true) $$;
create function pg_temp.falha(q text, parte text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ilike '%'||parte||'%' then return; end if;
    raise exception 'Erro diferente do esperado (%): % em %', parte, sqlerrm, q; end;
  raise exception 'Deveria falhar e não falhou: %', q;
end $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FALHOU: %', m; end if; end $$;
grant all on all functions in schema pg_temp to public;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-0000000000ff','s@x');
insert into private.staff(user_id) values ('00000000-0000-0000-0000-0000000000ff');

set local role anon;
select pg_temp.falha('select public.app_free_month()','permission denied');

set local role authenticated; select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select public.app_create_company('Clinica A','529.982.247-25','Brasília','df','Clínica','Bia');
select pg_temp.ok(public.app_free_month(),'primeira vez tem mês grátis');
select public.app_save_agent('Bia','{"funcoes":["agendamento"]}','(61) 90000-0000');
select pg_temp.falha($$select public.app_change_payment('boleto')$$,'trocar');
select public.app_accept_contract('semestral','{}','cartao','v1',true);
select pg_temp.ok((select (resumo->>'mes_gratis')='true' from public.contract_acceptances),'semestral avisa do mês grátis');
select pg_temp.falha($$select public.app_change_payment('cheque')$$,'Escolha');
select public.app_change_payment('pix_automatico');
select pg_temp.ok((select forma_pagamento='pix_automatico' from public.subscriptions),'trocou a forma');
select pg_temp.falha($$update public.subscriptions set gateway_id='sub_x'$$,'permission denied');
select pg_temp.falha('select public.app_staff_go_live((select id from public.company_agents))','equipe');
select pg_temp.falha('select public.app_staff_end((select id from public.subscriptions))','equipe');

-- a equipe não ativa funções que não foram contratadas
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select pg_temp.falha('select public.app_staff_go_live((select id from public.company_agents))','diferentes das contratadas');
select pg_temp.ok((select not numero_conectado and status='rascunho' from public.company_agents),'nada mudou na recusa');
select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select public.app_accept_contract('semestral','{agendamento}','pix_automatico','v1',true);
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok((public.app_staff_go_live((select id from public.company_agents)))->>'status'='gratis','ativou com mês grátis');
select pg_temp.falha('select public.app_staff_go_live((select id from public.company_agents))','não está esperando');
select pg_temp.ok((select public.app_exit_fee(id)=0 from public.subscriptions where status='gratis'),'sem multa no mês grátis');
select pg_temp.falha($$select public.app_staff_end((select id from public.subscriptions where status='gratis'))$$,'Só dá para encerrar');

-- com cobrança cadastrada não troca mais a forma por aqui
reset role; update public.subscriptions set gateway_id='sub_1', gratis_ate=h-46, primeira_cobranca=h-45, fidelidade_ate=(h-45+interval '6 months')::date-1 from (select (now() at time zone 'America/Sao_Paulo')::date h) x where status='gratis';
set local role authenticated; select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select pg_temp.falha($$select public.app_change_payment('boleto')$$,'trocar');
select pg_temp.ok(not public.app_free_month(),'mês grátis já usado');
-- venceram 2 das 6 mensalidades (45 dias): faltam 4 x R$ 600 x 20%
select pg_temp.ok((select multa_pct=20 and public.app_exit_fee(id)=48000 from public.subscriptions where status='gratis'),'multa de R$ 480');
select pg_temp.ok(public.app_cancel()='cancelamento_pedido','depois do mês grátis vira pedido');
reset role; update public.app_plans set multa_pct=50; update public.subscriptions set primeira_cobranca=primeira_cobranca-60 where status='cancelamento_pedido'; set local role authenticated;
select pg_temp.ok((select public.app_exit_fee(id)=48000 from public.subscriptions where status='cancelamento_pedido'),'multa fixada no dia do pedido');
select pg_temp.ok((select (resumo->>'multa_pct')='20' from public.contract_acceptances order by aceito_em desc limit 1),'aceite guarda o percentual');
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select public.app_staff_end((select id from public.subscriptions where status='cancelamento_pedido'));
select pg_temp.ok((select status='encerrado' from public.company_agents),'encerrou');
select pg_temp.ok((select count(*)=1 from public.subscriptions where multa=48000),'encerrou com a mesma multa');
rollback;
\echo 'OK: contratação'
