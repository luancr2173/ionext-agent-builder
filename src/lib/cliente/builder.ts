import { emptyConfig, type AgentConfig, type CapabilityId } from "../agent-config";
import { PIX_KEY_TYPES } from "../orders/pix";
import { JEITOS, RAMOS, apresentacao, normalizarSite, pagamentoPorExtenso, soDigitos, telefoneValido, type ConfigCliente } from "./config";

/** O cadastro do app, do jeito que fica guardado em company_agents.importado. */
export type Cadastro = { nome: string; empresa: string; config: ConfigCliente };

const LIMITE_INSTRUCOES = 6000; // o mesmo de agentConfigSchema
export const NOME_FAQ = "Perguntas frequentes (app).txt";

/** Função vendida no app → capacidade do Builder */
const FUNCAO_CAPACIDADE: Record<string, CapabilityId[]> = {
  agendamento: ["scheduling"],
  followup: ["followup"],
  audio_imagem: ["audio_transcription", "image_understanding"],
  pedidos: ["order_capture"],
  pagamento: ["pix_charge"],
};

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const lista = (v: string[]) => (v.length > 1 ? `${v.slice(0, -1).join(", ")} e ${v.at(-1)}` : (v[0] ?? ""));
export const segmento = (c: ConfigCliente) => (c.ramo === "outro" ? c.ramoOutro.trim() : (RAMOS.find((r) => r.id === c.ramo)?.nome ?? ""));

function objetivo(c: ConfigCliente) {
  const fim = c.funcoes.includes("pedidos")
    ? "montar o pedido e levar o cliente a confirmar"
    : c.funcoes.includes("agendamento")
      ? "entender o que a pessoa precisa e marcar o horário"
      : "entender o que a pessoa precisa e passar para a equipe quando for a hora";
  return `Tirar dúvidas, ${fim}, pelo WhatsApp.`;
}

function transferencias(c: ConfigCliente) {
  const t = c.transferir;
  return [t.pedir && "o cliente pedir", t.reclamacao && "houver reclamação", t.naoSabe && "você não souber responder"].filter((x): x is string => !!x);
}

/** Texto das instruções. As respostas que não couberem viram um documento de consulta. */
function instrucoes({ nome, config: c }: Cadastro): { texto: string; faq: string | null } {
  const cargo = apresentacao(c);
  const pagamento = pagamentoPorExtenso(c);
  const passar = transferencias(c);
  const respondidas = c.perguntas.filter((x) => x.p.trim() && x.r.trim());
  const abertas = c.perguntas.filter((x) => x.p.trim() && !x.r.trim()).map((x) => `- ${x.p.trim()}`).join("\n");
  const base = [
    `Apresente-se como ${nome}${cargo ? `, ${cargo}` : ""}. Se perguntarem, diga que é uma IA.`,
    c.endereco.trim() && `Endereço: ${c.endereco.trim()}`,
    pagamento && `Formas de pagamento: ${pagamento}`,
    c.dias.length ? `Expediente da equipe: ${lista(c.dias.map((d) => DIAS[d]))}, das ${c.abre} às ${c.fecha}.` : "",
    passar.length ? `Passe para uma pessoa da equipe quando ${passar.length > 1 ? `${passar.slice(0, -1).join(", ")} ou ${passar.at(-1)}` : passar[0]}.` : "",
    abertas && `Sem resposta cadastrada. Nestes assuntos, diga que vai confirmar com a equipe:\n${abertas.slice(0, 1500)}`,
  ].filter(Boolean).join("\n\n");
  if (!respondidas.length) return { texto: base, faq: null };
  const faq = respondidas.map((x) => `Pergunta: ${x.p.trim()}\nResposta: ${x.r.trim()}`).join("\n\n");
  const inteiro = `${base}\n\nPerguntas frequentes, com as respostas da empresa:\n\n${faq}`;
  if (inteiro.length <= LIMITE_INSTRUCOES) return { texto: inteiro, faq: null };
  return { texto: `${base}\n\nAs respostas das perguntas frequentes estão nos documentos: consulte antes de responder.`, faq };
}

/** Só o que o app sabe. null = o app não define este campo, e o Builder mantém o que tiver. */
export type Campos = {
  agente: string;
  empresa: string;
  segmento: string;
  objetivo: string;
  tom: string;
  instrucoes: string;
  site: string;
  avisos: string;
  taxa: string | null;
  preparo: string | null;
  entrega: string | null;
  pix: AgentConfig["pix"] | null;
  catalogo: ConfigCliente["catalogo"];
  perguntas: string | null;
} & Record<`cap:${string}`, boolean>;
export type Campo = keyof Campos;

