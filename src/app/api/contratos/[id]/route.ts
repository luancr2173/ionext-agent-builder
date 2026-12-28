import { z } from "zod";
import { handle, ok } from "@/lib/api";
import { ativar, encerrar } from "@/lib/cobranca/equipe";
import { requireUser } from "@/lib/supabase/server";

export const maxDuration = 60;
const body = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("ativar") }),
  z.object({ acao: z.literal("encerrar"), cobrarMulta: z.boolean(), multa: z.number().int().min(0) }),
]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const sessao = await requireUser();
    const b = body.parse(await req.json());
    return ok(await (b.acao === "ativar" ? ativar(sessao, id) : encerrar(sessao, id, b.cobrarMulta, b.multa)));
  });
}
