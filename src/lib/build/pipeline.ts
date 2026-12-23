import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { supabaseAdmin } from "../supabase/server";
import { env } from "../env";
import { agentConfigSchema, CREDENTIALS, orderProblems, requiredCredentials, type AgentConfig, type CredentialKey } from "../agent-config";
import { engineerModel, normalizePlan, planAgent, planPrompt, PLAN_SCHEMA, PLAN_SYSTEM } from "../claude";
import { assembleWorkflow, patchSystemPrompt } from "../n8n/assemble";
import { validateWorkflow } from "../n8n/validate";
import { n8n, N8nError, smokeResult, type Execution } from "../n8n/client";
import type { AgentPlan, N8nWorkflow } from "../n8n/types";
import { evolution } from "../evolution";
import { SMOKE_PREFIX } from "../n8n/assemble";
import { saveCatalogProducts } from "../knowledge/process";


export const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

export function hashes(config: AgentConfig, sourceKinds: string[]) {
  return {
    structure: sha({
      c: [...config.capabilities].sort(),
      ch: config.channel,
      w: config.knowledge.websiteUrl,
      s: config.scheduling,
      f: config.followup,
      k: [...new Set(sourceKinds)].sort(),
    }),
    prompt: sha({ i: config.identity, m: config.model }),
  };
}

type Db = ReturnType<typeof supabaseAdmin>;

function logger(db: Db, buildId: string) {
  return async (step: string, message: string, level: "info" | "warn" | "error" = "info", data?: unknown) => {
    await db.from("build_logs").insert({ build_id: buildId, step, message, level, data: data ?? null });
  };
}

