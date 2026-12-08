import { handle } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

/** Baixa o JSON do workflow desta versão (sem segredos — as credenciais são referências do n8n) */
export async function GET(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb } = await requireUser();
    const { data } = await sb.from("builds").select("workflow, version").eq("id", id).maybeSingle();
    if (!data?.workflow) throw new HttpError(404, "Esta construção não gerou workflow");
    return new Response(JSON.stringify(data.workflow, null, 2), {
      headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="workflow-v${data.version}.json"` },
    });
  });
}
