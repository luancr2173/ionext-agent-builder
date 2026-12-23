-- Dois clientes (A e B), um membro da equipe (S) e visitante. Tudo roda numa transação e é desfeito.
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
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000b','b@x'),('00000000-0000-0000-0000-00000000000c','c@x'),('00000000-0000-0000-0000-0000000000ff','s@x');
insert into private.staff(user_id) values ('00000000-0000-0000-0000-0000000000ff');
grant all on all functions in schema pg_temp to public;

-- visitante
set local role anon;
select pg_temp.ok((select count(*)=3 from public.app_plans),'visitante vê os planos');
select pg_temp.falha('select * from public.companies','permission denied');
select pg_temp.falha('select * from public.agents','permission denied');
select pg_temp.falha($$select public.app_create_company('X','52998224725','B','DF','Loja')$$,'permission denied');

-- cliente A
set local role authenticated; select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select pg_temp.falha($$select public.app_accept_contract('mensal','{}','cartao','v1',true)$$,'Cadastre sua empresa');
select pg_temp.falha($$select public.app_create_company('Clinica A','11111111111','Brasília','DF','Clínica')$$,'inválido');
select public.app_create_company('Clinica A','529.982.247-25','Brasília','df','Clínica','Bia');
select pg_temp.ok((select count(*)=1 from public.companies),'A vê só a sua empresa');
-- Agent Builder fechado para clientes
select pg_temp.ok((select count(*)=0 from public.agents),'cliente não vê agentes do Builder');
select pg_temp.falha($$insert into public.agents(owner_id,name) values (auth.uid(),'invasor')$$,'row-level security');
select pg_temp.falha('truncate public.agents','permission denied');
-- preço vem do banco
select pg_temp.ok(public.app_quote('mensal','{agendamento}')=69000,'mensal 690');
select pg_temp.ok(public.app_quote('semestral','{agendamento,agendamento}')=60000,'função repetida não cobra duas vezes');
select pg_temp.ok(public.app_quote('anual','{agendamento}')=54000,'anual 540');
select pg_temp.falha($$select public.app_quote('anual','{canais}')$$,'não está disponível');
select pg_temp.ok(public.app_quote('semestral','{pedidos}')=60000,'pedidos entra por mais 200');
select pg_temp.ok(public.app_quote('semestral','{pedidos,pagamento}')=80000,'pedidos com Pix soma as duas funções');
select pg_temp.falha($$select public.app_quote('semestral','{pagamento}')$$,'precisa de Pedidos');
-- escrita direta bloqueada
select pg_temp.falha($$update public.companies set nome='x'$$,'permission denied');
select pg_temp.falha($$update public.company_agents set status='no_ar'$$,'permission denied');
select pg_temp.falha($$insert into public.app_plans values('gratis','G',1,0,0,9,true)$$,'permission denied');
select pg_temp.falha('select * from private.staff','permission denied');
select pg_temp.falha($$insert into private.staff values(auth.uid())$$,'permission denied');
-- ordem das etapas
select public.app_save_agent('Bia','{"tom":"acolhedor"}','(61) 90000-0000');
select pg_temp.falha('select public.app_send_to_review()','Aceite o contrato');
select pg_temp.falha($$select public.app_accept_contract('semestral','{}','cartao','v1',false)$$,'autorizar');
select public.app_accept_contract('mensal','{}','cartao','v1',true);
select public.app_accept_contract('semestral','{agendamento}','boleto','v1',true);
select pg_temp.ok((select count(*)=2 from public.contract_acceptances),'troca antes de ativar guarda os dois aceites');
select pg_temp.ok((select mensalidade=60000 from public.subscriptions where status='aguardando_ativacao'),'mensalidade congelada');
select pg_temp.falha('select public.app_send_to_review()','Conecte o número');
select pg_temp.falha($$select public.app_activate((select id from public.company_agents))$$,'equipe');
select pg_temp.falha($$select public.app_pause_agent(false)$$,'não está ativo');
reset role; update public.company_agents set numero_conectado=true; set local role authenticated;
select public.app_send_to_review();
-- equipe ativa; mês grátis começa agora
select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok((select count(*)=1 from public.company_agents),'equipe vê o pedido');
select public.app_activate((select id from public.company_agents));
select pg_temp.ok((select s.status='gratis' and s.primeira_cobranca=((now() at time zone 'America/Sao_Paulo')::date+interval '1 month')::date
  and s.gratis_ate=s.primeira_cobranca-1 and s.fidelidade_ate=(s.primeira_cobranca+interval '6 months')::date-1 from public.subscriptions s where status<>'cancelada'),'datas do mês grátis e da fidelidade');
