import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { conciliar } from "@/lib/cobranca/servidor";
import { env } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/server";

export const maxDuration = 60;
const sha = (v: string) => createHash("sha256").update(v).digest();

/** Aviso do Asaas. Serve só para saber de qual cliente se trata: a situação é lida de volta na API. */
export async function POST(req: Request) {
  const certo = env.asaasWebhookToken();
  const veio = req.headers.get("asaas-access-token");
  if (!certo || !veio || !timingSafeEqual(sha(veio), sha(certo))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Record<string, { customer?: unknown } | undefined> | null;
  const cliente = b?.payment?.customer ?? b?.subscription?.customer ?? b?.checkout?.customer;
  if (typeof cliente !== "string") return NextResponse.json({ ok: true });
  try {
    const { data, error } = await supabaseAdmin().from("companies").select("id").eq("gateway_cliente", cliente).maybeSingle();
    if (error) throw error;
    if (data) await conciliar(data.id); // cliente que não é do app: nada a fazer
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("asaas webhook", e);
    return NextResponse.json({ error: "tente de novo" }, { status: 500 }); // o Asaas reenvia
  }
}
