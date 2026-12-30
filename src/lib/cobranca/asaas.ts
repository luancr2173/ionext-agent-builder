import "server-only";
import { env, required } from "../env";
import type { AssinaturaAsaas, CobrancaAsaas } from "./estado";

export class AsaasError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function chamar<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(`${env.asaasUrl()}${caminho}`, {
    method: metodo, cache: "no-store", signal: AbortSignal.timeout(20_000),
    headers: { access_token: required("ASAAS_API_KEY"), "User-Agent": "ionext-app", ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = (await r.json().catch(() => null)) as (T & { errors?: { description?: string }[] }) | null;
  if (!r.ok || !j) throw new AsaasError(r.status, `Asaas ${r.status}: ${j?.errors?.map((e) => e.description).join("; ") || "sem resposta"}`);
  return j;
}
type Pagina<T> = { data: T[]; hasMore?: boolean };
/** Todas as páginas. Uma lista cortada faria uma assinatura existente parecer que não existe. */
async function listar<T>(caminho: string): Promise<T[]> {
  const tudo: T[] = [];
  for (let offset = 0; ; offset += 100) {
    const p = await chamar<Pagina<T>>("GET", `${caminho}${caminho.includes("?") ? "&" : "?"}limit=100&offset=${offset}`);
    tudo.push(...p.data);
    if (!p.hasMore || !p.data.length) return tudo;
  }
}

export type NovaAssinatura = { customer: string; billingType: "PIX" | "BOLETO"; value: number; nextDueDate: string; description: string; externalReference: string };
export type AvisoAsaas = { id: string; url: string; enabled: boolean; interrupted: boolean };
type ClienteAsaas = { id: string; email?: string | null; phone?: string | null; mobilePhone?: string | null; postalCode?: string | null; address?: string | null; addressNumber?: string | null; province?: string | null };
export const asaas = {
  avisos: () => listar<AvisoAsaas>("/webhooks"),
  /** Cria o aviso, ou conserta o que já existe. */
  salvarAviso: (id: string | null, a: { name: string; url: string; email: string; authToken: string; events: string[] }) =>
    chamar<AvisoAsaas>(id ? "PUT" : "POST", id ? `/webhooks/${encodeURIComponent(id)}` : "/webhooks", { ...a, enabled: true, interrupted: false, apiVersion: 3, sendType: "NON_SEQUENTIALLY" }),
  cliente: (id: string) => chamar<ClienteAsaas>("GET", `/customers/${encodeURIComponent(id)}`),
  atualizarCliente: (id: string, c: Partial<Omit<ClienteAsaas, "id">> & { notificationDisabled?: boolean }) => chamar<ClienteAsaas>("PUT", `/customers/${encodeURIComponent(id)}`, c),
  clientesPorReferencia: (ref: string) => listar<{ id: string; deleted?: boolean }>(`/customers?externalReference=${encodeURIComponent(ref)}`),
  criarCliente: (c: { name: string; cpfCnpj: string; email?: string; mobilePhone?: string; externalReference: string }) => chamar<{ id: string }>("POST", "/customers", c),
  assinaturas: (cliente: string) => listar<AssinaturaAsaas>(`/subscriptions?customer=${encodeURIComponent(cliente)}`),
  assinatura: (id: string) => chamar<AssinaturaAsaas>("GET", `/subscriptions/${encodeURIComponent(id)}`),
  criarAssinatura: (a: NovaAssinatura) => chamar<AssinaturaAsaas>("POST", "/subscriptions", { ...a, cycle: "MONTHLY" }),
  /** Também apaga as cobranças pendentes e vencidas. Já apagada conta como sucesso. */
  apagarAssinatura: async (id: string) => {
    try { await chamar("DELETE", `/subscriptions/${encodeURIComponent(id)}`); } catch (e) { if (!(e instanceof AsaasError && e.status === 404)) throw e; }
  },
  cobrancas: (assinatura: string) => listar<CobrancaAsaas>(`/subscriptions/${encodeURIComponent(assinatura)}/payments`),
  cobrancasPorReferencia: (ref: string) => listar<CobrancaAsaas>(`/payments?externalReference=${encodeURIComponent(ref)}`),
  /** Cobrança avulsa: o cliente escolhe Pix, boleto ou cartão na fatura. */
  criarCobranca: (c: { customer: string; value: number; dueDate: string; description: string; externalReference: string }) => chamar<CobrancaAsaas>("POST", "/payments", { ...c, billingType: "UNDEFINED" }),
  pix: (cobranca: string) => chamar<{ encodedImage: string; payload: string }>("GET", `/payments/${encodeURIComponent(cobranca)}/pixQrCode`),
  /** Tela do Asaas onde o cliente digita o cartão: os dados do cartão nunca passam por aqui. */
  criarCheckoutCartao: (c: { customer: string; value: number; nextDueDate: string; nome: string; descricao: string; externalReference: string; voltar: string; imagem: string }) =>
    chamar<{ id: string; link?: string }>("POST", "/checkouts", {
      billingTypes: ["CREDIT_CARD"], chargeTypes: ["RECURRENT"], minutesToExpire: 60, customer: c.customer, externalReference: c.externalReference,
      callback: { successUrl: `${c.voltar}?cartao=ok`, cancelUrl: c.voltar, expiredUrl: c.voltar },
      items: [{ name: c.nome.slice(0, 30), description: c.descricao.slice(0, 150), quantity: 1, value: c.value, imageBase64: c.imagem }],
      subscription: { cycle: "MONTHLY", nextDueDate: c.nextDueDate },
    }),
};
