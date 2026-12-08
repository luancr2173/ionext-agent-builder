import { handle, ok } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

/** Duplica a configuração como novo rascunho (fontes de conhecimento não são copiadas) */
export async function POST(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb, user } = await requireUser();
    const { data: agent } = await sb.from("agents").select("name, category, client_id, config").eq("id", id).maybeSingle();
    if (!agent) throw new HttpError(404, "Agente não encontrado");
    const config = structuredClone(agent.config);
    config.identity.agentName = `${config.identity.agentName} (cópia)`.slice(0, 60);
    config.channel.evolutionInstance = "";
    const { data, error } = await sb
      .from("agents")
      .insert({ owner_id: user.id, client_id: agent.client_id, name: config.identity.agentName, category: agent.category, config })
      .select("id")
      .single();
    if (error) throw error;
    return ok({ id: data.id }, 201);
  });
}
