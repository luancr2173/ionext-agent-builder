import { z } from "zod";
import { parseFee } from "./orders/calc";
import { PIX_KEY_IDS, pixProblems } from "./orders/pix";

/**
 * Catálogo de capacidades. Cada item disponível tem um módulo correspondente
 * em src/lib/n8n/assemble.ts — nada aqui é decorativo. O que ainda não tem
 * implementação aparece como "em breve" e não pode ser selecionado.
 */
export type CredentialKey = "openrouter" | "gemini" | "postgres" | "evolution" | "googleCalendar" | "jina";

export const CREDENTIALS: Record<CredentialKey, { label: string; env: string; n8nType: string; help: string }> = {
  openrouter: { label: "OpenRouter (modelo de linguagem)", env: "N8N_CRED_OPENROUTER_ID", n8nType: "openRouterApi", help: "A mesma credencial OpenRouter da Julia." },
  gemini: { label: "Google Gemini (áudio e imagem)", env: "N8N_CRED_GEMINI_ID", n8nType: "googlePalmApi", help: "A mesma credencial Gemini que a Julia usa para transcrever áudios e ler fotos." },
  postgres: { label: "Postgres (memória e buffer de mensagens)", env: "N8N_CRED_POSTGRES_ID", n8nType: "postgres", help: "Banco usado pela Julia para agrupar mensagens e guardar o histórico." },
  evolution: { label: "Evolution API (WhatsApp)", env: "N8N_CRED_EVOLUTION_ID", n8nType: "evolutionApi", help: "Credencial do nó Evolution API usada pela Julia para enviar mensagens." },
  googleCalendar: { label: "Google Agenda", env: "N8N_CRED_GOOGLE_CALENDAR_ID", n8nType: "googleCalendarOAuth2Api", help: "Credencial OAuth do Google Agenda usada para marcar reuniões." },
  jina: { label: "Jina (busca na internet)", env: "N8N_CRED_JINA_ID", n8nType: "httpHeaderAuth", help: "Header Auth com Authorization: Bearer <chave Jina>." },
};

export type CapabilityId =
  | "catalog_lookup"
  | "document_lookup"
  | "website_lookup"
  | "scheduling"
  | "order_capture"
  | "pix_charge"
  | "audio_transcription"
  | "image_understanding"
  | "memory"
  | "human_handoff"
  | "followup"
  | "web_search"
  | "send_media"
  | "bot_guard"
  | "stock_lookup"
  | "database_query"
  | "crm"
  | "customer_register"
  | "external_api";

export type Capability = {
  id: CapabilityId;
  label: string;
  description: string;
  group: "conhecimento" | "atendimento" | "operacao" | "integracoes";
  available: boolean;
  requires: CredentialKey[];
  /** fontes de conhecimento necessárias */
  needsSource?: ("catalog_pdf" | "document" | "website")[];
  default?: boolean;
};

