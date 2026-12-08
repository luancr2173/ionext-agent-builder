import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { Wizard } from "@/components/wizard";
import { supabaseServer } from "@/lib/supabase/server";
import { agentConfigSchema } from "@/lib/agent-config";

export default async function EditAgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const { data: agent } = await sb.from("agents").select("id, name, config, n8n_workflow_id").eq("id", id).maybeSingle();
  if (!agent) notFound();
  return (
    <>
      <PageHeader
        title={`Editar ${agent.name}`}
        description="Mudanças só de comportamento (tom, instruções, modelo) atualizam o prompt sem reconstruir o workflow. Mudanças de capacidades ou canal reconstroem no mesmo workflow do n8n."
      />
      <Wizard initial={agentConfigSchema.parse(agent.config)} agentId={agent.id} deployed={!!agent.n8n_workflow_id} />
    </>
  );
}
