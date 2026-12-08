"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Copy, Download, Pencil, Trash2, Files, Hammer, ChevronDown } from "lucide-react";
import { api, Button, Card, cx, Input, Label, Modal, StatusPill, Switch, useToast } from "@/components/ui";
import { BuildMonitor } from "@/components/build-monitor";
import { Uploader, type Source } from "@/components/sources";
import { CAPABILITIES, CREDENTIALS, requiredCredentials, type AgentConfig } from "@/lib/agent-config";

type Agent = {
  id: string;
  name: string;
  category: string;
  status: string;
  active: boolean;
  config: AgentConfig;
  agent_key: string;
  n8n_workflow_id: string | null;
  n8n_editor_url: string | null;
  webhook_url: string | null;
  last_build_id: string | null;
  created_at: string;
  updated_at: string;
  clients: { name: string; segment: string | null } | null;
};
type BuildRow = { id: string; status: string; mode: string; version: number; error: string | null; created_at: string; finished_at: string | null };
type Detail = { agent: Agent; sources: Source[]; builds: BuildRow[]; pending: { structure: boolean; prompt: boolean } | null };

export default function AgentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [liveBuild, setLiveBuild] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<Detail>(`/api/agents/${id}`);
      setD(r);
      const running = r.builds.find((b) => !["deployed", "error"].includes(b.status));
      if (running) setLiveBuild(running.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const sourcesBusy = d?.sources.some((s) => ["pending", "uploaded", "processing"].includes(s.status));
  useEffect(() => {
    if (!sourcesBusy) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [sourcesBusy, load]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      toast({ kind: "error", title: label, body: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const rebuild = () =>
    run("Reconstruir workflow", async () => {
      const r = await api<{ buildId: string }>(`/api/agents/${id}/build`, { method: "POST", json: { mode: "full" } });
      setLiveBuild(r.buildId);
      load();
    });
  const applyChanges = () =>
    run("Aplicar alterações", async () => {
      const r = await api<{ buildId: string }>(`/api/agents/${id}/build`, { method: "POST", json: { mode: "auto" } });
      setLiveBuild(r.buildId);
      load();
    });
  const toggle = (active: boolean) =>
    run(active ? "Ativar" : "Desativar", async () => {
      await api(`/api/agents/${id}/activate`, { method: "POST", json: { active } });
      toast({ kind: "success", title: active ? "Agente ativado no n8n" : "Agente desativado no n8n" });
      load();
    });
  const duplicate = () =>
    run("Duplicar", async () => {
      const r = await api<{ id: string }>(`/api/agents/${id}/duplicate`, { method: "POST" });
      toast({ kind: "success", title: "Cópia criada como rascunho" });
      router.push(`/agents/${r.id}/edit`);
    });
  const remove = () =>
    run("Excluir", async () => {
      const r = await api<{ notes: string[] }>(`/api/agents/${id}`, { method: "DELETE", json: { confirm } });
      toast({ kind: r.notes.length ? "info" : "success", title: "Agente excluído", body: r.notes.join(" ") || "Workflow e credencial removidos do n8n." });
      router.push("/agents");
    });

  async function loadPrompt(buildId: string) {
    const r = await api<{ build: { plan: { systemPrompt?: string } | null } }>(`/api/builds/${buildId}?after=999999999`);
    setPrompt(r.build.plan?.systemPrompt ?? "Esta construção não gerou prompt.");
  }

  if (err) return <p className="card p-4 text-sm text-err">{err}</p>;
  if (!d) return <div className="space-y-4"><div className="shimmer h-16 rounded-xl" /><div className="shimmer h-64 rounded-xl" /></div>;
  const { agent, sources, builds, pending } = d;
  const caps = CAPABILITIES.filter((c) => c.available && agent.config.capabilities.includes(c.id));
  const lastDeployed = builds.find((b) => b.status === "deployed");

  return (
    <>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/agents" className="text-xs text-faint hover:text-muted">← Agentes</Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold tracking-tight text-gradient">{agent.name}</h1>
            <StatusPill status={agent.status} />
          </div>
          <p className="mt-1 text-sm text-muted">{agent.clients?.name}{agent.clients?.segment ? ` · ${agent.clients.segment}` : ""} · criado em {new Date(agent.created_at).toLocaleDateString("pt-BR")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {agent.n8n_workflow_id && (
            <label className="mr-2 flex items-center gap-2 text-sm text-muted">
              {agent.active ? "Ativo" : "Inativo"}
              <Switch checked={agent.active} disabled={!!busy} onChange={toggle} label="Ativar agente" />
            </label>
          )}
          {agent.n8n_editor_url && (
            <a href={agent.n8n_editor_url} target="_blank" rel="noreferrer">
              <Button icon={<ArrowUpRight className="size-4" />}>Abrir no n8n</Button>
            </a>
          )}
          <Link href={`/agents/${id}/edit`}><Button icon={<Pencil className="size-4" />}>Editar</Button></Link>
          <Button icon={<Hammer className="size-4" />} loading={busy === "Reconstruir workflow"} onClick={rebuild} disabled={!!liveBuild && !builds.find((b) => b.id === liveBuild && ["deployed", "error"].includes(b.status))}>
            Reconstruir workflow
          </Button>
          <Button variant="ghost" icon={<Copy className="size-4" />} loading={busy === "Duplicar"} onClick={duplicate}>Duplicar</Button>
          <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setDel(true)} className="hover:text-err">Excluir</Button>
        </div>
      </div>

      {pending && (pending.structure || pending.prompt) && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 border-accent/40 p-4">
          <p className="text-sm">
            Há alterações salvas que ainda não estão no n8n.{" "}
            <span className="text-muted">{pending.structure ? "Elas mudam a estrutura: o workflow será reconstruído no mesmo id." : "Só o comportamento mudou: apenas o prompt será atualizado."}</span>
          </p>
          <Button variant="primary" size="sm" loading={busy === "Aplicar alterações"} onClick={applyChanges}>Aplicar alterações</Button>
        </Card>
      )}

      {liveBuild && (
        <Card className="mb-6 p-5">
          <p className="mb-4 text-sm font-semibold">Construção em andamento</p>
          <BuildMonitor buildId={liveBuild} onDone={() => { setLiveBuild(null); load(); }} />
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 text-sm font-semibold">Conhecimento</h2>
            <p className="mb-3 text-xs text-muted">Catálogo e documentos são consultados ao vivo pelo agente: atualizar aqui não exige reconstruir o workflow.</p>
            <div className="space-y-4">
              <Uploader agentId={id} kind="catalog_pdf" title="Catálogo comercial em PDF" description="Envie uma nova versão e ative “Substituir atuais” para trocar o catálogo." accept=".pdf" sources={sources} reload={load} />
              <Uploader agentId={id} kind="document" title="Documentos" description="Manuais, políticas e planilhas." accept=".pdf,.docx,.txt,.md,.csv,.xlsx" sources={sources} reload={load} />
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold">Histórico de implantações</h2>
            <Card className="divide-y divide-[var(--border)]">
              {builds.length === 0 && <p className="p-4 text-sm text-muted">Nenhuma construção ainda. <Link href={`/agents/${id}/edit`} className="text-accent">Concluir configuração</Link></p>}
              {builds.map((b) => (
                <details key={b.id} className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm">
                    <span className="w-10 font-mono text-xs text-faint">v{b.version}</span>
                    <StatusPill status={b.status} />
                    <span className="text-muted">{b.mode === "prompt_only" ? "Atualização do prompt" : "Workflow completo"}</span>
                    <span className="ml-auto text-xs text-faint">{new Date(b.created_at).toLocaleString("pt-BR")}</span>
                    <ChevronDown className="size-4 text-faint transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-3 px-4 pb-4">
                    {b.error && <p className="rounded-lg bg-err/10 p-3 text-xs text-err">{b.error}</p>}
                    <BuildMonitorLazy buildId={b.id} />
                    <div className="flex gap-2">
                      {b.status === "deployed" && (
                        <a href={`/api/builds/${b.id}/workflow`}><Button size="sm" icon={<Download className="size-3.5" />}>Baixar workflow JSON</Button></a>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => loadPrompt(b.id)}>Ver prompt gerado</Button>
                    </div>
                  </div>
                </details>
              ))}
            </Card>
          </section>
        </div>

        <aside className="space-y-4">
          <Card className="p-5">
            <p className="mb-3 text-xs font-medium tracking-wide text-faint uppercase">Implantação</p>
            <dl className="space-y-3 text-sm">
              <Field k="Workflow n8n" v={agent.n8n_workflow_id ? `#${agent.n8n_workflow_id}` : "não implantado"} />
              <Field k="Versão atual" v={lastDeployed ? `v${lastDeployed.version}` : "—"} />
              <Field k="Webhook" v={agent.webhook_url ?? "—"} mono copy={agent.webhook_url ?? undefined} />
              <Field k="Instância Evolution" v={agent.config.channel.evolutionInstance || "—"} />
              <Field k="Chave do agente" v={agent.agent_key} mono />
            </dl>
          </Card>
          <Card className="p-5">
            <p className="mb-3 text-xs font-medium tracking-wide text-faint uppercase">Capacidades</p>
            <ul className="space-y-1.5">{caps.map((c) => <li key={c.id} className="text-sm">{c.label}</li>)}</ul>
            {!caps.length && <p className="text-sm text-muted">Apenas conversa.</p>}
          </Card>
          <Card className="p-5">
            <p className="mb-3 text-xs font-medium tracking-wide text-faint uppercase">Integrações usadas</p>
            <ul className="space-y-1.5">{requiredCredentials(agent.config).map((k) => <li key={k} className="text-sm">{CREDENTIALS[k].label}</li>)}</ul>
            {agent.config.knowledge.websiteUrl && <p className="mt-2 truncate text-sm text-muted">Site: {agent.config.knowledge.websiteUrl}</p>}
          </Card>
        </aside>
      </div>

      <Modal open={del} onClose={() => setDel(false)} title="Excluir agente">
        <p className="text-sm text-muted">Isso remove o agente, o workflow e a credencial de conhecimento no n8n e os arquivos enviados. Não dá para desfazer.</p>
        <div className="mt-4">
          <Label>Digite <span className="font-mono text-fg">{agent.name}</span> para confirmar</Label>
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDel(false)}>Cancelar</Button>
          <Button variant="danger" disabled={confirm !== agent.name} loading={busy === "Excluir"} onClick={remove} icon={<Trash2 className="size-4" />}>Excluir definitivamente</Button>
        </div>
      </Modal>

      <Modal open={prompt !== null} onClose={() => setPrompt(null)} title="Prompt de sistema gerado pelo Claude">
        <pre className="max-h-[60vh] overflow-auto rounded-lg bg-elev p-3 text-xs leading-relaxed whitespace-pre-wrap text-muted">{prompt}</pre>
      </Modal>
    </>
  );
}

function BuildMonitorLazy({ buildId }: { buildId: string }) {
  const [show, setShow] = useState(false);
  return show ? <BuildMonitor buildId={buildId} silent /> : <Button size="sm" variant="ghost" icon={<Files className="size-3.5" />} onClick={() => setShow(true)}>Ver logs</Button>;
}

function Field({ k, v, mono, copy }: { k: string; v: string; mono?: boolean; copy?: string }) {
  const toast = useToast();
  return (
    <div>
      <dt className="text-xs text-faint">{k}</dt>
      <dd className={cx("mt-0.5 flex items-center gap-2 break-all", mono && "font-mono text-xs")}>
        <span className="min-w-0 flex-1">{v}</span>
        {copy && (
          <button aria-label="Copiar" className="text-faint hover:text-fg" onClick={() => { navigator.clipboard.writeText(copy); toast({ kind: "info", title: "Copiado" }); }}>
            <Copy className="size-3.5" />
          </button>
        )}
      </dd>
    </div>
  );
}

