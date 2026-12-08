-- Rode UMA vez no Postgres que o n8n usa (o mesmo da Julia).
-- Tabelas compartilhadas por todos os agentes criados pelo Agent Builder,
-- separadas pela coluna agent_key.

create table if not exists ionext_message_buffer (
  id bigserial primary key,
  agent_key text not null,
  jid text not null,
  message_id text not null,
  content text,
  created_at timestamptz not null default now()
);
create index if not exists ionext_buffer_idx on ionext_message_buffer(agent_key, jid, created_at);

create table if not exists ionext_leads (
  agent_key text not null,
  jid text not null,
  name text,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  followups int not null default 0,
  paused_until timestamptz,
  primary key (agent_key, jid)
);

-- A tabela de memória (ionext_chat_memory) é criada pelo próprio nó Postgres Chat Memory.
