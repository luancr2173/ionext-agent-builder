import "server-only";
import { env } from "../env";
import { HttpError, type requireUser } from "../supabase/server";
import { dataBr, FORMAS_COBRANCA, hojeBrasilia, type Assinatura } from "./estado";
import { cobrarMulta, conciliar, prepararPagamento } from "./servidor";

type Sessao = Awaited<ReturnType<typeof requireUser>>;
type AgenteDoApp = { id: string; nome: string; status: string; builder_agent_id: string | null; agents: { active: boolean; n8n_workflow_id: string | null } | null };
type Linha = Assinatura & { cancelada_em: string | null; motivo_cancelamento: string | null; app_plans: { nome: string }; companies: { nome: string; company_agents: AgenteDoApp | AgenteDoApp[] | null } };

export type Contrato = {
  id: string; empresa: string; plano: string; mensalidade: number; forma: string; status: Assinatura["status"]; agenteId: string | null;
  aviso: string; pode: "ativar" | "encerrar" | null; /** centavos; só para quem pode ser encerrado */ multa: number;
};
const COLUNAS = "*, app_plans(nome), companies(nome, company_agents(id, nome, status, builder_agent_id, agents(active, n8n_workflow_id)))";
const agenteDe = (l: Linha) => (Array.isArray(l.companies.company_agents) ? l.companies.company_agents[0] : l.companies.company_agents) ?? null;

function resumo(l: Linha, multa: number): Contrato {
  const ag = agenteDe(l);
  const pronto = !!ag?.agents?.active;
  const falta = !l.gateway_id && ["gratis", "ativa", "inadimplente"].includes(l.status) ? " O cliente ainda não cadastrou o pagamento." : "";
  const aviso = {
    aguardando_ativacao: pronto ? "Agente construído. Confira o WhatsApp do cliente e coloque no ar." : "Contratou. Falta construir e ativar o agente.",
    gratis: `Mês grátis até ${l.gratis_ate ? dataBr(l.gratis_ate) : "?"}.${falta}`,
    ativa: `Em dia.${falta}`,
    inadimplente: `Pagamento em atraso.${falta}`,
    cancelamento_pedido: `Pediu para cancelar${l.motivo_cancelamento ? `: "${l.motivo_cancelamento}"` : ""}.${l.fidelidade_ate ? ` Fidelidade até ${dataBr(l.fidelidade_ate)}.` : ""}${l.gratis_ate && hojeBrasilia() <= l.gratis_ate ? " Ainda está no mês grátis: devolva pelo Asaas o que ele pagou adiantado." : ""}`,
    cancelada: "Cancelou, mas o agente continua ligado. Desative o agente.",
  }[l.status];
  return {
    id: l.id, empresa: l.companies.nome, plano: l.app_plans.nome, mensalidade: l.mensalidade, forma: FORMAS_COBRANCA.find((f) => f.id === l.forma_pagamento)?.nome ?? "", status: l.status,
    agenteId: ag?.builder_agent_id ?? null, aviso,
    pode: l.status === "aguardando_ativacao" && pronto ? "ativar" : ["cancelamento_pedido", "inadimplente"].includes(l.status) ? "encerrar" : null, multa,
  };
}

async function multaDe(sb: Sessao["sb"], id: string): Promise<number> {
  const { data, error } = await sb.rpc("app_exit_fee", { p_sub: id });
  if (error) throw error;
  return Number(data);
}

async function ler(sb: Sessao["sb"]): Promise<Linha[]> {
  const { data, error } = await sb.from("subscriptions").select(COLUNAS).order("criado_em", { ascending: false });
  if (error) throw error;
  return data as unknown as Linha[];
}

