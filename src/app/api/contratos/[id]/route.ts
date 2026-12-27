import { z } from "zod";
import { handle, ok } from "@/lib/api";
import { ativar, encerrar } from "@/lib/cobranca/equipe";
import { requireUser } from "@/lib/supabase/server";

export const maxDuration = 60;
const body = z.object({ acao: z.enum(["ativar", "encerrar"]) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const sessao = await requireUser();
    const { acao } = body.parse(await req.json());
    return ok(await (acao === "ativar" ? ativar(sessao, id) : encerrar(sessao, id)));
  });
}
