import { ALLOWED_NODE_TYPES, NEEDS_WEBHOOK_ID, NODE } from "./versions";
import type { N8nWorkflow } from "./types";

export type ValidationResult = { ok: boolean; errors: string[]; warnings: string[]; stats: { nodes: number; tools: number } };

/** padrões de segredo que nunca podem aparecer no JSON do workflow */
const SECRET_PATTERNS: [RegExp, string][] = [
  [/sk-[A-Za-z0-9_-]{20,}/, "chave OpenAI/Anthropic"],
  [/sk-ant-[A-Za-z0-9_-]{20,}/, "chave Anthropic"],
  [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./, "JWT (ex.: service role do Supabase)"],
  [/"apikey"\s*:\s*"[A-Za-z0-9-]{16,}"/i, "apikey em texto"],
  [/postgres(ql)?:\/\/[^"\s]*:[^"\s]*@/, "string de conexão com senha"],
  [/ghp_[A-Za-z0-9]{20,}/, "token do GitHub"],
];

export function validateWorkflow(wf: N8nWorkflow): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const names = new Set<string>();

  if (!wf.name?.trim()) errors.push("Workflow sem nome");
  if (!wf.nodes?.length) errors.push("Workflow sem nós");

  for (const n of wf.nodes) {
    if (names.has(n.name)) errors.push(`Nome de nó repetido: ${n.name}`);
    names.add(n.name);
    if (!ALLOWED_NODE_TYPES.has(n.type)) errors.push(`Tipo de nó não permitido: ${n.type} (${n.name})`);
    if (NEEDS_WEBHOOK_ID.has(n.type) && !n.webhookId) errors.push(`Nó sem webhookId: ${n.name}`);
    if (!Array.isArray(n.position) || n.position.length !== 2) errors.push(`Posição inválida: ${n.name}`);
    for (const [k, c] of Object.entries(n.credentials ?? {})) {
      if (!c?.id) errors.push(`Credencial ${k} sem id em ${n.name}`);
    }
  }

  const triggers = wf.nodes.filter((n) => n.type === NODE.webhook.type || n.type === NODE.schedule.type);
  if (!triggers.length) errors.push("Nenhum gatilho (webhook ou agendamento)");

  const incoming = new Map<string, number>();
  for (const [from, outs] of Object.entries(wf.connections)) {
    if (!names.has(from)) errors.push(`Conexão parte de nó inexistente: ${from}`);
    for (const [type, groups] of Object.entries(outs)) {
      for (const group of groups ?? []) {
        for (const c of group) {
          if (!names.has(c.node)) errors.push(`Conexão ${from} → ${c.node} aponta para nó inexistente`);
          if (c.type !== type) errors.push(`Tipo de conexão inconsistente em ${from} → ${c.node}`);
          incoming.set(c.node, (incoming.get(c.node) ?? 0) + 1);
        }
      }
    }
  }

  const agents = wf.nodes.filter((n) => n.type === NODE.agent.type);
  for (const a of agents) {
    const hasModel = Object.entries(wf.connections).some(([, o]) => (o.ai_languageModel ?? []).flat().some((c) => c.node === a.name));
    if (!hasModel) errors.push(`Agente ${a.name} sem modelo de linguagem conectado`);
  }

  // nós soltos (exceto gatilhos e sub-nós de IA, que só têm saída)
  const subTypes = new Set<string>([NODE.openAiChat.type, NODE.memoryPostgres.type, NODE.httpTool.type, NODE.postgresTool.type, NODE.googleCalendarTool.type]);
  for (const n of wf.nodes) {
    if (triggers.includes(n) || subTypes.has(n.type)) continue;
    if (!incoming.get(n.name)) warnings.push(`Nó sem entrada: ${n.name}`);
  }

  const json = JSON.stringify(wf);
  for (const [re, label] of SECRET_PATTERNS) if (re.test(json)) errors.push(`Segredo exposto no workflow: ${label}`);

  const tools = wf.nodes.filter((n) => subTypes.has(n.type) && n.type !== NODE.openAiChat.type && n.type !== NODE.memoryPostgres.type).length;
  return { ok: errors.length === 0, errors, warnings, stats: { nodes: wf.nodes.length, tools } };
}
