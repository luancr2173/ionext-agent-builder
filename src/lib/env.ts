import "server-only";
import { CREDENTIALS, type CredentialKey } from "./agent-config";

function opt(name: string) {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export function required(name: string): string {
  const v = opt(name);
  if (!v) throw new Error(`Variável de ambiente ausente: ${name}`);
  return v;
}

export const env = {
  appUrl: () => (opt("APP_URL") ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")).replace(/\/$/, ""),
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnon: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseService: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  anthropicKey: () => opt("ANTHROPIC_API_KEY"),
  anthropicModel: () => opt("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5",
  openrouterKey: () => opt("OPENROUTER_API_KEY"),
  /** claude_chat: o plano é feito pelo Claude no chat (assinatura), sem API paga */
  engineerMode: (): "api" | "claude_chat" =>
    opt("ENGINEER_MODE") === "claude_chat" || (!opt("ANTHROPIC_API_KEY") && !opt("OPENROUTER_API_KEY")) ? "claude_chat" : "api",
  openrouterModel: () => opt("OPENROUTER_MODEL") ?? "anthropic/claude-sonnet-4.6",
  openaiKey: () => opt("OPENAI_API_KEY"),
  embeddingModel: () => opt("OPENAI_EMBEDDING_MODEL") ?? "text-embedding-3-small",
  n8nUrl: () => opt("N8N_API_URL")?.replace(/\/$/, ""),
  n8nKey: () => opt("N8N_API_KEY"),
  n8nErrorWorkflowId: () => opt("N8N_ERROR_WORKFLOW_ID"),
  /** números que os agentes ignoram, separados por vírgula (padrão: o da Julia) */
  ignoredNumbers: () => opt("IGNORED_NUMBERS")?.split(",").map((n) => n.trim()).filter(Boolean),
  evolutionUrl: () => opt("EVOLUTION_API_URL")?.replace(/\/$/, ""),
  evolutionKey: () => opt("EVOLUTION_API_KEY"),
  /** Asaas: com as duas, a contratação abre no app do cliente */
  asaasUrl: () => (opt("ASAAS_API_URL") ?? "https://api-sandbox.asaas.com/v3").replace(/\/$/, ""),
  asaasKey: () => opt("ASAAS_API_KEY"),
  asaasWebhookToken: () => opt("ASAAS_WEBHOOK_TOKEN"),
  contratacaoAberta: () => !!opt("ASAAS_API_KEY") && !!opt("ASAAS_WEBHOOK_TOKEN"),
  credentialId: (k: CredentialKey) => opt(CREDENTIALS[k].env),
};

/** Status de tudo que precisa estar conectado, sem expor valores */
export function integrationStatus() {
  return {
    supabase: !!opt("NEXT_PUBLIC_SUPABASE_URL") && !!opt("SUPABASE_SERVICE_ROLE_KEY"),
    claude: true,
    embeddings: !!env.openaiKey(),
    n8n: !!env.n8nUrl() && !!env.n8nKey(),
    evolutionWebhookSetup: !!env.evolutionUrl() && !!env.evolutionKey(),
    evolutionUrl: !!env.evolutionUrl(),
    credentials: Object.fromEntries(
      (Object.keys(CREDENTIALS) as CredentialKey[]).map((k) => [k, !!env.credentialId(k)]),
    ) as Record<CredentialKey, boolean>,
  };
}
