import { after } from "next/server";
import { z } from "zod";
import { handle, ok } from "@/lib/api";
import { decidir, trazerDeNovo } from "@/lib/cliente/importar";
import { processarFontes } from "@/lib/knowledge/process";
import { requireUser } from "@/lib/supabase/server";

export const maxDuration = 300;

const body = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("decidir"), versao: z.string().max(60), campos: z.array(z.string().max(60)).max(60) }),
  z.object({ acao: z.literal("trazer") }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const sessao = await requireUser();
    const b = body.parse(await req.json());
    const r = b.acao === "trazer" ? await trazerDeNovo(sessao, id) : await decidir(sessao, id, b.versao, b.campos);
    after(() => processarFontes(r.fontes));
    return ok({ ok: true });
  });
}