/** Contratos do app. Abrir a lista também confere os atrasos e termina os cancelamentos que falharam no Asaas. */
export async function listarContratos({ sb }: Sessao): Promise<Contrato[]> {
  let linhas = await ler(sb);
  if (env.contratacaoAberta()) {
    const conferir = [...new Set(linhas.filter((l) => ["gratis", "ativa", "inadimplente"].includes(l.status) || (l.status === "cancelada" && l.gateway_id && !l.gateway_encerrado)).map((l) => l.company_id))];
    const falhas = (await Promise.allSettled(conferir.map((id) => conciliar(id)))).filter((r) => r.status === "rejected");
    falhas.forEach((f) => console.error("contratos", f.reason));
    if (conferir.length) linhas = await ler(sb);
  }
  const comPlano = new Set(linhas.filter((l) => l.status !== "cancelada").map((l) => l.company_id));
  const vistos = new Set<string>();
  const visiveis = linhas.filter((l) => {
    if (l.status !== "cancelada") return true;
    if (comPlano.has(l.company_id) || vistos.has(l.company_id) || !agenteDe(l)?.agents?.active) return false;
    vistos.add(l.company_id);
    return true;
  });
  return Promise.all(visiveis.map(async (l) => resumo(l, ["cancelamento_pedido", "inadimplente"].includes(l.status) ? await multaDe(sb, l.id) : 0)));
}

/** Coloca no ar (com o mês grátis, se o plano tiver) e já deixa Pix e boleto cadastrados. No cartão, o cliente cadastra no app. */
export async function ativar({ sb }: Sessao, id: string) {
  const l = (await ler(sb)).find((x) => x.id === id);
  const ag = l && agenteDe(l);
  if (!l || !ag) throw new HttpError(404, "Contrato não encontrado");
  if (!ag.agents?.active) throw new HttpError(409, "Construa e ative o agente antes de colocar o cliente no ar.");
  const { error } = await sb.rpc("app_staff_go_live", { p_agent: ag.id });
  if (error) throw new HttpError(409, error.message);
  if (l.forma_pagamento === "cartao") return { aviso: "Agora o cliente cadastra o cartão no app." };
  try {
    await prepararPagamento(l.company_id);
    return { aviso: "A cobrança já está programada no Asaas." };
  } catch (e) {
    console.error("ativar", id, e);
    return { aviso: "O cliente está no ar, mas a cobrança não foi criada no Asaas. Ela nasce quando o cliente abrir a tela de pagamento." };
  }
}

/** A multa é cobrada antes de encerrar: se o Asaas falhar, nada muda e dá para tentar de novo. */
export async function encerrar({ sb }: Sessao, id: string, cobrar: boolean, valorVisto: number) {
  const l = (await ler(sb)).find((x) => x.id === id);
  if (!l) throw new HttpError(404, "Contrato não encontrado");
  if (!["cancelamento_pedido", "inadimplente"].includes(l.status)) throw new HttpError(409, "Só dá para encerrar quem pediu para cancelar ou está em atraso.");
  let multa = "";
  if (cobrar) {
    const valor = await multaDe(sb, id);
    if (valor !== valorVisto) throw new HttpError(409, "O valor da multa mudou. Confira de novo.");
    if (valor > 0) {
      if (!env.contratacaoAberta()) throw new HttpError(503, "O Asaas não está configurado. Desmarque a multa para encerrar sem cobrar.");
      try {
        multa = ` Multa cobrada, com vencimento em ${dataBr(await cobrarMulta(l.company_id, id, valor))}.`;
      } catch (e) {
        console.error("multa", id, e);
        throw new HttpError(502, "Não consegui cobrar a multa no Asaas, e o contrato continua aberto. Tente de novo.");
      }
    }
  }
  const { error } = await sb.rpc("app_staff_end", { p_sub: id });
  if (error) throw new HttpError(409, error.message);
  if (!env.contratacaoAberta()) return { aviso: "Contrato encerrado. Desative o agente." };
  try {
    await conciliar(l.company_id);
    return { aviso: `Contrato encerrado e mensalidade cancelada no Asaas.${multa} Desative o agente.` };
  } catch (e) {
    console.error("encerrar", id, e);
    return { aviso: `Contrato encerrado, mas a mensalidade ainda não saiu do Asaas.${multa} Abra esta lista de novo em alguns minutos.` };
  }
}
