import { handle, ok } from "@/lib/api";
import { estadoDoAviso, ligarAviso } from "@/lib/cobranca/aviso";
import { HttpError, requireUser } from "@/lib/supabase/server";

export const maxDuration = 60;
export async function GET() {
  return handle(async () => {
    const { user } = await requireUser();
    return ok({ ...(await estadoDoAviso()), email: user.email ?? "" });
  });
}
/** Cadastra no Asaas o aviso de pagamento. Tocar de novo conserta um aviso parado. */
export async function POST() {
  return handle(async () => {
    const { user } = await requireUser();
    if (!user.email) throw new HttpError(409, "O seu login não tem e-mail.");
    return ok({ ...(await ligarAviso(user.email)), email: user.email });
  });
}
