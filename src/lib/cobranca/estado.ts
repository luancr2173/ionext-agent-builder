/** Regras da mensalidade, sem rede nem banco. Datas em AAAA-MM-DD, no horário de Brasília. */
export type Forma = "cartao" | "pix_automatico" | "boleto";
export const FORMAS_COBRANCA: { id: Forma; nome: string; apoio: string }[] = [
  { id: "cartao", nome: "Cartão de crédito", apoio: "Cobrança automática todo mês" },
  { id: "pix_automatico", nome: "Pix", apoio: "Um código por mês. Se o seu banco oferecer, dá para deixar automático" },
  { id: "boleto", nome: "Boleto", apoio: "Um boleto por mês" },
];

export type StatusAssinatura = "aguardando_ativacao" | "gratis" | "ativa" | "inadimplente" | "cancelamento_pedido" | "cancelada";
export type Assinatura = {
  id: string; company_id: string; plan_slug: string; features: string[]; mensalidade: number; fidelidade_meses: number; forma_pagamento: Forma;
  status: StatusAssinatura; gratis_ate: string | null; primeira_cobranca: string | null; fidelidade_ate: string | null;
  gateway_id: string | null; gateway_checkouts: string[]; gateway_encerrado: boolean; criado_em: string;
};
export type AssinaturaAsaas = { id: string; status: string; deleted?: boolean; externalReference?: string | null; checkoutSession?: string | null; dateCreated?: string };
export type CobrancaAsaas = { id: string; status: string; value: number; dueDate: string; invoiceUrl?: string | null; bankSlipUrl?: string | null; deleted?: boolean };

export const hojeBrasilia = (agora = new Date()) => agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
export const dataBr = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

const PAGAS = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "DUNNING_RECEIVED"];
export const paga = (c: CobrancaAsaas) => PAGAS.includes(c.status);
/** Quem decide o atraso é o Asaas: boleto que vence no sábado ainda pode ser pago na segunda. */
const vencida = (c: CobrancaAsaas) => !c.deleted && ["OVERDUE", "DUNNING_REQUESTED"].includes(c.status);

/** A que o cliente precisa pagar agora: a vencida mais antiga ou, sem atraso, a próxima. */
export function cobrancaAtual(cs: CobrancaAsaas[]): CobrancaAsaas | null {
  const porData = cs.filter((c) => !c.deleted).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return porData.find(vencida) ?? porData.find((c) => c.status === "PENDING") ?? null;
}

/** Situação do plano a partir das cobranças. Só mexe em quem já foi ativado e não pediu para cancelar. */
export function novoStatus(a: Pick<Assinatura, "status" | "gateway_id" | "primeira_cobranca">, cs: CobrancaAsaas[], hoje: string): StatusAssinatura {
  if (!["gratis", "ativa", "inadimplente"].includes(a.status)) return a.status;
  if (cs.some(vencida)) return "inadimplente";
  if (cs.some(paga)) return "ativa";
  // sem pagamento cadastrado, ninguém avisa que venceu: vale a data do contrato
  if (!a.gateway_id && a.primeira_cobranca && hoje > a.primeira_cobranca) return "inadimplente";
  // atraso resolvido por fora (cobrança apagada ou refeita com outra data)
  return a.status === "inadimplente" ? "ativa" : a.status;
}

/**
 * Confronta as assinaturas do Asaas com as do app. Só considera as que nasceram aqui:
 * uma cobrança que a IONEXT criou à mão para o mesmo cliente nunca é tocada.
 */
export function casar(linhas: Assinatura[], doAsaas: AssinaturaAsaas[]): { ligar: { linha: string; gateway: string }[]; apagar: string[] } {
  const ligar: { linha: string; gateway: string }[] = [];
  const apagar: string[] = [];
  const dono = (s: AssinaturaAsaas) => linhas.find((l) => l.gateway_id === s.id || s.externalReference === l.id || (!!s.checkoutSession && l.gateway_checkouts.includes(s.checkoutSession)));
  for (const l of linhas) {
    const minhas = doAsaas.filter((s) => !s.deleted && dono(s) === l);
    if (l.status === "cancelada") { apagar.push(...minhas.map((s) => s.id)); continue; }
    const fica = minhas.find((s) => s.id === l.gateway_id) ?? [...minhas].sort((a, b) => a.id.localeCompare(b.id))[0];
    if (!fica) continue;
    if (fica.id !== l.gateway_id) ligar.push({ linha: l.id, gateway: fica.id });
    apagar.push(...minhas.filter((s) => s !== fica).map((s) => s.id));
  }
  return { ligar, apagar };
}

/** O Asaas exige o endereço de quem paga para abrir a tela do cartão. Fica só lá: o app não guarda. */
export type Endereco = { cep: string; rua: string; numero: string; bairro: string };
export function errosDeEndereco(e: Endereco): Partial<Endereco> {
  return {
    ...(e.cep.replace(/\D/g, "").length === 8 ? {} : { cep: "O CEP tem 8 números." }),
    ...(e.rua.trim().length >= 3 ? {} : { rua: "Digite a rua ou avenida." }),
    ...(e.numero.trim() ? {} : { numero: "Digite o número ou S/N." }),
    ...(e.bairro.trim().length >= 2 ? {} : { bairro: "Digite o bairro." }),
  };
}
