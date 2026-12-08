import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/supabase/server";
import { integrationStatus, env } from "@/lib/env";
import { n8n } from "@/lib/n8n/client";
import { engineerModel } from "@/lib/claude";

/** Status das integrações (sem valores) + teste real de conexão com o n8n */
export async function GET(req: Request) {
  return handle(async () => {
    await requireUser();
    const status = integrationStatus();
    let n8nCheck: { ok: boolean; message: string } | null = null;
    if (new URL(req.url).searchParams.get("test") === "1") {
      if (!status.n8n) n8nCheck = { ok: false, message: "N8N_API_URL/N8N_API_KEY ausentes" };
      else {
        try {
          await n8n.ping();
          n8nCheck = { ok: true, message: `Conectado a ${new URL(env.n8nUrl()!).host}` };
        } catch (e) {
          n8nCheck = { ok: false, message: (e as Error).message };
        }
      }
    }
    return ok({ status, n8nCheck, appUrl: env.appUrl(), model: engineerModel() });
  });
}
