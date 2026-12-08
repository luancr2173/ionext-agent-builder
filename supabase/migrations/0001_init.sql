-- IONEXT Agent Builder — esquema inicial
-- Rode no SQL Editor do Supabase (ou `supabase db push`).

create extension if not exists vector;
create extension if not exists pgcrypto;

-- Clientes da IONEXT (a empresa dona do agente)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  segment text,
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

-- Agentes
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  name text not null,
  category text not null default 'comercial',
  -- draft | building | deployed | error | inactive
  status text not null default 'draft',
  config jsonb not null default '{}'::jsonb,
  -- hashes usados para decidir entre atualização leve e reconstrução
  structure_hash text,
  prompt_hash text,
  agent_key text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  n8n_workflow_id text,
  n8n_credential_id text,           -- credencial httpHeaderAuth criada para a tool de conhecimento
  webhook_url text,
  search_token_hash text,           -- sha256 do token que a tool usa (o token só existe no n8n)
  active boolean not null default false,
  last_build_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists agents_owner_idx on public.agents(owner_id, created_at desc);

-- Fontes de conhecimento (catálogo PDF, documentos, site, repositório…)
create table if not exists public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('catalog_pdf','document','website','repository')),
  name text not null,
  storage_path text,
  url text,
  -- pending | uploaded | processing | ready | error
  status text not null default 'pending',
  stats jsonb not null default '{}'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sources_agent_idx on public.knowledge_sources(agent_id);

-- Itens pesquisáveis: produtos extraídos do catálogo e trechos de documentos
create table if not exists public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.knowledge_sources(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null check (kind in ('product','chunk')),
  title text,
  content text not null,
  data jsonb not null default '{}'::jsonb,
  embedding vector(1536),
  fts tsvector generated always as (to_tsvector('portuguese', coalesce(title,'') || ' ' || content)) stored,
  created_at timestamptz not null default now()
);
create index if not exists items_agent_idx on public.knowledge_items(agent_id);
create index if not exists items_fts_idx on public.knowledge_items using gin(fts);
create index if not exists items_embedding_idx on public.knowledge_items using hnsw (embedding vector_cosine_ops);

-- Builds (cada construção/implantação, com o workflow gerado = versionamento)
create table if not exists public.builds (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  -- mode: full | prompt_only
  mode text not null default 'full',
  -- queued | preparing | analyzing | building | validating | deploying | deployed | error
  status text not null default 'queued',
  version int not null default 1,
  plan jsonb,
  workflow jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists builds_agent_idx on public.builds(agent_id, created_at desc);

create table if not exists public.build_logs (
  id bigserial primary key,
  build_id uuid not null references public.builds(id) on delete cascade,
  level text not null default 'info',
  step text not null,
  message text not null,
  data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists build_logs_build_idx on public.build_logs(build_id, id);

-- Busca híbrida (vetor + texto) restrita a um agente
create or replace function public.match_knowledge(
  p_agent_id uuid,
  p_query_embedding vector(1536),
  p_query_text text,
  p_match_count int default 8,
  p_source_kind text default null
) returns table (id uuid, kind text, title text, content text, data jsonb, score float)
language sql stable as $$
  with vec as (
    select i.id, 1 - (i.embedding <=> p_query_embedding) as sc
    from public.knowledge_items i join public.knowledge_sources src on src.id = i.source_id
    where i.agent_id = p_agent_id and i.embedding is not null and p_query_embedding is not null
      and (p_source_kind is null or src.kind = p_source_kind) and src.status = 'ready'
    order by i.embedding <=> p_query_embedding
    limit p_match_count * 3
  ), txt as (
    select i.id, ts_rank(i.fts, websearch_to_tsquery('portuguese', p_query_text)) as sc
    from public.knowledge_items i join public.knowledge_sources src on src.id = i.source_id
    where i.agent_id = p_agent_id and i.fts @@ websearch_to_tsquery('portuguese', p_query_text)
      and (p_source_kind is null or src.kind = p_source_kind) and src.status = 'ready'
    order by sc desc
    limit p_match_count * 3
  ), merged as (
    select id, sum(sc) as score from (
      select id, sc from vec
      union all
      select id, sc * 0.5 from txt
    ) u group by id
  )
  select i.id, i.kind, i.title, i.content, i.data, m.score
  from merged m join public.knowledge_items i on i.id = m.id
  order by m.score desc
  limit p_match_count;
$$;

-- RLS: cada usuário só enxerga o que é dele
alter table public.clients enable row level security;
alter table public.agents enable row level security;
alter table public.knowledge_sources enable row level security;
alter table public.knowledge_items enable row level security;
alter table public.builds enable row level security;
alter table public.build_logs enable row level security;

create policy "own clients" on public.clients for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own agents" on public.agents for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own sources" on public.knowledge_sources for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own items" on public.knowledge_items for select using (
  exists (select 1 from public.agents a where a.id = agent_id and a.owner_id = auth.uid())
);
create policy "own builds" on public.builds for select using (owner_id = auth.uid());
create policy "own build logs" on public.build_logs for select using (
  exists (select 1 from public.builds b where b.id = build_id and b.owner_id = auth.uid())
);

-- Bucket privado para os arquivos enviados
insert into storage.buckets (id, name, public, file_size_limit)
values ('knowledge', 'knowledge', false, 52428800)
on conflict (id) do nothing;

create policy "upload own knowledge files" on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read own knowledge files" on storage.objects for select to authenticated
  using (bucket_id = 'knowledge' and (storage.foldername(name))[1] = auth.uid()::text);

-- Modo "Claude do chat": o pedido de plano fica aqui enquanto o build espera
alter table public.builds add column if not exists plan_request jsonb;
