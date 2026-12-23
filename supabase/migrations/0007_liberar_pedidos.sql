-- "Pedidos e orçamentos" e "Cobrança por Pix" passam a ser vendidos no app, cada um pelo preço de uma função.
-- Publique antes o app com os campos de taxa, tempo e chave Pix.
update public.app_features set disponivel = true where slug in ('pedidos', 'pagamento');
update public.app_features set nome = 'Cobrança por Pix' where slug = 'pagamento'; -- link de pagamento ainda não existe

-- O Pix só funciona junto com os pedidos: sozinho, sairia pela metade do preço.
create or replace function public.app_quote(p_plan text, p_features text[] default '{}') returns int
language plpgsql stable security definer set search_path = '' as $$
declare p public.app_plans; v_f text[] := coalesce((select array_agg(distinct f) from unnest(p_features) f), '{}');
begin
  select * into p from public.app_plans where slug = p_plan and ativo;
  if not found then raise exception 'Plano desconhecido' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_f) f where not exists (select 1 from public.app_features a where a.slug = f and a.disponivel)) then
    raise exception 'Uma das funções ainda não está disponível' using errcode = '22023';
  end if;
  if 'pagamento' = any(v_f) and not 'pedidos' = any(v_f) then
    raise exception 'A cobrança por Pix precisa de Pedidos e orçamentos' using errcode = '22023';
  end if;
  return p.preco_base + p.preco_funcao * cardinality(v_f);
end $$;
