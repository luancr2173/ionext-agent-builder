export type N8nNode = {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  credentials?: Record<string, { id: string; name: string }>;
  webhookId?: string;
  retryOnFail?: boolean;
  maxTries?: number;
  waitBetweenTries?: number;
  onError?: "stopWorkflow" | "continueRegularOutput" | "continueErrorOutput";
  alwaysOutputData?: boolean;
  executeOnce?: boolean;
  notes?: string;
};

export type ConnectionType = "main" | "ai_languageModel" | "ai_memory" | "ai_tool";

export type N8nConnections = Record<
  string,
  Partial<Record<ConnectionType, { node: string; type: ConnectionType; index: number }[][]>>
>;

export type N8nWorkflow = {
  name: string;
  nodes: N8nNode[];
  connections: N8nConnections;
  settings: Record<string, unknown>;
};

/** Plano produzido pelo Claude (engenheiro do agente) */
export type AgentPlan = {
  /** produtos lidos do catálogo pelo Claude do chat, quando o agente monta pedidos */
  catalogProducts?: { name: string; price?: string; code?: string; category?: string; description?: string; attributes?: Record<string, string> }[];
  systemPrompt: string;
  toolDescriptions: Partial<Record<string, string>>;
  followupMessages: string[];
  handoffNotice: string;
  architectureNotes: string[];
  warnings: string[];
};
