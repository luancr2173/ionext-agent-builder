import "server-only";
import { env } from "../env";
import { HttpError, supabaseAdmin } from "../supabase/server";
import { asaas } from "./asaas";
import { casar, cobrancaAtual, hojeBrasilia, novoStatus, paga, type Assinatura, type CobrancaAsaas, type Endereco, type Forma } from "./estado";
import { ICONE } from "./icone";

const COLUNAS = "id, company_id, plan_slug, features, mensalidade, fidelidade_meses, forma_pagamento, status, gratis_ate, primeira_cobranca, fidelidade_ate, gateway_id, gateway_checkouts, gateway_encerrado, criado_em";
type Empresa = { id: string; nome: string; documento: string; gateway_cliente: string | null };
export type Retrato = { assinatura: Assinatura | null; cobrancas: CobrancaAsaas[] };

async function lerEmpresa(companyId: string): Promise<Empresa> {
  const { data, error } = await supabaseAdmin().from("companies").select("id, nome, documento, gateway_cliente").eq("id", companyId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Empresa não encontrada");
  return data;
}
async function lerLinhas(companyId: string): Promise<Assinatura[]> {
  const { data, error } = await supabaseAdmin().from("subscriptions").select(COLUNAS).eq("company_id", companyId).order("criado_em", { ascending: false });
  if (error) throw error;
  return data as Assinatura[];
}
async function gravar(id: string, campos: Record<string, unknown>) {
  const { error } = await supabaseAdmin().from("subscriptions").update(campos).eq("id", id);
  if (error) throw error;
}
const aberta = (ls: Assinatura[]) => ls.find((l) => l.status !== "cancelada") ?? null;

/**
 * Deixa o app igual ao Asaas. Lê a situação de lá em vez de confiar no conteúdo do aviso:
 * avisos repetidos, fora de ordem ou perdidos dão no mesmo resultado.
 */
export async function conciliar(companyId: string): Promise<Retrato> {
  const [empresa, linhas] = await Promise.all([lerEmpresa(companyId), lerLinhas(companyId)]);
  if (empresa.gateway_cliente) {
    const la = await asaas.assinaturas(empresa.gateway_cliente);
    const { ligar, apagar } = casar(linhas, la);
    for (const x of ligar) {
      await gravar(x.linha, { gateway_id: x.gateway });
      linhas.find((l) => l.id === x.linha)!.gateway_id = x.gateway;
    }
    for (const id of apagar) await asaas.apagarAssinatura(id);
    for (const l of linhas) {
      if (l.status === "cancelada" && l.gateway_id && !l.gateway_encerrado) await gravar(l.id, { gateway_encerrado: true });
    }
    // apagada direto no painel do Asaas: o cliente cadastra o pagamento de novo
    const a = aberta(linhas);
    if (a?.gateway_id && !la.some((s) => s.id === a.gateway_id) && (await asaas.assinatura(a.gateway_id)).deleted) {
      await gravar(a.id, { gateway_id: null });
      a.gateway_id = null;
    }
  }
  const a = aberta(linhas);
  if (!a) return { assinatura: null, cobrancas: [] };
  const cobrancas = a.gateway_id ? await asaas.cobrancas(a.gateway_id) : [];
  const status = novoStatus(a, cobrancas, hojeBrasilia());
  if (status !== a.status) {
    // não passa por cima de um cancelamento feito neste meio-tempo
    const { data, error } = await supabaseAdmin().from("subscriptions").update({ status }).eq("id", a.id).eq("status", a.status).select("id");
    if (error) throw error;
    if (data.length) a.status = status;
  }
  return { assinatura: a, cobrancas };
}

const telefone = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
async function dono(companyId: string) {
  const db = supabaseAdmin();
  const { data: m } = await db.from("company_members").select("user_id").eq("company_id", companyId).eq("papel", "dono").limit(1).maybeSingle();
  const { data: u } = m ? await db.auth.admin.getUserById(m.user_id) : { data: null };
  return { email: u?.user?.email, tel: telefone(u?.user?.user_metadata?.whatsapp) };
}

/** A tela do cartão só abre com o cadastro completo no Asaas. Devolve false se falta o endereço. */
async function completarCadastro(cliente: string, companyId: string, e: Endereco | null): Promise<boolean> {
  const c = await asaas.cliente(cliente);
  if (!e && !(c.postalCode && c.address && c.addressNumber && c.province)) return false;
  const { email, tel } = await dono(companyId);
  const falta = {
    ...(e ? { postalCode: e.cep.replace(/\D/g, ""), address: e.rua.trim(), addressNumber: e.numero.trim(), province: e.bairro.trim() } : {}),
    ...(!c.email && email ? { email } : {}), ...(!c.phone && !c.mobilePhone && tel ? { phone: tel } : {}),
  };
  if (Object.keys(falta).length) await asaas.atualizarCliente(cliente, falta);
  return true;
}

async function garantirCliente(e: Empresa): Promise<string> {
  if (e.gateway_cliente) return e.gateway_cliente;
  const db = supabaseAdmin();
  let id = (await asaas.clientesPorReferencia(e.id)).find((c) => !c.deleted)?.id;
  if (!id) {
    const { email, tel } = await dono(e.id);
    id = (await asaas.criarCliente({ name: e.nome, cpfCnpj: e.documento, externalReference: e.id, ...(email ? { email } : {}), ...(tel.length === 11 ? { mobilePhone: tel } : {}) })).id;
  }
  const { error } = await db.from("companies").update({ gateway_cliente: id }).eq("id", e.id);
  if (error) throw error;
  return id;
}

/** Um toque por vez: devolve false se outra tela já está cadastrando. */
async function reservar(id: string): Promise<boolean> {
  const marcar = () => supabaseAdmin().from("subscriptions").update({ gateway_reserva: new Date().toISOString() }).eq("id", id).is("gateway_id", null);
  const livre = await marcar().is("gateway_reserva", null).select("id, gateway_reserva");
  if (livre.error) throw livre.error;
  if (livre.data.length) return true;
  // reserva esquecida por uma tentativa que caiu no meio
  const { data, error } = await marcar().lt("gateway_reserva", new Date(Date.now() - 120_000).toISOString()).select("id, gateway_reserva");
  if (error) throw error;
  return data.length > 0;
}

/**
 * Cadastra a cobrança no Asaas. Pix e boleto nascem aqui; no cartão, devolve o link da tela segura do Asaas.
 * A primeira cobrança nunca cai dentro do mês grátis.
 */
export async function prepararPagamento(companyId: string, endereco: Endereco | null = null): Promise<{ link: string | null; pedirEndereco?: boolean }> {
  if (!env.contratacaoAberta()) throw new HttpError(503, "O pagamento ainda não está aberto. Fale com a IONEXT.");
  const { assinatura: a } = await conciliar(companyId);
  if (!a || !["gratis", "ativa", "inadimplente"].includes(a.status)) throw new HttpError(409, "O pagamento abre quando a sua IA entrar no ar.");
  if (a.gateway_id) return { link: null };
  if (!(await reservar(a.id))) throw new HttpError(409, "Já estamos preparando o seu pagamento. Espere um minuto e tente de novo.");
  try {
    const hoje = hojeBrasilia();
    const nextDueDate = a.primeira_cobranca && a.primeira_cobranca > hoje ? a.primeira_cobranca : hoje;
    const customer = await garantirCliente(await lerEmpresa(companyId));
    const value = a.mensalidade / 100;
    if (a.forma_pagamento !== "cartao") {
      const nova = await asaas.criarAssinatura({ customer, billingType: a.forma_pagamento === "boleto" ? "BOLETO" : "PIX", value, nextDueDate, description: "IONEXT: agente de IA no WhatsApp", externalReference: a.id });
      await gravar(a.id, { gateway_id: nova.id });
      return { link: null };
    }
    if (!(await completarCadastro(customer, companyId, endereco))) return { link: null, pedirEndereco: true };
    const c = await asaas.criarCheckoutCartao({ customer, value, nextDueDate, nome: "IONEXT: agente de IA", descricao: "Mensalidade do agente de IA no WhatsApp", externalReference: a.id, voltar: `${env.appUrl()}/app/pagamento`, imagem: ICONE });
    await gravar(a.id, { gateway_checkouts: [...a.gateway_checkouts, c.id] });
    return { link: c.link || `https://asaas.com/checkoutSession/show?id=${encodeURIComponent(c.id)}` };
  } finally {
    await gravar(a.id, { gateway_reserva: null });
  }
}

export const PRAZO_MULTA_DIAS = 7;
/** Cobra a multa uma vez só: repetir o pedido encontra a cobrança já criada. */
export async function cobrarMulta(companyId: string, sub: string, centavos: number): Promise<string> {
  const ref = `multa:${sub}`;
  const customer = await garantirCliente(await lerEmpresa(companyId));
  const c = (await asaas.cobrancasPorReferencia(ref)).find((x) => !x.deleted)
    ?? (await asaas.criarCobranca({ customer, value: centavos / 100, dueDate: hojeBrasilia(new Date(Date.now() + PRAZO_MULTA_DIAS * 86_400_000)), description: "IONEXT: multa por sair antes do fim da fidelidade", externalReference: ref }));
  await gravar(sub, { multa_cobranca: c.id, multa: centavos });
  return c.dueDate;
}

/** Troca a forma enquanto nada foi pago: a cobrança antiga sai do Asaas antes de a nova existir. */
export async function trocarForma(companyId: string, forma: Forma) {
  const { assinatura: a, cobrancas } = await conciliar(companyId);
  if (!a || !["gratis", "ativa", "inadimplente", "aguardando_ativacao"].includes(a.status)) throw new HttpError(409, "Não há plano para mudar.");
  if (cobrancas.some(paga)) throw new HttpError(409, "Para trocar a forma depois do primeiro pagamento, fale com a IONEXT.");
  if (a.gateway_id) await asaas.apagarAssinatura(a.gateway_id);
  await gravar(a.id, { gateway_id: null, forma_pagamento: forma });
}

/** O que a tela de pagamento mostra. */
export async function telaDePagamento(companyId: string) {
  const { assinatura, cobrancas } = await conciliar(companyId);
  const atual = cobrancaAtual(cobrancas);
  // sem QR code o cliente ainda paga pela fatura
  const pix = atual && assinatura?.forma_pagamento === "pix_automatico" ? await asaas.pix(atual.id).catch((e) => (console.error("pix", atual.id, e), null)) : null;
  return { assinatura, atual, pix, jaPagou: cobrancas.some(paga) };
}
