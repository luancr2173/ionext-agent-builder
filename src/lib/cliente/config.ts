import { z } from "zod";
import { parseFee } from "../orders/calc";
import { PIX_KEY_IDS, normalizePixKey, pixProblems } from "../orders/pix";

/** Configuração que o próprio cliente preenche no app (coluna company_agents.config). */
export const RAMOS = [
  { id: "clinica", nome: "Clínica", perguntas: ["Quais serviços vocês fazem?", "Atendem convênio?", "Quanto custa a consulta?", "Preciso levar algum documento?", "Como remarco um horário?", "Tem estacionamento?"] },
  { id: "academia", nome: "Academia", perguntas: ["Quais são os planos e valores?", "Tem aula experimental?", "Quais são os horários?", "Precisa de atestado médico?", "Posso cancelar quando quiser?", "Tem estacionamento?"] },
  { id: "beleza", nome: "Beleza", perguntas: ["Quais serviços vocês fazem?", "Quanto custa cada serviço?", "Precisa marcar horário?", "Quais profissionais atendem?", "Como remarco um horário?", "Quais formas de pagamento?"] },
  { id: "loja", nome: "Loja", perguntas: ["Quais produtos vocês vendem?", "Vocês entregam?", "Qual é o prazo de entrega?", "Como funciona a troca?", "Parcela no cartão?", "Dá para retirar na loja?"] },
  { id: "restaurante", nome: "Restaurante", perguntas: ["Pode mandar o cardápio?", "Vocês entregam? Qual é a taxa?", "Quanto tempo demora?", "Aceitam reserva?", "Têm opção vegetariana?", "Quais formas de pagamento?"] },
  { id: "servicos", nome: "Serviços", perguntas: ["Quais serviços vocês fazem?", "Como funciona o orçamento?", "Quais regiões vocês atendem?", "Qual é o prazo?", "Tem garantia?", "Quais formas de pagamento?"] },
  { id: "outro", nome: "Outro", perguntas: ["O que vocês fazem?", "Quanto custa?", "Como funciona o atendimento?", "Quais regiões vocês atendem?", "Qual é o prazo?", "Quais formas de pagamento?"] },
] as const;
export type RamoId = (typeof RAMOS)[number]["id"];

export const JEITOS = [
  { id: "acolhedor", nome: "Acolhedor" },
  { id: "direto", nome: "Direto" },
  { id: "formal", nome: "Formal" },
] as const;

export const CARGOS = [
  { id: "assistente", nome: "Assistente virtual" },
  { id: "secretaria", nome: "Secretária virtual" },
  { id: "atendente", nome: "Atendente virtual" },
  { id: "agente", nome: "Agente de IA" },
  { id: "nome", nome: "Só o nome" },
  { id: "outro", nome: "Outro" },
] as const;

export const FORMAS = [
  { id: "pix", nome: "Pix" },
  { id: "dinheiro", nome: "Dinheiro" },
  { id: "debito", nome: "Cartão de débito" },
  { id: "credito", nome: "Cartão de crédito" },
  { id: "boleto", nome: "Boleto" },
  { id: "link", nome: "Link de pagamento" },
  { id: "outro", nome: "Outro" },
] as const;
export type FormaId = (typeof FORMAS)[number]["id"];

export const ETAPAS = ["ramo", "jeito", "conhecimento", "horarios", "funcoes"] as const;
export type Etapa = (typeof ETAPAS)[number];

const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const texto = (max: number) => z.string().max(max);

