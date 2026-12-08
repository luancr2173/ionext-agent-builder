import { agentConfigSchema } from "@/lib/agent-config";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/supabase/server";
import { upsertClient } from "@/lib/clients";

export async function GET() {
  return handle(async () => {
    const { sb } = await requireUser();
    const { data, error } = await sb
      .from("agents")
      .select("id, name, category, status, active, created_at, updated_at, n8n_workflow_id, config, clients(name), knowledge_sources(id, kind, status)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return ok({ agents: data });
  });
}

/** Cria o rascunho do agente (status draft = "Aguardando configuração") */
export async function POST(req: Request) {
  return handle(async () => {
    const { sb, user } = await requireUser();
    const body = await req.json();
    const config = agentConfigSchema.parse(body.config);
    const clientId = await upsertClient(sb, user.id, config.identity.clientName, config.identity.segment);
    const { data, error } = await sb
      .from("agents")
      .insert({ owner_id: user.id, client_id: clientId, name: config.identity.agentName, category: body.category ?? "comercial", config })
      .select("id")
      .single();
    if (error) throw error;
    return ok({ id: data.id }, 201);
  });
}
