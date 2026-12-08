import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env";
import { selectedCapabilities, type AgentConfig } from "./agent-config";
import type { AgentPlan } from "./n8n/types";

function client() {
  const key = env.anthropicKey();
  if (!key) throw new Error("ANTHROPIC_API_KEY não configurada.");
  return new Anthropic({ apiKey: key });
}

/**
 * Referência de comportamento: como a Julia (antigo Neo) atende no WhatsApp.
 * Serve de base de estilo para todos os agentes que o Claude projeta.
 */
const JULIA_PLAYBOOK = `
Referência de qualidade: a Julia, agente da IONEXT no WhatsApp (antes chamada Neo).
- Escreve como uma pessoa no WhatsApp: mensagens curtas, separadas por linha em branco (cada bloco vira uma mensagem), no máximo 2–3 blocos por resposta.
- Uma pergunta por vez. Nada de listas longas, markdown pesado, títulos ou excesso de emojis.
- Cordial e direta; trata pelo primeiro nome quando souber.
- Consulta as tools antes de afirmar qualquer fato sobre a empresa (a Julia usa Consultar_Site antes de falar de serviços).
- Nunca inventa preço, prazo, estoque, garantia, case ou funcionalidade. Se a informação não existe nas fontes, diz que vai confirmar.
- Quando o cliente aceita receber algo ("pode mandar"), confirma e envia, sem pedir dados desnecessários (ex.: "Só um momento, já vou encaminhar aqui para você").
- Qualifica o contato com naturalidade (o que precisa, para quando, volume) e conduz para o próximo passo (orçamento, reunião, compra).
- Se perceber que do outro lado é um robô ou resposta automática, não entra em loop.
- Pede atendimento humano quando o cliente pede, reclama ou o assunto foge do escopo.
`.trim();

const planTool: Anthropic.Tool = {
  name: "entregar_plano_do_agente",
  description: "Entrega o plano final do agente: prompt de sistema, descrições das tools e mensagens de follow-up.",
  input_schema: {
    type: "object",
    properties: {
      systemPrompt: { type: "string", description: "Prompt de sistema completo do agente, em português, pronto para produção." },
      toolDescriptions: {
        type: "object",
        description: "Descrição de cada tool, no nome exato informado, dizendo QUANDO usar.",
        additionalProperties: { type: "string" },
      },
      followupMessages: { type: "array", items: { type: "string" }, description: "Mensagens de follow-up em ordem (use {nome} onde entra o primeiro nome com espaço)." },
      handoffNotice: { type: "string", description: "Texto curto do aviso enviado à equipe quando o atendimento é transferido." },
      architectureNotes: { type: "array", items: { type: "string" }, description: "Decisões de arquitetura em frases curtas, para o log." },
      warnings: { type: "array", items: { type: "string" }, description: "Lacunas ou riscos que o operador precisa saber (ex.: catálogo sem preços)." },
    },
    required: ["systemPrompt", "toolDescriptions", "followupMessages", "handoffNotice", "architectureNotes", "warnings"],
  },
};

export type PlanContext = {
  toolNames: string[];
  catalogSummary?: string;
  documentsSummary?: string;
};

