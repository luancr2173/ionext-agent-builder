import { z } from "zod";
import { handle, ok } from "@/lib/api";
import { HttpError, requireUser, supabaseAdmin } from "@/lib/supabase/server";
import { ALLOWED_EXT, MAX_FILE_MB } from "@/lib/knowledge/process";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({
  kind: z.enum(["catalog_pdf", "document"]),
  filename: z.string().min(1).max(200),
  size: z.number().int().positive(),
  replace: z.boolean().default(false),
});

/**
 * Registra a fonte e devolve uma URL assinada para o navegador enviar o arquivo
 * direto ao Supabase Storage (sem passar pelo limite de 4,5 MB das funções).
 */
export async function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const { sb, user } = await requireUser();
    const input = body.parse(await req.json());
    const ext = input.filename.split(".").pop()?.toLowerCase() ?? "";
    if (!(ALLOWED_EXT as readonly string[]).includes(ext)) throw new HttpError(400, `Formato não aceito: .${ext}. Use ${ALLOWED_EXT.join(", ")}.`);
    if (input.kind === "catalog_pdf" && ext !== "pdf") throw new HttpError(400, "O catálogo comercial precisa ser PDF.");
    if (input.size > MAX_FILE_MB * 1024 * 1024) throw new HttpError(400, `Arquivo acima de ${MAX_FILE_MB} MB.`);

    const { data: agent } = await sb.from("agents").select("id").eq("id", id).maybeSingle();
    if (!agent) throw new HttpError(404, "Agente não encontrado");

    const admin = supabaseAdmin();
    if (input.replace) {
      const { data: old } = await admin.from("knowledge_sources").select("id, storage_path").eq("agent_id", id).eq("kind", input.kind);
      if (old?.length) {
        await admin.storage.from("knowledge").remove(old.map((o) => o.storage_path).filter(Boolean) as string[]);
        await admin.from("knowledge_sources").delete().in("id", old.map((o) => o.id));
      }
    }

    const { data: source, error } = await admin
      .from("knowledge_sources")
      .insert({ agent_id: id, owner_id: user.id, kind: input.kind, name: input.filename, status: "pending" })
      .select("id")
      .single();
    if (error) throw error;
    const path = `${user.id}/${id}/${source.id}.${ext}`;
    await admin.from("knowledge_sources").update({ storage_path: path }).eq("id", source.id);
    const { data: signed, error: sErr } = await admin.storage.from("knowledge").createSignedUploadUrl(path);
    if (sErr) throw sErr;
    return ok({ sourceId: source.id, path, token: signed.token }, 201);
  });
}
