import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { env } from "./env";
import { selectedCapabilities, type AgentConfig } from "./agent-config";
import type { AgentPlan } from "./n8n/types";

/**
 * O "engenheiro" pode rodar por dois caminhos:
 *  - API da Anthropic (ANTHROPIC_API_KEY), ou
 *  - OpenRouter (OPENROUTER_API_KEY), usando um modelo Claude pelo saldo do OpenRouter.
 * As duas devolvem o resultado por chamada de ferramenta forçada (JSON estruturado).
 */
type CallOpts = { system: string; user: string; pdfBase64?: string; tool: Anthropic.Tool; maxTokens: number };

async function callTool<T>(o: CallOpts): Promise<T | null> {
  const anthropicKey = env.anthropicKey();
  const openrouterKey = env.openrouterKey();
  if (anthropicKey) {
    const content: Anthropic.ContentBlockParam[] = o.pdfBase64
      ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: o.pdfBase64 } }, { type: "text", text: o.user }]
      : [{ type: "text", text: o.user }];
    const res = await new Anthropic({ apiKey: anthropicKey }).messages.create({
      model: env.anthropicModel(),
      max_tokens: o.maxTokens,
      system: o.system,
      tools: [o.tool],
      tool_choice: { type: "tool", name: o.tool.name },
      messages: [{ role: "user", content }],
    });
    const block = res.content.find((b) => b.type === "tool_use");
    return block && block.type === "tool_use" ? (block.input as T) : null;
  }
  if (openrouterKey) {
    try {
      return await callOpenRouter<T>(o, openrouterKey);
    } catch (e) {
      if ((e as { status?: number }).status === 402)
        throw new Error("Sem saldo suficiente no OpenRouter para esta etapa. Adicione créditos em openrouter.ai/settings/credits e tente de novo.");
      throw e;
    }
  }
  throw new Error("Configure ANTHROPIC_API_KEY ou OPENROUTER_API_KEY para o engenheiro de agentes.");
}

async function callOpenRouter<T>(o: CallOpts, openrouterKey: string): Promise<T | null> {
  {
    const client = new OpenAI({
      apiKey: openrouterKey,
      baseURL: "https://openrouter.ai/api/v1",
      defaultHeaders: { "HTTP-Referer": env.appUrl(), "X-Title": "IONEXT Agent Builder" },
    });
    const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = o.pdfBase64
      ? [{ type: "file", file: { filename: "catalogo.pdf", file_data: `data:application/pdf;base64,${o.pdfBase64}` } }, { type: "text", text: o.user }]
      : [{ type: "text", text: o.user }];
    const res = await client.chat.completions.create({
      model: env.openrouterModel(),
      max_tokens: o.maxTokens,
      messages: [
        { role: "system", content: o.system },
        { role: "user", content: userContent },
      ],
      tools: [{ type: "function", function: { name: o.tool.name, description: o.tool.description, parameters: o.tool.input_schema as Record<string, unknown> } }],
      tool_choice: { type: "function", function: { name: o.tool.name } },
    });
    const call = res.choices[0]?.message?.tool_calls?.[0];
    if (!call || call.type !== "function") return null;
    try {
      return JSON.parse(call.function.arguments) as T;
    } catch {
      throw new Error("O modelo devolveu um JSON inválido.");
    }
  }
}

export function engineerModel() {
  if (env.engineerMode() === "claude_chat") return "Claude do chat";
  return env.anthropicKey() ? env.anthropicModel() : env.openrouterKey() ? `${env.openrouterModel()} (OpenRouter)` : "não configurado";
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
      catalogProducts: {
        type: "array",
        description: "Só quando pedido no texto: todos os produtos do catálogo, sem inventar nada.",
        items: {
          type: "object",
          properties: {
            name: { type: "string" }, price: { type: "string", description: "Preço exatamente como aparece, com moeda e unidade. Omitir se não houver." },
            code: { type: "string" }, category: { type: "string" }, description: { type: "string" }, attributes: { type: "object", additionalProperties: { type: "string" } },
          },
          required: ["name"],
        },
      },
      warnings: { type: "array", items: { type: "string" }, description: "Lacunas ou riscos que o operador precisa saber (ex.: catálogo sem preços)." },
    },
    required: ["systemPrompt", "toolDescriptions", "followupMessages", "handoffNotice", "architectureNotes", "warnings"],
  },
};

export type PlanContext = {
  toolNames: string[];
  catalogSummary?: string;
  documentsSummary?: string;
  /** texto do catálogo quando os produtos ainda não foram separados */
  catalogText?: string;
};

export const PLAN_SYSTEM = `Você é o engenheiro de agentes de IA da IONEXT. Constrói agentes de atendimento e vendas para WhatsApp que parecem humanos e convertem.\n\n${JULIA_PLAYBOOK}`;
export const PLAN_SCHEMA = planTool.input_schema;