export async function planAgent(config: AgentConfig, ctx: PlanContext): Promise<AgentPlan> {
  const caps = selectedCapabilities(config).map((c) => `- ${c.label}: ${c.description}`).join("\n");
  const id = config.identity;
  const user = `
Projete o agente abaixo. Ele roda no n8n como um nó AI Agent atendendo pelo WhatsApp (Evolution API).
O workflow já é montado pelo backend com os nós necessários; você define o comportamento.

## Cliente e agente
- Nome do agente: ${id.agentName}
- Empresa: ${id.clientName}
- Segmento: ${id.segment || "não informado"}
- Objetivo principal: ${id.goal || "não informado"}
- Personalidade e tom: ${id.personality || "cordial e objetivo"}
- Idioma: ${id.language}
- Instruções específicas do operador:
${id.instructions || "(nenhuma)"}

## Capacidades habilitadas
${caps || "(apenas conversa)"}

## Tools disponíveis para o agente (use exatamente estes nomes no prompt e em toolDescriptions)
${ctx.toolNames.length ? ctx.toolNames.map((t) => `- ${t}`).join("\n") : "(nenhuma tool)"}

${ctx.catalogSummary ? `## Catálogo carregado\n${ctx.catalogSummary}\n` : ""}
${ctx.documentsSummary ? `## Documentos carregados\n${ctx.documentsSummary}\n` : ""}
${config.capabilities.includes("followup") ? `## Follow-up\nEscreva ${config.followup.maxAttempts} mensagem(ns) curtas, a primeira após ${config.followup.afterHours} h sem resposta, cada uma diferente e sem pressão.` : "## Follow-up\nDesabilitado: devolva followupMessages vazio."}

Regras do prompt de sistema:
- Escreva em segunda pessoa ("Você é…"), com seções: identidade, objetivo, como conversar, uso de cada tool, regras de segurança, quando transferir (se houver).
- Seja específico para o segmento do cliente; não use texto genérico de chatbot.
- Não invente dados da empresa (endereço, horários, preços): oriente a consultar as tools.
- Não mencione nomes de tools para o cliente final.
`.trim();

  const res = await client().messages.create({
    model: env.anthropicModel(),
    max_tokens: 8000,
    system: `Você é o engenheiro de agentes de IA da IONEXT. Constrói agentes de atendimento e vendas para WhatsApp que parecem humanos e convertem.\n\n${JULIA_PLAYBOOK}`,
    tools: [planTool],
    tool_choice: { type: "tool", name: planTool.name },
    messages: [{ role: "user", content: user }],
  });
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("O Claude não devolveu o plano do agente.");
  const p = block.input as AgentPlan;
  if (!p.systemPrompt || p.systemPrompt.length < 200) throw new Error("Plano do Claude veio incompleto (prompt muito curto).");
  return {
    systemPrompt: p.systemPrompt,
    toolDescriptions: p.toolDescriptions ?? {},
    followupMessages: Array.isArray(p.followupMessages) ? p.followupMessages : [],
    handoffNotice: p.handoffNotice ?? "",
    architectureNotes: p.architectureNotes ?? [],
    warnings: p.warnings ?? [],
  };
}

export type ExtractedProduct = {
  name: string;
  description?: string;
  price?: string;
  code?: string;
  category?: string;
  attributes?: Record<string, string>;
};

const productsTool: Anthropic.Tool = {
  name: "registrar_itens",
  description: "Registra os produtos/serviços encontrados no trecho do catálogo e um resumo das informações gerais.",
  input_schema: {
    type: "object",
    properties: {
      products: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            description: { type: "string" },
            price: { type: "string", description: "Preço exatamente como aparece, com moeda. Omitir se não houver." },
            code: { type: "string", description: "SKU/código/referência" },
            category: { type: "string" },
            attributes: { type: "object", additionalProperties: { type: "string" }, description: "Sabor, tamanho, peso, cor, marca etc." },
          },
          required: ["name"],
        },
      },
      generalInfo: { type: "string", description: "Informações gerais do trecho que não são produtos (condições, frete, contato). Vazio se não houver." },
    },
    required: ["products", "generalInfo"],
  },
};

/** Extrai produtos de um trecho do catálogo (sem inventar campos) */
export async function extractCatalogItems(text: string, clientName: string) {
  const res = await client().messages.create({
    model: env.anthropicModel(),
    max_tokens: 16000,
    system: "Você extrai dados de catálogos comerciais com precisão. Registre apenas o que está escrito; não invente preços, códigos ou atributos.",
    tools: [productsTool],
    tool_choice: { type: "tool", name: productsTool.name },
    messages: [{ role: "user", content: `Catálogo de ${clientName}. Trecho:\n\n${text}` }],
  });
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") return { products: [] as ExtractedProduct[], generalInfo: "" };
  const input = block.input as { products?: ExtractedProduct[]; generalInfo?: string };
  return { products: (input.products ?? []).filter((p) => p?.name), generalInfo: input.generalInfo ?? "" };
}

/** Catálogo escaneado (sem camada de texto): o Claude lê o PDF diretamente */
export async function extractCatalogFromPdf(base64: string, clientName: string) {
  const res = await client().messages.create({
    model: env.anthropicModel(),
    max_tokens: 32000,
    system: "Você extrai dados de catálogos comerciais com precisão. Registre apenas o que está escrito; não invente preços, códigos ou atributos.",
    tools: [productsTool],
    tool_choice: { type: "tool", name: productsTool.name },
    messages: [{
      role: "user",
      content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
        { type: "text", text: `Catálogo de ${clientName}. Extraia todos os produtos/serviços.` },
      ],
    }],
  });
  const block = res.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") return { products: [] as ExtractedProduct[], generalInfo: "" };
  const input = block.input as { products?: ExtractedProduct[]; generalInfo?: string };
  return { products: (input.products ?? []).filter((p) => p?.name), generalInfo: input.generalInfo ?? "" };
}