/** Fora daqui, as capacidades são escolha de quem monta o agente. */
const CAPACIDADES_DO_APP = [...new Set(Object.values(FUNCAO_CAPACIDADE).flat()), "human_handoff" as const];

export function camposDoCadastro(o: Cadastro): Campos {
  const c = o.config;
  const jeito = JEITOS.find((j) => j.id === c.jeito)!.nome;
  const texto = instrucoes(o);
  const tel = telefoneValido(c.avisos) ? `55${soDigitos(c.avisos).replace(/^55(?=\d{10,11}$)/, "")}` : "";
  const ligadas = new Set<string>(c.funcoes.flatMap((f) => FUNCAO_CAPACIDADE[f] ?? []));
  if (transferencias(c).length) ligadas.add("human_handoff");
  ligadas.add("audio_transcription"); // já vem ligada em todo agente
  const pedidos = c.funcoes.includes("pedidos");
  return {
    agente: o.nome.trim(),
    empresa: o.empresa.trim(),
    segmento: segmento(c),
    objetivo: objetivo(c),
    tom: `${jeito}. ${c.emojis ? "Usa poucos emojis, só quando combina." : "Não usa emojis."}`,
    instrucoes: texto.texto,
    site: normalizarSite(c.site) ?? "",
    avisos: tel,
    taxa: pedidos ? c.pedidos.taxa.trim() : null,
    preparo: pedidos ? c.pedidos.preparo.trim() : null,
    entrega: pedidos ? c.pedidos.entrega.trim() : null,
    pix: c.funcoes.includes("pagamento") ? { keyType: c.pix.tipo, key: c.pix.chave.trim(), receiverName: c.pix.nome.trim(), city: c.pix.cidade.trim() } : null,
    catalogo: c.catalogo,
    perguntas: texto.faq,
    ...(Object.fromEntries(CAPACIDADES_DO_APP.map((id) => [`cap:${id}`, ligadas.has(id)])) as Record<`cap:${string}`, boolean>),
  };
}

/** Grava os campos escolhidos numa cópia da configuração do Builder. */
export function aplicarCampos(atual: AgentConfig, novo: Campos, quais: readonly Campo[]): AgentConfig {
  const c = structuredClone(atual);
  const caps = new Set(c.capabilities);
  const liga = (id: string, on: boolean) => (on ? caps.add(id) : caps.delete(id));
  for (const k of quais) {
    if (k.startsWith("cap:")) liga(k.slice(4), !!novo[k as `cap:${string}`]);
    else if (k === "agente") c.identity.agentName = novo.agente;
    else if (k === "empresa") c.identity.clientName = novo.empresa;
    else if (k === "segmento") c.identity.segment = novo.segmento;
    else if (k === "objetivo") c.identity.goal = novo.objetivo;
    else if (k === "tom") c.identity.personality = novo.tom;
    else if (k === "instrucoes") c.identity.instructions = novo.instrucoes;
    else if (k === "site") { c.knowledge.websiteUrl = novo.site; liga("website_lookup", !!novo.site); }
    else if (k === "avisos") c.channel.handoffNumber = novo.avisos;
    else if (k === "taxa") c.orders.deliveryFee = novo.taxa ?? c.orders.deliveryFee;
    else if (k === "preparo") c.orders.prepTime = novo.preparo ?? c.orders.prepTime;
    else if (k === "entrega") c.orders.deliveryTime = novo.entrega ?? c.orders.deliveryTime;
    else if (k === "pix") c.pix = novo.pix ?? c.pix;
    else if (k === "catalogo") liga("catalog_lookup", !!novo.catalogo);
    else if (k === "perguntas") liga("document_lookup", !!novo.perguntas);
  }
  return { ...c, capabilities: [...caps] };
}

const todos = (c: Campos) => Object.keys(c) as Campo[];

export function novaConfig(o: Cadastro, instancia = ""): AgentConfig {
  const campos = camposDoCadastro(o);
  const c = aplicarCampos(emptyConfig(), campos, todos(campos));
  c.channel.evolutionInstance = instancia;
  return c;
}

/** O que está hoje no Builder, nos mesmos campos. Arquivos não entram: não há como comparar. */
function camposDoBuilder(c: AgentConfig): Partial<Campos> {
  return {
    agente: c.identity.agentName, empresa: c.identity.clientName, segmento: c.identity.segment, objetivo: c.identity.goal,
    tom: c.identity.personality, instrucoes: c.identity.instructions, site: c.knowledge.websiteUrl, avisos: c.channel.handoffNumber,
    taxa: c.orders.deliveryFee, preparo: c.orders.prepTime, entrega: c.orders.deliveryTime, pix: c.pix,
    ...(Object.fromEntries(CAPACIDADES_DO_APP.map((id) => [`cap:${id}`, c.capabilities.includes(id)])) as Record<`cap:${string}`, boolean>),
  };
}