select pg_temp.falha($$select public.app_activate((select id from public.company_agents))$$,'não está em revisão');

-- ajustes
select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select pg_temp.falha($$select public.app_accept_contract('anual','{}','cartao','v1',true)$$,'em andamento');
select public.app_new_request('mudanca','Não ofereça desconto');
select pg_temp.falha($$select public.app_decide_request((select id from public.agent_requests),true)$$,'não está esperando');
select pg_temp.falha($$select public.app_new_request('correcao','Preço errado','print',null,null,'00000000-0000-0000-0000-000000000000/a.png')$$,'Print inválido');
select pg_temp.falha($$select public.app_new_request('correcao','Preço errado','print')$$,'check');
select public.app_new_request('erro','Marcou sozinha');
reset role;
update public.agent_requests set status='aguardando_ok',regra='Não oferecer desconto',antes='a',depois='b' where tipo='mudanca';
insert into public.agent_suggestions(company_id,agent_id,categoria,titulo,motivo,ocorrencias,regra) select company_id,id,'conhecimento','Estacionamento','6 perguntaram',6,'Informar que há estacionamento' from public.company_agents;
select pg_temp.falha($$insert into public.agent_suggestions(company_id,agent_id,categoria,titulo,motivo,regra,status) select company_id,id,'conhecimento','Preço','x','mudar preço','automatica' from public.company_agents$$,'check');

-- cliente B não alcança nada de A
set local role authenticated; select pg_temp.sou('00000000-0000-0000-0000-00000000000b');
create temp table ids as select null::uuid r, null::uuid s; 
reset role; update ids set r=(select id from public.agent_requests where tipo='mudanca'), s=(select id from public.agent_suggestions); grant select on ids to authenticated; set local role authenticated;
select public.app_create_company('Outra','52998224725','Brasília','DF','Clínica');
select pg_temp.ok((select count(*)=1 and min(nome)='Outra' from public.companies),'B só vê B');
select pg_temp.ok((select count(*)=0 from public.agent_requests)and(select count(*)=0 from public.subscriptions)and(select count(*)=0 from public.contract_acceptances)and(select count(*)=0 from public.agent_suggestions),'B não vê dados de A');
select pg_temp.falha('select public.app_decide_request((select r from ids),true)','não está esperando');
select pg_temp.falha('select public.app_decide_suggestion((select s from ids),true)','já foi decidida');
select pg_temp.falha($$select public.app_resolve_error((select r from ids),'x')$$,'equipe');
insert into storage.objects(bucket_id,name) select 'prints', id||'/p.png' from public.companies;
select pg_temp.falha($$insert into storage.objects(bucket_id,name) values('prints','00000000-0000-0000-0000-000000000000/p.png')$$,'row-level security');

-- A decide e desfaz
select pg_temp.sou('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*)=0 from storage.objects),'A não vê o print de B');
select public.app_decide_request((select r from ids),true);
select public.app_decide_suggestion((select s from ids),true,'Temos estacionamento grátis');
select pg_temp.ok((select count(*)=2 from public.agent_rules where ativa),'duas regras valendo');
select public.app_undo(p_request => (select r from ids));
select pg_temp.ok((select count(*)=1 from public.agent_rules where ativa),'desfez só uma');
select pg_temp.falha('select public.app_undo()','Não há ajuste');
select pg_temp.ok(public.app_pause_agent(true)='pausado' and public.app_pause_agent(false)='no_ar','pausa e volta');
-- cancela no mês grátis
select pg_temp.ok(public.app_cancel('preço')='cancelada','cancela sem custo no mês grátis');
select pg_temp.falha('select public.app_cancel()','Não há plano');

-- B tem o mesmo CPF: não ganha outro mês grátis
select pg_temp.sou('00000000-0000-0000-0000-00000000000b');
select public.app_accept_contract('mensal','{}','pix_automatico','v1',true);
select pg_temp.ok((select (resumo->>'mes_gratis')='false' from public.contract_acceptances),'contrato avisa que não há mês grátis');
reset role; update public.company_agents set numero_conectado=true; set local role authenticated;
select public.app_send_to_review(); select pg_temp.sou('00000000-0000-0000-0000-0000000000ff');
select public.app_activate((select id from public.company_agents where status='em_revisao'));
select pg_temp.sou('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select status='ativa' and gratis_ate is null and fidelidade_ate is null from public.subscriptions),'segundo uso do CPF cobra direto; mensal sem fidelidade');
select pg_temp.ok(public.app_cancel()='cancelamento_pedido','depois do mês grátis vira pedido');
rollback;
\echo 'OK: app do cliente'
