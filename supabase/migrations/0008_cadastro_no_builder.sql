-- O que o cliente preenche no app chega sozinho ao Agent Builder.
-- Cópia do cadastro que já foi levada: é com ela que o Builder descobre o que o cliente mudou depois.
-- Só o servidor escreve (o cliente do app já não tem permissão de escrita nesta tabela).
alter table public.company_agents add column if not exists importado jsonb;
comment on column public.company_agents.importado is 'Cadastro já levado ao Builder: {nome, empresa, config}. Vazio = ainda não foi.';
