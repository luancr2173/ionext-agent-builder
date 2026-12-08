import { after } from "next/server";
import { agentConfigSchema } from "@/lib/agent-config";
import { handle, ok } from "@/lib/api";
import { HttpError, requireUser, supabaseAdmin } from "@/lib/supabase/server";
import { hashes, runBuild, sha } from "@/lib/build/pipeline";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/**
 * Inicia uma construção assíncrona.
 * body.mode: "auto" (padrão) decide entre atualizar só o prompt ou reconstruir;
 *            "full" força a reconstrução do workflow (mesmo id no n8n, sem duplicar).
 */
export async function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb, user } = await requireUser();
    const body = await req.json().catch(() => ({}));
    const { data: agent } = await sb.from("agents").select("*").eq("id", id).maybeSingle();
    if (!agent) throw new HttpError(404, "Agente não encontrado");

    const admin = supabaseAdmin();
    await admin.from("builds").update({ status: "error", error: "Substituída por uma nova construção", finished_at: new Date().toISOString() })
      .eq("agent_id", id).eq("status", "awaiting_engineer");
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { data: running } = await admin.from("builds").select("id").eq("agent_id", id).not("status", "in", "(deployed,error)").gte("created_at", since).limit(1);
    if (running?.length) throw new HttpError(409, "Já existe uma construção em andamento para este agente.");

    let mode: "full" | "prompt_only" = "full";
    if (body.mode !== "full" && agent.n8n_workflow_id) {
      const { data: sources } = await admin.from("knowledge_sources").select("kind, status").eq("agent_id", id);
      const h = hashes(agentConfigSchema.parse(agent.config), (sources ?? []).filter((s) => s.status === "ready").map((s) => s.kind));
      if (h.structure === agent.structure_hash) {
        if (h.prompt === agent.prompt_hash && body.mode !== "prompt_only")
          throw new HttpError(409, "Nada mudou desde a última implantação. Use “Reconstruir workflow” para forçar.");
        mode = "prompt_only";
      }
    }

    // Nova tentativa com a mesma configuração: reaproveita o plano já escrito pelo Claude
    const { data: prevPlans } = await admin.from("builds").select("plan, plan_request").eq("agent_id", id).not("plan", "is", null).order("created_at", { ascending: false }).limit(1);
    const prev = prevPlans?.[0];
    const reusePlan = prev && (prev.plan_request as { configHash?: string } | null)?.configHash === sha(agentConfigSchema.parse(agent.config)) ? prev : null;

    const { data: build, error } = await admin
      .from("builds")
      .insert({ agent_id: id, owner_id: user.id, mode, status: "queued", plan: reusePlan?.plan ?? null, plan_request: reusePlan?.plan_request ?? null })
      .select("id")
      .single();
    if (error) throw error;
    await admin.from("agents").update({ last_build_id: build.id, status: agent.status === "draft" || agent.status === "error" ? "building" : agent.status }).eq("id", id);

    after(() => runBuild(build.id));
    return ok({ buildId: build.id, mode }, 202);
  });
}
