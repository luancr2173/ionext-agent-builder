import "server-only";
import { env } from "../env";
import { HttpError } from "../supabase/server";
import { asaas } from "./asaas";

/** Tudo que muda a situação de um cliente. O conteúdo não importa: `conciliar` lê de novo na API. */
const EVENTOS = [
  ...["CREATED", "UPDATED", "CONFIRMED", "RECEIVED", "OVERDUE", "DELETED", "RESTORED", "REFUNDED", "RECEIVED_IN_CASH_UNDONE", "CHARGEBACK_REQUESTED", "CREDIT_CARD_CAPTURE_REFUSED"].map((e) => `PAYMENT_${e}`),
  ...["CREATED", "UPDATED", "INACTIVATED", "DELETED"].map((e) => `SUBSCRIPTION_${e}`),
  "CHECKOUT_PAID",
];
const endereco = () => `${env.appUrl()}/api/webhooks/asaas`;

export type EstadoDoAviso = { chave: boolean; contaReal: boolean; aviso: "ligado" | "parado" | "desligado"; aberta: boolean };
export async function estadoDoAviso(): Promise<EstadoDoAviso> {
  const base = { chave: !!env.asaasKey(), contaReal: env.asaasUrl() === "https://api.asaas.com/v3", aberta: env.contratacaoAberta() };
  if (!base.chave) return { ...base, aviso: "desligado" };
  const a = (await asaas.avisos()).find((x) => x.url === endereco());
  return { ...base, aviso: !a ? "desligado" : a.enabled && !a.interrupted ? "ligado" : "parado" };
}

export async function ligarAviso(email: string): Promise<EstadoDoAviso> {
  const authToken = env.asaasWebhookToken();
  if (!authToken) throw new HttpError(409, "Falta a ASAAS_API_KEY na Vercel.");
  // a versão de teste usa a chave de teste, mas o endereço público é o de produção: a senha não bateria
  if (process.env.VERCEL_ENV === "preview") throw new HttpError(409, "Ligue o aviso pelo site publicado, e não pela versão de teste.");
  const atual = (await asaas.avisos()).find((x) => x.url === endereco());
  await asaas.salvarAviso(atual?.id ?? null, { name: "IONEXT: contratos do app", url: endereco(), email, authToken, events: EVENTOS });
  return estadoDoAviso();
}