export const configCliente = z.object({
  versao: z.literal(1).default(1),
  /** quantas etapas já foram concluídas (0 a 5) */
  etapa: z.number().int().min(0).max(5).default(0),
  ramo: z.enum(RAMOS.map((r) => r.id) as [RamoId, ...RamoId[]]).nullable().default(null),
  ramoOutro: texto(60).default(""),
  cargo: z.enum(["assistente", "secretaria", "atendente", "agente", "nome", "outro"]).default("assistente"),
  cargoOutro: texto(40).default(""),
  jeito: z.enum(["acolhedor", "direto", "formal"]).default("acolhedor"),
  emojis: z.boolean().default(true),
  catalogo: z.object({ caminho: texto(300), nome: texto(200) }).nullable().default(null),
  site: texto(200).default(""),
  endereco: texto(300).default(""),
  formas: z.array(z.enum(FORMAS.map((f) => f.id) as [FormaId, ...FormaId[]])).max(FORMAS.length).default([]),
  /** cartão de crédito: 0 = não informado, 1 = só à vista, 2 a 12 = número máximo de parcelas */
  parcelas: z.number().int().min(0).max(12).default(0),
  /** outra forma de pagamento, em texto livre (vale quando "outro" está marcado) */
  pagamento: texto(300).default(""),
  perguntas: z.array(z.object({ p: texto(200), r: texto(600) })).max(30).default([]),
  atende: z.enum(["sempre", "fora"]).default("sempre"),
  /** 0 = domingo … 6 = sábado */
  dias: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]),
  abre: hora.default("08:00"),
  fecha: hora.default("18:00"),
  transferir: z.object({ pedir: z.boolean(), reclamacao: z.boolean(), naoSabe: z.boolean() }).default({ pedir: true, reclamacao: true, naoSabe: true }),
  avisos: texto(20).default(""),
  funcoes: z.array(texto(40)).max(20).default([]),
  /** função "pedidos"; vazio = a equipe confirma a taxa e a IA não informa o tempo. Mesmos campos de orders no Builder */
  pedidos: z.object({ taxa: texto(20), preparo: texto(40), entrega: texto(40) }).default({ taxa: "", preparo: "", entrega: "" }),
  /** função "pagamento": conta que recebe. Mesmos campos de pix no Builder */
  pix: z.object({ tipo: z.enum(PIX_KEY_IDS), chave: texto(100), nome: texto(80), cidade: texto(60) }).default({ tipo: "cnpj", chave: "", nome: "", cidade: "" }),
});
export type ConfigCliente = z.infer<typeof configCliente>;

/** Lê o que está no banco sem quebrar a tela se vier algo inesperado. */
export function lerConfig(bruto: unknown): ConfigCliente {
  const r = configCliente.safeParse(bruto ?? {});
  const c = r.success ? r.data : configCliente.parse({});
  // quem escreveu as formas de pagamento antes de existirem as opções não perde o texto
  return c.pagamento.trim() && !c.formas.length ? { ...c, formas: ["outro"] } : c;
}

/** Ao escolher o ramo, traz as perguntas comuns e mantém as que já têm resposta. */
export function perguntasDoRamo(ramo: RamoId, atuais: ConfigCliente["perguntas"]): ConfigCliente["perguntas"] {
  const respondidas = atuais.filter((x) => x.r.trim());
  const novas = RAMOS.find((r) => r.id === ramo)!.perguntas.filter((p) => !respondidas.some((x) => x.p === p));
  return [...respondidas, ...novas.map((p) => ({ p, r: "" }))].slice(0, 30);
}

/** Como a IA se apresenta ("assistente virtual", "recepcionista"…); vazio quando é só o nome. */
export function apresentacao(c: Pick<ConfigCliente, "cargo" | "cargoOutro">): string {
  if (c.cargo === "nome") return "";
  const t = (c.cargo === "outro" ? c.cargoOutro : CARGOS.find((x) => x.id === c.cargo)!.nome).trim().replace(/[.,;]+$/, "");
  return /^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t; // mantém siglas como "SDR"
}

/**
 * Exemplo de como a IA vai soar. A apresentação é livre, mas, qualquer que seja ela,
 * a IA nunca nega que é virtual quando o cliente final pergunta.
 */
export function exemploDeFala(nome: string, empresa: string, c: Pick<ConfigCliente, "jeito" | "emojis" | "cargo" | "cargoOutro">) {
  const e = (s: string) => (c.emojis ? ` ${s}` : "");
  const cargo = apresentacao(c);
  const quem = cargo ? `${nome}, ${cargo} da ${empresa}` : `${nome}, da ${empresa}`;
  if (c.jeito === "direto") return `Oi! Aqui é ${quem}.${e("👋")} Do que você precisa?`;
  if (c.jeito === "formal") return `Olá, seja bem-vindo à ${empresa}. Sou ${cargo ? `${nome}, ${cargo}` : nome}.${e("🙂")} Em que posso ajudar?`;
  return `Oi! Eu sou ${quem}${c.emojis ? " 😊" : "."} Como posso te ajudar?`;
}