const ROTULOS: Record<string, string> = {
  agente: "Nome da IA", empresa: "Empresa", segmento: "Ramo", objetivo: "Objetivo", tom: "Jeito de falar", instrucoes: "Instruções e respostas",
  site: "Site", avisos: "WhatsApp da equipe", taxa: "Taxa de entrega", preparo: "Tempo de preparo", entrega: "Tempo de entrega", pix: "Pix",
  catalogo: "Catálogo em PDF", perguntas: "Perguntas frequentes (documento)",
  "cap:scheduling": "Agendamento", "cap:followup": "Follow-up", "cap:audio_transcription": "Áudio", "cap:image_understanding": "Imagens",
  "cap:order_capture": "Pedidos e orçamentos", "cap:pix_charge": "Cobrança por Pix", "cap:human_handoff": "Transferência para humano",
};

function mostrar(k: Campo, v: unknown): string {
  if (typeof v === "boolean") return v ? "Ligado" : "Desligado";
  if (k === "pix" && v) {
    const p = v as AgentConfig["pix"];
    return [PIX_KEY_TYPES.find((t) => t.id === p.keyType)?.nome, p.key, p.receiverName, p.city].filter(Boolean).join(" · ");
  }
  if (k === "catalogo" && v) return (v as { nome: string }).nome;
  return String(v ?? "").trim() || "Vazio";
}

/** Igualdade por conteúdo: o jsonb do Postgres não guarda a ordem das chaves. */
function igual(a: unknown, b: unknown): boolean {
  if (a && b && typeof a === "object" && typeof b === "object") {
    const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => igual(x[k], y[k]));
  }
  return a === b;
}

/** editado = alguém da equipe também mexeu neste campo no Builder: aplicar troca o texto da equipe. */
export type Mudanca = { campo: Campo; rotulo: string; antes: string; depois: string; editado: boolean };

/** O que o cliente mudou no app depois da última vez, e que o Builder ainda não tem. */
export function mudancas(antes: Cadastro, agora: Cadastro, atual: AgentConfig): Mudanca[] {
  const a = camposDoCadastro(antes), n = camposDoCadastro(agora), b = camposDoBuilder(atual);
  return todos(n).flatMap((k) => {
    const arquivo = k === "catalogo" || k === "perguntas";
    if (igual(a[k], n[k]) || (n[k] === null && !arquivo)) return [];
    if (!arquivo && igual(b[k], n[k])) return [];
    // campo que o app passou a definir agora (função recém-ligada): só há conflito se a equipe já tinha preenchido
    const vazio = k === "pix" ? !b.pix?.key : !b[k];
    const editado = !arquivo && !igual(b[k], a[k]) && !(a[k] === null && vazio);
    return [{ campo: k, rotulo: ROTULOS[k] ?? k, antes: mostrar(k, arquivo ? a[k] : b[k]), depois: mostrar(k, n[k]), editado }];
  });
}

/** O que o app não resolve e alguém da equipe precisa fazer. */
export function pendencias(o: Cadastro, atual: AgentConfig): string[] {
  const c = o.config;
  const abertas = c.perguntas.filter((x) => !x.r.trim()).length;
  return [
    atual.channel.evolutionInstance ? "" : "Conectar o WhatsApp do cliente (instância da Evolution)",
    atual.capabilities.includes("scheduling") && atual.scheduling.calendarId === "primary" ? "Informar a agenda Google do cliente" : "",
    c.funcoes.includes("pedidos") && !c.catalogo ? "Pedir o catálogo em PDF com os preços" : "",
    c.atende === "fora" ? "Pediu para atender só fora do expediente, e o agente ainda atende o dia todo" : "",
    abertas ? `${abertas} ${abertas === 1 ? "pergunta frequente sem resposta" : "perguntas frequentes sem resposta"}` : "",
  ].filter(Boolean);
}

/** O caminho do PDF vem do aparelho do cliente: só vale um arquivo da pasta de alguém da própria empresa. */
export function catalogoDaEmpresa(caminho: string, membros: string[]): boolean {
  const m = /^([0-9a-f-]{36})\/app\/catalogo-\d+\.pdf$/.exec(caminho);
  return !!m && membros.includes(m[1]);
}
