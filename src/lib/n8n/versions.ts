/**
 * Tipos e versões dos nós usados nos workflows gerados.
 * Centralizado aqui para alinhar com a versão do seu n8n (a mesma da Julia).
 * Alinhado em 08/12/2026 com o workflow ativo da Julia (BFpTVLg0Szg6eyiA) no seu n8n.
 * Se o n8n recusar uma versão, ajuste só este arquivo.
 */
export const NODE = {
  webhook: { type: "n8n-nodes-base.webhook", v: 2.1 },
  code: { type: "n8n-nodes-base.code", v: 2 },
  if: { type: "n8n-nodes-base.if", v: 2.3 },
  wait: { type: "n8n-nodes-base.wait", v: 1.1 },
  http: { type: "n8n-nodes-base.httpRequest", v: 4.2 },
  httpTool: { type: "n8n-nodes-base.httpRequestTool", v: 4.2 },
  postgres: { type: "n8n-nodes-base.postgres", v: 2.6 },
  postgresTool: { type: "n8n-nodes-base.postgresTool", v: 2.6 },
  convertToFile: { type: "n8n-nodes-base.convertToFile", v: 1.1 },
  schedule: { type: "n8n-nodes-base.scheduleTrigger", v: 1.4 },
  googleCalendarTool: { type: "n8n-nodes-base.googleCalendarTool", v: 1.3 },
  agent: { type: "@n8n/n8n-nodes-langchain.agent", v: 1.7 },
  chatModel: { type: "@n8n/n8n-nodes-langchain.lmChatOpenRouter", v: 1 },
  gemini: { type: "@n8n/n8n-nodes-langchain.googleGemini", v: 1.2 },
  memoryPostgres: { type: "@n8n/n8n-nodes-langchain.memoryPostgresChat", v: 1.4 },
  evolution: { type: "n8n-nodes-evolution-api.evolutionApi", v: 1 },
} as const;

export const ALLOWED_NODE_TYPES = new Set<string>(Object.values(NODE).map((n) => n.type));

/** Nós que exigem webhookId */
export const NEEDS_WEBHOOK_ID = new Set<string>([NODE.webhook.type, NODE.wait.type]);
