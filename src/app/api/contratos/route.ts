import { handle, ok } from "@/lib/api";
import { listarContratos } from "@/lib/cobranca/equipe";
import { requireUser } from "@/lib/supabase/server";

export const maxDuration = 120;
export async function GET() {
  return handle(async () => ok({ contratos: await listarContratos(await requireUser()) }));
}
