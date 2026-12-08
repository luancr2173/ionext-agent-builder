import { after } from "next/server";
import { handle, ok } from "@/lib/api";
import { HttpError, requireUser, supabaseAdmin } from "@/lib/supabase/server";
import { processSource } from "@/lib/knowledge/process";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

async function own(id: string) {
  const { sb } = await requireUser();
  const { data } = await sb.from("knowledge_sources").select("id, agent_id, storage_path, status").eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "Fonte não encontrada");
  return data;
}

/** Inicia (ou refaz) o processamento depois do upload */
export async function POST(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const src = await own(id);
    if (src.status === "processing") throw new HttpError(409, "Esta fonte já está sendo processada.");
    await supabaseAdmin().from("knowledge_sources").update({ status: "uploaded", error: null }).eq("id", id);
    after(() => processSource(id).catch((e) => console.error("processSource", id, e)));
    return ok({ ok: true }, 202);
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const src = await own(id);
    const admin = supabaseAdmin();
    if (src.storage_path) await admin.storage.from("knowledge").remove([src.storage_path]);
    await admin.from("knowledge_sources").delete().eq("id", id);
    return ok({ ok: true });
  });
}
