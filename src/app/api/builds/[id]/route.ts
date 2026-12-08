import { after as runAfter } from "next/server";
import { handle, ok } from "@/lib/api";
import { supabaseAdmin } from "@/lib/supabase/server";
import { runBuild } from "@/lib/build/pipeline";

export const maxDuration = 300;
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
    // Modo "Claude do chat": quando o plano chega, a própria consulta retoma a construção
    if (build.status === "awaiting_engineer" && build.plan) {
      const { data: claimed } = await supabaseAdmin().from("builds").update({ status: "preparing" }).eq("id", id).eq("status", "awaiting_engineer").select("id");
      if (claimed?.length) {
        build.status = "preparing";
        runAfter(() => runBuild(id));
      }
    }
    const { data: logs } = await sb.from("build_logs").select("id, level, step, message, created_at").eq("build_id", id).gt("id", after).order("id");
    return ok({ build, logs: logs ?? [] });
  });
}