/** Formas de pagamento por extenso: "Pix, dinheiro e cartão de crédito em até 4x". */
export function pagamentoPorExtenso(c: Pick<ConfigCliente, "formas" | "parcelas" | "pagamento">): string {
  const itens = FORMAS.filter((f) => c.formas.includes(f.id)).map((f) => {
    if (f.id === "outro") return c.pagamento.trim();
    if (f.id === "credito" && c.parcelas) return `cartão de crédito ${c.parcelas === 1 ? "à vista" : `em até ${c.parcelas}x`}`;
    return f.id === "pix" ? f.nome : f.nome.toLowerCase();
  }).filter(Boolean);
  const t = itens.length > 1 ? `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}` : (itens[0] ?? "");
  return t && t[0].toUpperCase() + t.slice(1);
}

/** A cobrança por Pix depende dos pedidos: ligar uma liga a outra, e desligar os pedidos desliga as duas. */
export function alternarFuncao(funcoes: string[], slug: string, ligar: boolean): string[] {
  if (ligar) return [...new Set([...funcoes, ...(slug === "pagamento" ? ["pedidos"] : []), slug])];
  return funcoes.filter((f) => f !== slug && !(slug === "pedidos" && f === "pagamento"));
}

export type ErrosVenda = { taxa?: string; chave?: string; recebedor?: string; cidade?: string };
/** Só confere os campos das funções ligadas. */
export function errosDeVenda(c: Pick<ConfigCliente, "funcoes" | "pedidos" | "pix">): ErrosVenda {
  const e: ErrosVenda = {};
  if (c.funcoes.includes("pedidos") && parseFee(c.pedidos.taxa) === undefined) e.taxa = "Escreva só o valor, como 8,00.";
  if (c.funcoes.includes("pagamento")) {
    const falta = pixProblems({ keyType: c.pix.tipo, key: c.pix.chave, receiverName: c.pix.nome, city: c.pix.cidade }).join(" ");
    if (!c.pix.chave.trim()) e.chave = "Digite a sua chave Pix.";
    else if (!normalizePixKey(c.pix.tipo, c.pix.chave)) e.chave = "Esta chave não confere com o tipo escolhido.";
    if (falta.includes("nome do recebedor")) e.recebedor = "Digite o nome de quem recebe.";
    if (falta.includes("cidade do recebedor")) e.cidade = "Digite a cidade.";
  }
  return e;
}

/** O que falta para a IA responder bem; não impede de continuar. */
export function lacunas(c: ConfigCliente): string[] {
  const semResposta = c.perguntas.filter((x) => !x.r.trim()).length;
  return [
    // o pedido usa os preços do PDF: só o site não basta
    c.funcoes.includes("pedidos") && !c.catalogo ? "catálogo em PDF com os preços" : !c.catalogo && !c.site ? "catálogo ou site" : "",
    !c.endereco.trim() ? "endereço" : "",
    !pagamentoPorExtenso(c) ? "formas de pagamento" : "",
    semResposta ? (semResposta === 1 ? "1 pergunta sem resposta" : `${semResposta} perguntas sem resposta`) : "",
  ].filter(Boolean);
}

export function normalizarSite(v: string): string | null {
  const s = v.trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes(".") ? u.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

export const soDigitos = (v: string) => v.replace(/\D/g, "");
export function telefoneValido(v: string) {
  const d = soDigitos(v).replace(/^55(?=\d{10,11}$)/, "");
  return /^[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(d);
}
export function mascaraTelefone(v: string) {
  const d = soDigitos(v).replace(/^55(?=\d{10,11}$)/, "").slice(0, 11);
  if (d.length < 3) return d;
  const corte = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}${d.length > corte ? `-${d.slice(corte)}` : ""}`;
}
export const reais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: centavos % 100 ? 2 : 0 });
