-- Comprovante do Pix: o fluxo lê o arquivo e o servidor confere com o pedido. Só depois disso o pedido é liberado.
alter table public.agent_orders
  add column paid_at         timestamptz,  -- comprovante conferido: o pedido pode ser feito
  add column receipt_id      text,         -- código da transação (E...), único em todo o sistema
  add column receipt         jsonb,        -- última leitura do comprovante
  add column receipt_problem text;         -- por que o último comprovante não liberou o pedido

-- o mesmo comprovante nunca libera dois pedidos, nem de agentes diferentes
create unique index agent_orders_receipt_idx on public.agent_orders (lower(receipt_id)) where receipt_id is not null;
