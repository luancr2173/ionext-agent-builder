import { agentConfigSchema } from "@/lib/agent-config";
import { handle, ok } from "@/lib/api";
import { HttpError, requireUser, supabaseAdmin } from "@/lib/supabase/server";
import { n8n } from "@/lib/n8n/client";
import { hashes } from "@/lib/build/pipeline";
import { env } from "@/lib/env";
import { upsertClient } from "@/lib/clients";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb } = await requireUser();
    const { data: agent, error } = await sb.from("agents").select("*, clients(name, segment)").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!agent) throw new HttpError(404, "Agente não encontrado");
    const [{ data: sources }, { data: builds }] = await Promise.all([
      sb.from("knowledge_sources").select("id, kind, name, status, stats, error, url, created_at").eq("agent_id", id).order("created_at"),
      sb.from("builds").select("id, status, mode, version, error, created_at, finished_at").eq("agent_id", id).order("created_at", { ascending: false }).limit(20),
    ]);
    const ready = (sources ?? []).filter((s) => s.status === "ready").map((s) => s.kind);
    const h = hashes(agentConfigSchema.parse(agent.config), ready);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { search_token_hash: _t, ...safe } = agent;
    return ok({
      agent: { ...safe, n8n_editor_url: agent.n8n_workflow_id && env.n8nUrl() ? n8n.editorUrl(agent.n8n_workflow_id) : null },
      sources,
      builds,
      pending: agent.n8n_workflow_id ? { structure: h.structure !== agent.structure_hash, prompt: h.prompt !== agent.prompt_hash } : null,
    });
  });
}

/** Salva a configuração (não implanta nada) */
export async function PATCH(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb, user } = await requireUser();
    const body = await req.json();
    const config = agentConfigSchema.parse(body.config);
    const clientId = await upsertClient(sb, user.id, config.identity.clientName, config.identity.segment);
    const { error, count } = await sb
      .from("agents")
      .update({ config, name: config.identity.agentName, client_id: clientId, updated_at: new Date().toISOString() }, { count: "exact" })
      .eq("id", id);
    if (error) throw error;
    if (!count) throw new HttpError(404, "Agente não encontrado");
    return ok({ ok: true });
  });
}

/** Exclui o agente, o workflow e a credencial no n8n. Exige confirmação com o nome. */
export async function DELETE(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb } = await requireUser();
    const { confirm } = await req.json().catch(() => ({ confirm: "" }));
    const { data: agent } = await sb.from("agents").select("id, name, n8n_workflow_id, n8n_credential_id").eq("id", id).maybeSingle();
    if (!agent) throw new HttpError(404, "Agente não encontrado");
    if (confirm !== agent.name) throw new HttpError(400, "Digite o nome do agente para confirmar a exclusão");

    const notes: string[] = [];
    if (agent.n8n_workflow_id) {
      try {
        await n8n.deleteWorkflow(agent.n8n_workflow_id);
      } catch (e) {
        notes.push(`Workflow no n8n: ${(e as Error).message}`);
      }
    }
    if (agent.n8n_credential_id) {
      try {
        await n8n.deleteCredential(agent.n8n_credential_id);
      } catch (e) {
        notes.push(`Credencial no n8n: ${(e as Error).message}`);
      }
    }
    const admin = supabaseAdmin();
    const { data: files } = await admin.from("knowledge_sources").select("storage_path").eq("agent_id", id).not("storage_path", "is", null);
    if (files?.length) await admin.storage.from("knowledge").remove(files.map((f) => f.storage_path as string));
    const { error } = await sb.from("agents").delete().eq("id", id);
    if (error) throw error;
    return ok({ ok: true, notes });
  });
}
