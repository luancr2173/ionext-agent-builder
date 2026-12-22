import { describe, expect, it } from "vitest";
import { agentConfigSchema, CAPABILITIES } from "../agent-config";
import { assembleWorkflow, JULIA_NUMBER, patchSystemPrompt } from "./assemble";
import { validateWorkflow } from "./validate";
import type { AgentPlan } from "./types";

const plan: AgentPlan = {
  systemPrompt: "Você é a assistente. Nunca invente preços. {{ isto não pode virar expressão }}",
  toolDescriptions: {},
  followupMessages: ["Oi{nome}! Conseguiu ver?", "Passando de novo{nome}."],
  handoffNotice: "Cliente pediu atendimento humano",
  architectureNotes: [],
  warnings: [],
};

const credentials = { openrouter: "1", gemini: "6", postgres: "2", evolution: "3", googleCalendar: "4", jina: "5" };

function build(capabilities: string[], extra: Record<string, unknown> = {}) {
  const config = agentConfigSchema.parse({
    identity: { agentName: "Assistente Comercial", clientName: "Loja de Suplementos" },
    knowledge: { websiteUrl: "https://loja.com.br" },
    capabilities,
    channel: { type: "whatsapp", evolutionInstance: "loja", handoffNumber: "5561999999999" },
    ...extra,
  });
  return assembleWorkflow({
    config,
    agentKey: "abc123",
    plan,
    appUrl: "https://builder.ionext.com.br",
    credentials,
    knowledgeCredentialId: "kc1",
    sources: { catalog: true, documents: true },
  });
}

describe("assembleWorkflow", () => {
  it("agente mínimo é válido e enxuto", () => {
    const wf = build([]);
    const v = validateWorkflow(wf);
    expect(v.errors).toEqual([]);
    expect(wf.nodes.some((n) => n.name === "Consultar_Catalogo")).toBe(false);
    expect(wf.nodes.some((n) => n.type.includes("scheduleTrigger"))).toBe(false);
    expect(wf.nodes.length).toBeLessThanOrEqual(15);
  });

  it("cenário loja de suplementos: catálogo + whatsapp", () => {
    const wf = build(["catalog_lookup", "memory", "audio_transcription", "bot_guard"]);
    const v = validateWorkflow(wf);
    expect(v.errors).toEqual([]);
    const tool = wf.nodes.find((n) => n.name === "Consultar_Catalogo")!;
    expect(tool.credentials?.httpHeaderAuth.id).toBe("kc1");
    expect(JSON.stringify(wf)).not.toMatch(/sk-/);
  });

  it("todas as capacidades disponíveis montam sem erro", () => {
    const all = CAPABILITIES.filter((c) => c.available).map((c) => c.id);
    const wf = build(all);
    const v = validateWorkflow(wf);
    expect(v.errors).toEqual([]);
    expect(v.warnings).toEqual([]);
    expect(wf.nodes.some((n) => n.name === "A cada hora (follow-up)")).toBe(true);
  });

  it("o prompt do Claude não abre expressões n8n", () => {
    const wf = build([]);
    const agent = wf.nodes.find((n) => n.type.endsWith(".agent"))!;
    const sys = (agent.parameters.options as { systemMessage: string }).systemMessage;
    expect(sys).not.toContain("{{ isto");
    expect(sys).toContain("{{ $now");
  });

  it("atualização leve troca só o prompt", () => {
    const wf = build(["memory"]);
    const patched = patchSystemPrompt(wf, undefined, { ...plan, systemPrompt: "Novo prompt" }, agentConfigSchema.parse({ identity: { agentName: "a", clientName: "b" } }));
    const agent = patched.nodes.find((n) => n.type.endsWith(".agent"))!;
    expect((agent.parameters.options as { systemMessage: string }).systemMessage.startsWith("=Novo prompt")).toBe(true);
    expect(patched.nodes.length).toBe(wf.nodes.length);
  });

  describe("números ignorados", () => {
    /** executa o código do nó "Dados da mensagem" como o n8n faria */
    const shouldReply = (capabilities: string[], key: Record<string, unknown>) => {
      const node = build(capabilities).nodes.find((n) => n.name === "Dados da mensagem")!;
      const body = { data: { key: { id: "ABC", fromMe: false, ...key }, message: { conversation: "Oi" } } };
      const run = new Function("$input", String(node.parameters.jsCode));
      return run({ first: () => ({ json: { body } }) })[0].json.shouldReply as boolean;
    };

    it("responde clientes e ignora a Julia em qualquer formato", () => {
      expect(shouldReply([], { remoteJid: "556185238745@s.whatsapp.net" })).toBe(true);
      expect(shouldReply([], { remoteJid: `${JULIA_NUMBER}@s.whatsapp.net` })).toBe(false);
      expect(shouldReply([], { remoteJid: `${JULIA_NUMBER}:12@s.whatsapp.net` })).toBe(false);
      expect(shouldReply([], { remoteJid: "5561998145516@s.whatsapp.net" })).toBe(false);
      expect(shouldReply([], { remoteJid: "123456789@lid", remoteJidAlt: `${JULIA_NUMBER}@s.whatsapp.net` })).toBe(false);
      expect(shouldReply([], { remoteJid: "123456789@lid" })).toBe(true);
    });

    it("ignora o número da equipe só quando ele recebe avisos", () => {
      const team = { remoteJid: "556199999999@s.whatsapp.net" };
      expect(shouldReply(["human_handoff"], team)).toBe(false);
      expect(shouldReply([], team)).toBe(true);
    });
  });

  it("falha claramente sem credencial", () => {
    const config = agentConfigSchema.parse({ identity: { agentName: "a", clientName: "b" }, capabilities: ["scheduling"], channel: { type: "whatsapp", evolutionInstance: "x" } });
    expect(() =>
      assembleWorkflow({ config, agentKey: "k", plan, appUrl: "https://a", credentials: { openrouter: "1", postgres: "2", evolution: "3" }, sources: { catalog: false, documents: false } }),
    ).toThrow(/Google Agenda/);
  });
});