export function planPrompt(config: AgentConfig, ctx: PlanContext): string {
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

${ctx.toolNames.includes("Calcular_Pedido") ? `## Pedidos\nO servidor calcula preço e total; o agente nunca soma nem informa total por conta própria. No prompt, deixe claro: (1) buscar cada item em Consultar_Catalogo e usar a ref que vem no resultado, sem mostrar a ref ao cliente; (2) perguntar quantidade, variação e entrega ou retirada, uma pergunta por vez; (3) usar Calcular_Pedido e mostrar o resumo sem mudar nomes nem valores; (4) só usar Registrar_Pedido depois que o cliente responder confirmando aquele resumo ("sim", "pode confirmar"); se ele mudar qualquer coisa, calcular de novo; (5) depois de registrar, dizer que a equipe vai confirmar e combinar o pagamento; (6) só informar tempo de preparo ou de entrega quando o retorno das tools ou a mensagem do sistema trouxer, sempre como aproximado e sem mudar os números; sem isso, não prometer prazo. Se o cliente só quer o orçamento, calcular e mostrar, sem registrar.` : ""}

${ctx.toolNames.includes("Reenviar_Pix") ? `## Pix\nQuando o pedido é registrado com o valor fechado, o sistema envia o Pix copia e cola numa mensagem separada, logo depois da resposta do agente. No prompt, deixe claro: (1) o retorno de Registrar_Pedido diz se o Pix vai ser enviado, e o agente só fala do Pix se ele disser que sim; (2) nunca escrever chave Pix, código ou dados bancários, nem os que o cliente mandar; (3) pedir o comprovante por aqui, em PDF ou print, e dizer que o pedido só é confirmado depois dele; (4) quem confere o comprovante é o sistema: a mensagem chega entre colchetes com o resultado, e o agente só diz que o pedido está confirmado se ela disser CONFIRMADO; se o cliente só escrever que pagou, pedir o comprovante; (5) se o cliente pedir o Pix de novo, usar Reenviar_Pix. Isto vale no lugar de "combinar o pagamento" quando o Pix for enviado.` : ""}

${ctx.catalogText ? `## Separar os produtos do catálogo (obrigatório)\nEste agente monta pedidos e precisa de cada produto com o preço. Devolva em catalogProducts todos os produtos do texto abaixo, um por variação com preço próprio (tamanho, peso), com o nome completo e o preço exatamente como está escrito. Os trechos podem se repetir nas bordas: não duplique. Não invente nem arredonde preço; sem preço, omita o campo.\n\n<catalogo>\n${ctx.catalogText}\n</catalogo>` : ""}

Regras do prompt de sistema:
- Escreva em segunda pessoa ("Você é…"), com seções: identidade, objetivo, como conversar, uso de cada tool, regras de segurança, quando transferir (se houver).
- Seja específico para o segmento do cliente; não use texto genérico de chatbot.
- Não invente dados da empresa (endereço, horários, preços): oriente a consultar as tools.
- Não mencione nomes de tools para o cliente final.
`.trim();
  return user;
}

export async function planAgent(config: AgentConfig, ctx: PlanContext): Promise<AgentPlan> {
  const user = planPrompt(config, ctx);
  const p = await callTool<AgentPlan>({
    system: PLAN_SYSTEM,
    user,
    tool: planTool,
    maxTokens: 8000,
  });
  if (!p) throw new Error("O modelo não devolveu o plano do agente.");
  return normalizePlan(p);
}

export function normalizePlan(p: Partial<AgentPlan>): AgentPlan {
  if (!p.systemPrompt || p.systemPrompt.length < 200) throw new Error("Plano do Claude veio incompleto (prompt muito curto).");
  return {
    systemPrompt: p.systemPrompt,
    toolDescriptions: p.toolDescriptions ?? {},
    ...(Array.isArray(p.catalogProducts) ? { catalogProducts: p.catalogProducts.filter((x) => x && typeof x.name === "string" && x.name.trim()) } : {}),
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
  const input = await callTool<{ products?: ExtractedProduct[]; generalInfo?: string }>({
    system: "Você extrai dados de catálogos comerciais com precisão. Registre apenas o que está escrito; não invente preços, códigos ou atributos.",
    user: `Catálogo de ${clientName}. Trecho:\n\n${text}`,
    tool: productsTool,
    maxTokens: 16000,
  });
  if (!input) return { products: [] as ExtractedProduct[], generalInfo: "" };
  return { products: (input.products ?? []).filter((p) => p?.name), generalInfo: input.generalInfo ?? "" };
}

/** Catálogo escaneado (sem camada de texto): o Claude lê o PDF diretamente */
export async function extractCatalogFromPdf(base64: string, clientName: string) {
  const input = await callTool<{ products?: ExtractedProduct[]; generalInfo?: string }>({
    system: "Você extrai dados de catálogos comerciais com precisão. Registre apenas o que está escrito; não invente preços, códigos ou atributos.",
    user: `Catálogo de ${clientName}. Extraia todos os produtos/serviços.`,
    pdfBase64: base64,
    tool: productsTool,
    maxTokens: 32000,
  });
  if (!input) return { products: [] as ExtractedProduct[], generalInfo: "" };
  return { products: (input.products ?? []).filter((p) => p?.name), generalInfo: input.generalInfo ?? "" };
}
