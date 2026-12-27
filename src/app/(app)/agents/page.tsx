"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Plus, Search, BookOpen, Workflow } from "lucide-react";
import { api, Button, cx, Input, PageHeader, StatusPill } from "@/components/ui";
import { AppClients } from "@/components/app-clients";
import { Contratos } from "@/components/contratos";
import { CAPABILITIES, type AgentConfig } from "@/lib/agent-config";

type Row = {
  id: string;
  name: string;
  category: string;
  status: string;
  active: boolean;
  created_at: string;
  n8n_workflow_id: string | null;
  config: AgentConfig;
  clients: { name: string } | null;
  knowledge_sources: { id: string; kind: string; status: string }[];
};

export default function AgentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(() => {
    api<{ agents: Row[] }>("/api/agents").then((r) => setRows(r.agents)).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const filtered = useMemo(
    () => (rows ?? []).filter((r) => `${r.name} ${r.clients?.name ?? ""}`.toLowerCase().includes(q.toLowerCase())),
    [rows, q],
  );
  const counts = useMemo(() => ({
    total: rows?.length ?? 0,
    deployed: rows?.filter((r) => r.status === "deployed").length ?? 0,
    clients: new Set(rows?.map((r) => r.clients?.name)).size,
  }), [rows]);

  return (
    <>
      <PageHeader
        title="Agentes"
        description="Todos os agentes construídos pela IONEXT, com o workflow correspondente no n8n."
        actions={
          <Link href="/agents/new">
            <Button variant="primary" icon={<Plus className="size-4" />}>Criar novo agente</Button>
          </Link>
        }
      />

      <div className="mb-6 grid grid-cols-3 gap-3">
        {[["Agentes", counts.total], ["Em produção", counts.deployed], ["Clientes", counts.clients]].map(([k, v]) => (
          <div key={k as string} className="card px-4 py-3">
            <p className="text-xs text-faint">{k}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{rows ? v : "–"}</p>
          </div>
        ))}
      </div>

      <Contratos />
      <AppClients onChange={load} />

      {rows && rows.length > 0 && (
        <div className="relative mb-4 max-w-xs">
          <Search className="absolute top-2.5 left-3 size-4 text-faint" />
          <Input className="pl-9" placeholder="Buscar agente ou cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}

      {error && <p className="card p-4 text-sm text-err">{error}</p>}
      {!rows && !error && (
        <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-36 rounded-[14px]" />)}</div>
      )}

      {rows && rows.length === 0 && (
        <div className="card flex flex-col items-center px-6 py-16 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-accent-soft"><Bot className="size-6 text-accent" /></div>
          <h2 className="mt-4 text-base font-semibold">Nenhum agente ainda</h2>
          <p className="mt-1 max-w-sm text-sm text-muted">Crie o primeiro: informe o cliente, envie o catálogo, escolha as capacidades e o Claude implanta no n8n.</p>
          <Link href="/agents/new" className="mt-5"><Button variant="primary" icon={<Plus className="size-4" />}>Criar novo agente</Button></Link>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {filtered.map((r, i) => {
          const caps = CAPABILITIES.filter((c) => r.config.capabilities?.includes(c.id) && c.available);
          return (
            <Link key={r.id} href={`/agents/${r.id}`} className="card animate-in group p-5 transition-colors hover:border-line-strong" style={{ animationDelay: `${i * 30}ms` }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium group-hover:text-accent">{r.name}</p>
                  <p className="truncate text-sm text-muted">{r.clients?.name ?? "—"} · {r.category}</p>
                </div>
                <StatusPill status={r.status} />
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {caps.slice(0, 4).map((c) => (
                  <span key={c.id} className="rounded-md border hairline bg-elev px-1.5 py-0.5 text-[11px] text-muted">{c.label}</span>
                ))}
                {caps.length > 4 && <span className="px-1 text-[11px] text-faint">+{caps.length - 4}</span>}
              </div>
              <div className="mt-4 flex items-center gap-4 border-t hairline pt-3 text-xs text-faint">
                <span className="flex items-center gap-1.5"><BookOpen className="size-3.5" />{r.knowledge_sources.length} fonte(s)</span>
                <span className={cx("flex items-center gap-1.5", r.n8n_workflow_id && "text-muted")}><Workflow className="size-3.5" />{r.n8n_workflow_id ? `n8n #${r.n8n_workflow_id}` : "não implantado"}</span>
                <span className="ml-auto">{new Date(r.created_at).toLocaleDateString("pt-BR")}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}
