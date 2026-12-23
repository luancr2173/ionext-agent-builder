import type { AgentConfig } from "./agent-config";

export const BUILD_STEPS = [
  { id: "queued", label: "Aguardando configuração" },
  { id: "preparing", label: "Preparando materiais" },
  { id: "analyzing", label: "Analisando requisitos" },
  { id: "building", label: "Construindo agente" },
  { id: "validating", label: "Validando workflow" },
  { id: "deploying", label: "Implantando no n8n" },
  { id: "deployed", label: "Agente implantado" },
] as const;

/** Prévia da arquitetura (mesma lógica de src/lib/n8n/assemble.ts), para a tela de revisão */
export function previewArchitecture(config: AgentConfig, sources: { catalog: boolean; documents: boolean }) {
  const c = new Set(config.capabilities);
  const flow: string[] = ["Mensagem recebida (Evolution)", "Dados da mensagem", c.has("bot_guard") ? "Deve responder? (não é bot)" : "Deve responder?", "Prepara tabelas"];
  if (c.has("human_handoff")) flow.push("Atendimento pausado?");
  if (c.has("audio_transcription")) flow.push("É áudio? → Baixar, converter e transcrever");
  if (c.has("image_understanding")) flow.push("É imagem? → Baixar, converter e ler a foto");
  flow.push("Buffer + pausa de 7 s + agrupa mensagens", "Digitando… (Evolution)", `Agente ${config.identity.agentName || ""}`.trim(), "Divide resposta", "Envia resposta (Evolution)");
  const tools: string[] = [];
  if (c.has("website_lookup") && config.knowledge.websiteUrl) tools.push("Consultar_Site");
  if (c.has("catalog_lookup")) tools.push(sources.catalog ? "Consultar_Catalogo" : "Consultar_Catalogo (falta catálogo)");
  if (c.has("document_lookup")) tools.push(sources.documents ? "Consultar_Documentos" : "Consultar_Documentos (falta documento)");
  if (c.has("web_search")) tools.push("Pesquisar_Internet");
  if (c.has("scheduling")) tools.push("Verificar_Disponibilidade", "Agendar_Reuniao");
  if (c.has("order_capture") && sources.catalog) tools.push("Calcular_Pedido", "Registrar_Pedido", ...(c.has("pix_charge") ? ["Reenviar_Pix"] : []));
  if (c.has("human_handoff")) tools.push("Transferir_Para_Humano", ...(config.channel.handoffNumber ? ["Avisar_Equipe"] : []));
  if (c.has("send_media")) tools.push("Enviar_Arquivo");
  const support = ["Modelo (OpenRouter)", ...(c.has("memory") ? ["Memória da conversa (Postgres)"] : [])];
  const extra = [
    ...(c.has("order_capture") ? ["Pedido confirmado → avisa a equipe no WhatsApp"] : []),
    ...(c.has("order_capture") && c.has("pix_charge") ? ["Pedido confirmado → envia o Pix copia e cola ao cliente"] : []),
    ...(c.has("followup") ? ["Follow-up a cada hora (até " + config.followup.maxAttempts + " tentativas)"] : []),
  ];
  return { flow, tools, support, extra };
}
