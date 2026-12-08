/**
 * Tipos e versões dos nós usados nos workflows gerados.
 * Centralizado aqui para alinhar com a versão do seu n8n (a mesma da Julia).
 * Se o n8n recusar uma versão, ajuste só este arquivo.
 */
export const NODE = {
  webhook: { type: "n8n-nodes-base.webhook", v: 2 },
  code: { type: "n8n-nodes-base.code", v: 2 },
  if: { type: "n8n-nodes-base.if", v: 2.2 },
  wait: { type: "n8n-nodes-base.wait", v: 1.1 },
  http: { type: "n8n-nodes-base.httpRequest", v: 4.2 },
  httpTool: { type: "n8n-nodes-base.httpRequestTool", v: 4.2 },
  postgres: { type: "n8n-nodes-base.postgres", v: 2.5 },
  postgresTool: { type: "n8n-nodes-base.postgresTool", v: 2.5 },
  convertToFile: { type: "n8n-nodes-base.convertToFile", v: 1.1 },
  schedule: { type: "n8n-nodes-base.scheduleTrigger", v: 1.2 },
  googleCalendarTool: { type: "n8n-nodes-base.googleCalendarTool", v: 1.3 },
  agent: { type: "@n8n/n8n-nodes-langchain.agent", v: 1.7 },
  openAiChat: { type: "@n8n/n8n-nodes-langchain.lmChatOpenAi", v: 1.2 },
  openAi: { type: "@n8n/n8n-nodes-langchain.openAi", v: 1.8 },
  memoryPostgres: { type: "@n8n/n8n-nodes-langchain.memoryPostgresChat", v: 1.3 },
} as const;

export const ALLOWED_NODE_TYPES = new Set<string>(Object.values(NODE).map((n) => n.type));

/** Nós que exigem webhookId */
export const NEEDS_WEBHOOK_ID = new Set<string>([NODE.webhook.type, NODE.wait.type]);