export const CAPABILITIES: Capability[] = [
  { id: "catalog_lookup", label: "Consulta de catálogo e preços", description: "Busca produtos, preços, códigos e características no catálogo PDF (RAG com embeddings).", group: "conhecimento", available: true, requires: [], needsSource: ["catalog_pdf"] },
  { id: "document_lookup", label: "Análise de documentos", description: "Responde com base em manuais, políticas e documentos enviados.", group: "conhecimento", available: true, requires: [], needsSource: ["document"] },
  { id: "website_lookup", label: "Consulta ao site", description: "Lê o site do cliente em tempo real, como a tool Consultar_Site da Julia.", group: "conhecimento", available: true, requires: [], needsSource: ["website"] },
  { id: "web_search", label: "Pesquisa na internet", description: "Pesquisa na web quando a resposta não está nas fontes do cliente.", group: "conhecimento", available: true, requires: ["jina"] },
  { id: "memory", label: "Memória de conversas", description: "Guarda o histórico de cada contato no Postgres.", group: "atendimento", available: true, requires: ["postgres"], default: true },
  { id: "audio_transcription", label: "Transcrição de áudios", description: "Transcreve áudios do WhatsApp antes de responder.", group: "atendimento", available: true, requires: ["gemini"], default: true },
  { id: "image_understanding", label: "Leitura de imagens", description: "Entende fotos, prints e comprovantes que o cliente envia, como a Julia. Nunca confirma pagamento pela foto.", group: "atendimento", available: true, requires: ["gemini"] },
  { id: "bot_guard", label: "Proteção contra robôs", description: "Ignora respostas automáticas e outros bots, como o “É bot do outro lado?” da Julia.", group: "atendimento", available: true, requires: [], default: true },
  { id: "human_handoff", label: "Transferência para humano", description: "Pausa o agente para o contato e avisa a equipe.", group: "atendimento", available: true, requires: ["postgres"] },
  { id: "followup", label: "Follow-up automático", description: "Retoma contatos que pararam de responder, com limite de tentativas.", group: "operacao", available: true, requires: ["postgres", "evolution"] },
  { id: "scheduling", label: "Agendamento de reuniões", description: "Verifica horários livres e marca eventos no Google Agenda.", group: "operacao", available: true, requires: ["googleCalendar"] },
  { id: "order_capture", label: "Pedidos e orçamentos", description: "Monta o pedido com os preços do catálogo, soma no servidor, pede a confirmação do cliente e avisa a equipe. Precisa de catálogo com preços e do WhatsApp da equipe.", group: "operacao", available: true, requires: ["evolution"], needsSource: ["catalog_pdf"] },
  { id: "pix_charge", label: "Cobrança por Pix", description: "Depois que o cliente confirma o pedido, envia o Pix copia e cola com o valor certo. O dinheiro cai direto na chave do seu cliente. O agente confere o comprovante e só então avisa a equipe que o pedido pode ser feito. Ele não consulta o banco. Precisa de Pedidos e orçamentos.", group: "operacao", available: true, requires: ["evolution", "gemini"] },
  { id: "send_media", label: "Envio de imagens e arquivos", description: "Envia imagens, PDFs e outros arquivos por URL no WhatsApp.", group: "operacao", available: true, requires: [] },
  { id: "stock_lookup", label: "Consulta de estoque", description: "Depende de uma fonte de estoque (planilha, banco ou ERP).", group: "integracoes", available: false, requires: [] },
  { id: "database_query", label: "Consulta a banco de dados", description: "Consultas somente leitura ao banco do cliente.", group: "integracoes", available: false, requires: [] },
  { id: "crm", label: "Integração com CRM", description: "Cria e atualiza leads no CRM da IONEXT.", group: "integracoes", available: false, requires: [] },
  { id: "customer_register", label: "Cadastro de clientes", description: "Cadastra contatos no sistema do cliente.", group: "integracoes", available: false, requires: [] },
  { id: "external_api", label: "APIs externas", description: "Chamadas configuráveis a APIs do cliente.", group: "integracoes", available: false, requires: [] },
];

export const CORE_REQUIREMENTS: Record<string, CredentialKey[]> = {
  whatsapp: ["openrouter", "postgres", "evolution"],
};

export const CHANNELS = [
  { id: "whatsapp", label: "WhatsApp (Evolution API)", available: true },
  { id: "website", label: "Chat no site", available: false },
  { id: "telegram", label: "Telegram", available: false },
] as const;