export async function runBuild(buildId: string) {
  const db = supabaseAdmin();
  const log = logger(db, buildId);
  const setStatus = (status: string) => db.from("builds").update({ status }).eq("id", buildId);

  const { data: build } = await db.from("builds").select("*").eq("id", buildId).single();
  if (!build) return;
  const { data: agent } = await db.from("agents").select("*").eq("id", build.agent_id).single();
  if (!agent) return;

  try {
    // 1. Preparando materiais
    await setStatus("preparing");
    const config = agentConfigSchema.parse(agent.config);
    const { data: sources } = await db.from("knowledge_sources").select("id, kind, name, status, stats").eq("agent_id", agent.id);
    const list = sources ?? [];
    const busy = list.filter((s) => s.status === "processing" || s.status === "pending" || s.status === "uploaded");
    if (busy.length) throw new Error(`Aguarde o processamento de: ${busy.map((s) => s.name).join(", ")}`);
    const failed = list.filter((s) => s.status === "error");
    if (failed.length) await log("preparing", `Fontes com erro serão ignoradas: ${failed.map((s) => s.name).join(", ")}`, "warn");
    const ready = list.filter((s) => s.status === "ready");
    const catalog = ready.filter((s) => s.kind === "catalog_pdf");
    const docs = ready.filter((s) => s.kind === "document");

    if (config.capabilities.includes("catalog_lookup") && !catalog.length) throw new Error("Consulta de catálogo está ativa, mas nenhum catálogo PDF foi processado.");
    if (config.capabilities.includes("document_lookup") && !docs.length) throw new Error("Análise de documentos está ativa, mas nenhum documento foi processado.");
    if (config.capabilities.includes("website_lookup") && !config.knowledge.websiteUrl) throw new Error("Consulta ao site está ativa, mas o endereço do site não foi informado.");

    const orders = orderProblems(config);
    if (orders.length) throw new Error(orders.join(" "));

    const missing = requiredCredentials(config).filter((k) => !env.credentialId(k));
    if (missing.length) throw new Error(`Conecte no n8n e informe o id das credenciais: ${missing.map((k) => `${CREDENTIALS[k].label} (${CREDENTIALS[k].env})`).join("; ")}`);
    if (!env.n8nUrl() || !env.n8nKey()) throw new Error("Defina N8N_API_URL e N8N_API_KEY.");
    // Verificações antes de gastar qualquer etapa
    await n8n.ping();
    await log("preparing", "n8n respondeu: conexão e chave da API ok.");
    if (evolution.configured()) {
      const st = await evolution.connectionState(config.channel.evolutionInstance).catch((e) => { throw new Error(`Instância "${config.channel.evolutionInstance}" não encontrada na Evolution: ${(e as Error).message}`); });
      if (st?.instance?.state !== "open") throw new Error(`A instância "${config.channel.evolutionInstance}" não está conectada ao WhatsApp (estado: ${st?.instance?.state ?? "desconhecido"}). Conecte o QR code na Evolution e tente de novo.`);
      await log("preparing", `Instância "${config.channel.evolutionInstance}" conectada ao WhatsApp.`);
    }
    if (env.openrouterKey()) {
      const r = await fetch("https://openrouter.ai/api/v1/credits", { headers: { Authorization: `Bearer ${env.openrouterKey()}` } }).catch(() => null);
      const c = r?.ok ? ((await r.json()) as { data?: { total_credits?: number; total_usage?: number } }).data : null;
      if (c && typeof c.total_credits === "number" && typeof c.total_usage === "number") {
        const left = c.total_credits - c.total_usage;
        if (left < 1) await log("preparing", `Saldo do OpenRouter baixo (US$ ${left.toFixed(2)}). O agente usa o OpenRouter para responder: sem saldo, ele manda a mensagem de contingência.`, "warn");
      }
    }
    await log("preparing", `Materiais prontos: ${catalog.length} catálogo(s), ${docs.length} documento(s).`);

    const h = hashes(config, ready.map((s) => s.kind));
    let mode: "full" | "prompt_only" = build.mode;
    let current: N8nWorkflow | null = null;
    if (mode === "prompt_only") {
      if (!agent.n8n_workflow_id) mode = "full";
      else {
        const rec = await n8n.getWorkflow(agent.n8n_workflow_id);
        current = { name: rec.name, nodes: rec.nodes, connections: rec.connections, settings: rec.settings ?? {} };
      }
    }
    if (mode !== build.mode) await db.from("builds").update({ mode }).eq("id", buildId);

    // 2. Analisando requisitos (Claude)
    await setStatus("analyzing");
    const productStats = catalog.reduce((a, s) => ({ products: a.products + ((s.stats as { products?: number })?.products ?? 0), withPrice: a.withPrice + ((s.stats as { withPrice?: number })?.withPrice ?? 0) }), { products: 0, withPrice: 0 });
    // No modo Claude do chat o catálogo vem em trechos. Para montar pedidos, o plano também separa os produtos.
    const wantsProducts = config.capabilities.includes("order_capture");
    let catalogText: string | undefined;
    if (wantsProducts) {
      if (catalog.length > 1) throw new Error("Para montar pedidos, deixe um catálogo só, com todos os produtos e preços.");
      const { data: found, error: anyError } = await db.from("knowledge_items").select("id").eq("agent_id", agent.id).eq("kind", "product").in("source_id", catalog.map((s) => s.id)).limit(1);
      if (anyError) throw new Error(`Não consegui ler o catálogo: ${anyError.message}`);
      if (!found.length) {
        const { data: chunks } = await db.from("knowledge_items").select("content").eq("agent_id", agent.id).eq("kind", "chunk").in("source_id", catalog.map((s) => s.id)).order("created_at").limit(1000);
        catalogText = (chunks ?? []).map((c) => c.content).join("\n---\n");
        if (catalogText.length > 200_000) throw new Error("O catálogo é grande demais para montar pedidos. Envie um PDF só com os produtos e preços.");
      }
    }
    let catalogSummary: string | undefined;
    if (catalog.length) {
      const { data: sample } = await db.from("knowledge_items").select("title, data").eq("agent_id", agent.id).eq("kind", "product").limit(40);
      const cats = [...new Set((sample ?? []).map((s) => (s.data as { category?: string })?.category).filter(Boolean))].slice(0, 15);
      catalogSummary = `${productStats.products} produtos (${productStats.withPrice} com preço). Categorias: ${cats.join(", ") || "não identificadas"}. Exemplos: ${(sample ?? []).slice(0, 12).map((s) => s.title).join("; ")}.`;
    }
    if (wantsProducts && !catalogText && productStats.withPrice < productStats.products)
      await log("analyzing", `${productStats.products - productStats.withPrice} de ${productStats.products} produtos estão sem preço no catálogo: nos pedidos, eles entram como "preço a confirmar".`, "warn");
    const toolNames = toolNamesFor(config, { catalog: catalog.length > 0, documents: docs.length > 0 });
    const planCtx = { toolNames, catalogSummary, documentsSummary: docs.length ? docs.map((d) => d.name).join(", ") : undefined, catalogText };
    let plan: AgentPlan;
    // um plano reaproveitado não pode trazer preços de um catálogo antigo
    const catalogHash = catalogText ? sha(catalogText) : undefined;
    const planIsCurrent = !catalogHash || (build.plan_request as { catalogHash?: string } | null)?.catalogHash === catalogHash;
    if (build.plan && planIsCurrent) {
      plan = normalizePlan(build.plan as Partial<AgentPlan>);
      await log("analyzing", "Plano recebido do Claude (chat). Continuando a construção.");
    } else if (env.engineerMode() === "claude_chat") {
      // Modo assinatura: o pedido fica salvo e o Claude do chat escreve o plano em builds.plan.
      await db.from("builds").update({
        status: "awaiting_engineer",
        plan: null,
        plan_request: { configHash: sha(config), catalogHash, system: PLAN_SYSTEM, user: planPrompt(config, planCtx), schema: PLAN_SCHEMA, toolNames, agentName: config.identity.agentName, clientName: config.identity.clientName },
      }).eq("id", buildId);
      await log("analyzing", "Aguardando o Claude: no chat do Claude, peça “constrói os agentes pendentes do Agent Builder”. A construção continua sozinha quando o plano chegar.", "warn");
      return;
    } else {
      await log("analyzing", `Claude projetando o agente (${engineerModel()})…`, "info", { toolNames });
      plan = await planAgent(config, planCtx);
    }
    if (catalogText) {
      if (!plan.catalogProducts?.length) {
        await db.from("builds").update({ plan: null }).eq("id", buildId);
        throw new Error("O plano veio sem os produtos do catálogo, e o agente precisa deles para montar pedidos. Clique em Tentar de novo.");
      }
      const saved = await saveCatalogProducts(db, agent.id, catalog[0].id, plan.catalogProducts);
      await db.from("knowledge_sources").update({ stats: { ...(catalog[0].stats as object), ...saved } }).eq("id", catalog[0].id);
      await log("analyzing", `${saved.products} produtos separados do catálogo, ${saved.withPrice} com preço.${saved.withPrice < saved.products ? " Os sem preço entram nos pedidos como \"preço a confirmar\"." : ""}`, saved.withPrice < saved.products ? "warn" : "info");
    }
    for (const n of plan.architectureNotes) await log("analyzing", n);
    for (const w of plan.warnings) await log("analyzing", w, "warn");
    await db.from("builds").update({ plan }).eq("id", buildId);

    // 3. Construindo
    await setStatus("building");
    let workflow: N8nWorkflow;
    if (mode === "prompt_only" && current) {
      workflow = patchSystemPrompt(current, undefined, plan, config);
      await log("building", "Mudança só de comportamento: atualizando o prompt do agente sem reconstruir o workflow.");
    } else {
      let knowledgeCredentialId: string | undefined = agent.n8n_credential_id ?? undefined;
      const needsKnowledge = toolNames.includes("Consultar_Catalogo") || toolNames.includes("Consultar_Documentos");
      if (needsKnowledge && !knowledgeCredentialId) {
        const token = randomBytes(32).toString("base64url");
        const cred = await n8n.createCredential(`IONEXT conhecimento ${agent.agent_key}`, "httpHeaderAuth", { name: "x-agent-token", value: token });
        knowledgeCredentialId = cred.id;
        await db.from("agents").update({ n8n_credential_id: cred.id, search_token_hash: sha(token) }).eq("id", agent.id);
        await log("building", "Credencial de acesso à base de conhecimento criada no n8n (o token não fica no workflow).");
      }
      const creds: Partial<Record<CredentialKey, string>> = {};
      (Object.keys(CREDENTIALS) as CredentialKey[]).forEach((k) => {
        const id = env.credentialId(k);
        if (id) creds[k] = id;
      });
      workflow = assembleWorkflow({
        config,
        agentKey: agent.agent_key,
        plan,
        appUrl: env.appUrl(),
        credentials: creds,
        knowledgeCredentialId,
        sources: { catalog: catalog.length > 0, documents: docs.length > 0 },
        errorWorkflowId: env.n8nErrorWorkflowId(),
        ignoredNumbers: env.ignoredNumbers(),
      });
      await log("building", `O agente ignora mensagens da Julia${(config.capabilities.includes("human_handoff") || config.capabilities.includes("order_capture")) && config.channel.handoffNumber ? ` e do número da equipe (${config.channel.handoffNumber}). Para testar, use outro número` : ""}.`);
      await log("building", `Workflow montado com ${workflow.nodes.length} nós: ${workflow.nodes.map((n) => n.name).join(", ")}.`);
    }

    // 4. Validando
    await setStatus("validating");
    const v = validateWorkflow(workflow);
    for (const w of v.warnings) await log("validating", w, "warn");
    if (!v.ok) throw new Error(`Workflow inválido: ${v.errors.join("; ")}`);
    await log("validating", `Estrutura válida: ${v.stats.nodes} nós, ${v.stats.tools} tools, nenhum segredo exposto.`);
    const { data: prev } = await db.from("builds").select("version").eq("agent_id", agent.id).not("workflow", "is", null).order("version", { ascending: false }).limit(1);
    const version = (prev?.[0]?.version ?? 0) + 1;
    await db.from("builds").update({ workflow, version }).eq("id", buildId);

    // 5. Implantando
    await setStatus("deploying");
    let workflowId = agent.n8n_workflow_id as string | null;
    if (workflowId) {
      try {
        await n8n.updateWorkflow(workflowId, workflow);
        await log("deploying", `Workflow ${workflowId} atualizado no n8n (versão ${version}).`);
      } catch (e) {
        if (e instanceof N8nError && e.status === 404) {
          workflowId = null;
          await log("deploying", "O workflow anterior não existe mais no n8n; criando um novo.", "warn");
        } else throw e;
      }
    }
    if (!workflowId) {
      const created = await n8n.createWorkflow(workflow);
      workflowId = created.id;
      await log("deploying", `Workflow criado no n8n (id ${workflowId}).`);
    }
    await db.from("agents").update({ n8n_workflow_id: workflowId }).eq("id", agent.id);

    const shouldBeActive = ["draft", "error", "building"].includes(agent.status) || agent.active; // "building": primeira construção
    if (shouldBeActive) {
      await n8n.activate(workflowId);
      await log("deploying", "Workflow ativado no n8n.");
    }
    const webhookUrl = n8n.webhookUrl(`ionext/${agent.agent_key}`);

    // Teste de fumaça: manda uma mensagem de verificação (ignorada pelo agente) e confere a execução no n8n
    if (shouldBeActive) {
      const before = Number((await n8n.executions(workflowId, 1))[0]?.id ?? 0);
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "messages.upsert", instance: config.channel.evolutionInstance, data: { key: { remoteJid: "0@s.whatsapp.net", fromMe: false, id: `${SMOKE_PREFIX}${Date.now()}` }, pushName: "Agent Builder", message: { conversation: "verificação" } } }),
      }).then((r) => { if (!r.ok) throw new Error(`O webhook do agente não respondeu (${r.status}).`); });
      let exec: Execution | null = null;
      for (let i = 0; i < 12 && !exec; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        exec = smokeResult(await n8n.executions(workflowId), before);
      }
      if (!exec) throw new Error("O n8n não registrou a execução de verificação. Confira se o workflow está ativo.");
      if (exec.status !== "success") {
        const why = await n8n.executionError(exec.id).catch(() => null);
        throw new Error(`A verificação no n8n falhou (${exec.status})${why ? `: ${why}` : ""}.`);
      }
      await log("deploying", "Verificação ok: o n8n recebeu a mensagem de teste e o banco do agente está pronto.");
    }

    if (evolution.configured()) {
      const instance = config.channel.evolutionInstance;
      const current = await evolution.findWebhook(instance).catch(() => null);
      const currentUrl = current?.url ?? "";
      const ours = currentUrl === webhookUrl;
      const otherAgent = currentUrl && !ours && current?.enabled !== false;
      if (otherAgent && !config.channel.replaceWebhook) {
        throw new Error(`A instância "${instance}" já envia mensagens para outro workflow (${currentUrl}). Para não desligar outro agente (como a Julia), use outra instância ou marque "Substituir o webhook atual" no canal.`);
      }
      await evolution.setWebhook(instance, webhookUrl);
      const check = await evolution.findWebhook(instance);
      if (check?.url !== webhookUrl || check?.webhookByEvents || check?.enabled === false)
        throw new Error(`O webhook da instância "${instance}" não ficou como esperado (url: ${check?.url}, por eventos: ${check?.webhookByEvents}). Ajuste na Evolution: URL ${webhookUrl}, "Webhook by Events" desligado.`);
      await log("deploying", `Webhook da instância "${instance}" apontado para o agente e conferido${otherAgent ? ` (substituiu ${currentUrl})` : ""}.`, otherAgent ? "warn" : "info");
    } else {
      await log("deploying", `Configure na Evolution, instância "${config.channel.evolutionInstance}": Events → Webhook → URL ${webhookUrl}, Enabled ligado, "Webhook by Events" e "Base64" desligados, evento MESSAGES_UPSERT.`, "warn");
    }

    await db.from("agents").update({
      status: shouldBeActive ? "deployed" : "inactive",
      active: shouldBeActive,
      webhook_url: webhookUrl,
      structure_hash: h.structure,
      prompt_hash: h.prompt,
      updated_at: new Date().toISOString(),
    }).eq("id", agent.id);
    await db.from("builds").update({ status: "deployed", finished_at: new Date().toISOString() }).eq("id", buildId);
    await log("deployed", "Seu agente foi construído e implantado com sucesso!");
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    await log("error", msg, "error", e instanceof N8nError ? e.body : undefined);
    await db.from("builds").update({ status: "error", error: msg, finished_at: new Date().toISOString() }).eq("id", buildId);
    await db.from("agents").update({ status: agent.n8n_workflow_id && agent.status !== "building" ? agent.status : "error", updated_at: new Date().toISOString() }).eq("id", agent.id);
  }
}

export function toolNamesFor(config: AgentConfig, sources: { catalog: boolean; documents: boolean }) {
  const c = new Set(config.capabilities);
  const t: string[] = [];
  if (c.has("website_lookup") && config.knowledge.websiteUrl) t.push("Consultar_Site");
  if (c.has("catalog_lookup") && sources.catalog) t.push("Consultar_Catalogo");
  if (c.has("document_lookup") && sources.documents) t.push("Consultar_Documentos");
  if (c.has("web_search")) t.push("Pesquisar_Internet");
  if (c.has("scheduling")) t.push("Verificar_Disponibilidade", "Agendar_Reuniao");
  if (c.has("order_capture") && c.has("catalog_lookup") && sources.catalog) t.push("Calcular_Pedido", "Registrar_Pedido", ...(c.has("pix_charge") ? ["Reenviar_Pix"] : []));
  if (c.has("human_handoff")) t.push("Transferir_Para_Humano", ...(config.channel.handoffNumber ? ["Avisar_Equipe"] : []));
  if (c.has("send_media")) t.push("Enviar_Arquivo");
  return t;
}
