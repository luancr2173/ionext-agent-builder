import { handle, ok } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

/** Status + logs da construção (consultado a cada 2 s pela interface) */
export async function GET(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const after = Number(new URL(req.url).searchParams.get("after") ?? 0);
    const { sb } = await requireUser();
    const { data: build } = await sb.from("builds").select("id, agent_id, status, mode, version, error, plan, created_at, finished_at").eq("id", id).maybeSingle();
    if (!build) throw new HttpError(404, "Construção não encontrada");
    const { data: logs } = await sb.from("build_logs").select("id, level, step, message, created_at").eq("build_id", id).gt("id", after).order("id");
    return ok({ build, logs: logs ?? [] });
  });
}
