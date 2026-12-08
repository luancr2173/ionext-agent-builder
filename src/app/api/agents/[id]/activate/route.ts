import { handle, ok } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";
import { n8n } from "@/lib/n8n/client";

type Ctx = { params: Promise<{ id: string }> };

/** Liga ou desliga o workflow no n8n e só então atualiza o status */
export async function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { active } = (await req.json()) as { active: boolean };
    const { sb } = await requireUser();
    const { data: agent } = await sb.from("agents").select("id, n8n_workflow_id").eq("id", id).maybeSingle();
    if (!agent) throw new HttpError(404, "Agente não encontrado");
    if (!agent.n8n_workflow_id) throw new HttpError(400, "Este agente ainda não foi implantado.");
    const res = active ? await n8n.activate(agent.n8n_workflow_id) : await n8n.deactivate(agent.n8n_workflow_id);
    await sb.from("agents").update({ active: res.active, status: res.active ? "deployed" : "inactive", updated_at: new Date().toISOString() }).eq("id", id);
    return ok({ active: res.active });
  });
}
