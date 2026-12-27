import { after } from "next/server";
import { handle, ok } from "@/lib/api";
import { sincronizar } from "@/lib/cliente/importar";
import { processarFontes } from "@/lib/knowledge/process";
import { requireUser } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Traz para o Builder o que os clientes preencheram no app. Chamado ao abrir a lista de agentes. */
export async function POST() {
  return handle(async () => {
    const { fontes, ...r } = await sincronizar(await requireUser());
    after(() => processarFontes(fontes));
    return ok(r);
  });
}
