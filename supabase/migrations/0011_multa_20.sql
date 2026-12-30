-- Multa por sair antes do fim da fidelidade: 20% das mensalidades que faltam, o mesmo do contrato gerado no Prospect.
-- Vale para novas contratações: o percentual de quem já contratou está copiado em subscriptions.multa_pct.
update public.app_plans set multa_pct = 20 where fidelidade_meses > 0;