export const agentConfigSchema = z.object({
  identity: z.object({
    agentName: z.string().min(1, "Dê um nome ao agente").max(60),
    clientName: z.string().min(1, "Informe o cliente").max(120),
    segment: z.string().max(120).default(""),
    goal: z.string().max(600).default(""),
    personality: z.string().max(600).default(""),
    instructions: z.string().max(6000).default(""),
    language: z.string().default("pt-BR"),
  }),
  knowledge: z.object({
    websiteUrl: z.string().url().or(z.literal("")).default(""),
  }).default({ websiteUrl: "" }),
  capabilities: z.array(z.string()).default([]),
  channel: z.object({
    type: z.enum(["whatsapp"]).default("whatsapp"),
    evolutionInstance: z.string().max(120).default(""),
    handoffNumber: z.string().max(30).default(""),
    replaceWebhook: z.boolean().default(false),
  }).default({ type: "whatsapp", evolutionInstance: "", handoffNumber: "", replaceWebhook: false }),
  scheduling: z.object({
    calendarId: z.string().default("primary"),
    meetingMinutes: z.number().int().min(10).max(240).default(30),
  }).default({ calendarId: "primary", meetingMinutes: 30 }),
  orders: z.object({
    /** taxa fixa de entrega em reais; vazio = a equipe confirma */
    deliveryFee: z.string().max(20).default(""),
    /** tempos aproximados, como "30 a 40 min"; vazio = o agente não informa */
    prepTime: z.string().max(40).default(""),
    /** só o trajeto, contado depois de pronto */
    deliveryTime: z.string().max(40).default(""),
  }).default({ deliveryFee: "", prepTime: "", deliveryTime: "" }),
  pix: z.object({
    keyType: z.enum(PIX_KEY_IDS).default("cnpj"),
    key: z.string().max(100).default(""),
    receiverName: z.string().max(80).default(""),
    city: z.string().max(60).default(""),
  }).default({ keyType: "cnpj", key: "", receiverName: "", city: "" }),
  followup: z.object({
    afterHours: z.number().min(1).max(168).default(24),
    maxAttempts: z.number().int().min(1).max(5).default(2),
  }).default({ afterHours: 24, maxAttempts: 2 }),
  model: z.object({
    name: z.string().default("google/gemini-3.5-flash-lite"),
    temperature: z.number().min(0).max(1).default(0.4),
  }).default({ name: "google/gemini-3.5-flash-lite", temperature: 0.4 }),
});

export type AgentConfig = z.infer<typeof agentConfigSchema>;

export function emptyConfig(): AgentConfig {
  const c = agentConfigSchema.parse({
    identity: { agentName: "-", clientName: "-" },
    capabilities: CAPABILITIES.filter((c) => c.default).map((c) => c.id),
  });
  c.identity.agentName = "";
  c.identity.clientName = "";
  return c;
}

export function selectedCapabilities(config: AgentConfig): Capability[] {
  const set = new Set(config.capabilities);
  return CAPABILITIES.filter((c) => c.available && set.has(c.id));
}

/** O que falta para o agente poder montar pedidos e cobrar por Pix */
export function orderProblems(config: AgentConfig): string[] {
  const pix = config.capabilities.includes("pix_charge");
  if (!config.capabilities.includes("order_capture")) return pix ? ["Cobrança por Pix precisa de Pedidos e orçamentos ligado."] : [];
  return [
    config.capabilities.includes("catalog_lookup") ? "" : "Pedidos e orçamentos precisa da Consulta de catálogo ligada.",
    config.channel.handoffNumber.replace(/\D/g, "").length >= 12 ? "" : "Pedidos e orçamentos precisa do WhatsApp da equipe, com 55 e DDD.",
    parseFee(config.orders.deliveryFee) === undefined ? "Taxa de entrega: escreva só o valor, como 8,00, ou deixe vazio." : "",
    ...(pix ? pixProblems(config.pix) : []),
  ].filter(Boolean);
}

/** Credenciais do n8n que este agente precisa */
export function requiredCredentials(config: AgentConfig): CredentialKey[] {
  const req = new Set<CredentialKey>(CORE_REQUIREMENTS[config.channel.type] ?? []);
  for (const c of selectedCapabilities(config)) c.requires.forEach((r) => req.add(r));
  return [...req];
}
