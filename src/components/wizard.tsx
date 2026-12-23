"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, ArrowRight, Check, Globe, GitBranch, HardDrive, Database, Webhook, NotebookPen, MessageCircle, MessagesSquare, Send, Sparkles, Rocket, AlertTriangle, KeyRound,
} from "lucide-react";
import { CAPABILITIES, CHANNELS, CREDENTIALS, emptyConfig, orderProblems, requiredCredentials, type AgentConfig, type CredentialKey } from "@/lib/agent-config";
import { PIX_KEY_TYPES, pixCode, pixProblems, type PixKeyType } from "@/lib/orders/pix";
import { previewArchitecture } from "@/lib/steps";
import { api, Button, Card, cx, Input, Label, Switch, Textarea, useToast } from "./ui";
import { Uploader, useSources } from "./sources";
import { BuildMonitor } from "./build-monitor";

const STEPS = ["Identidade e objetivo", "Fontes de conhecimento", "Capacidades e integrações", "Canal de atendimento", "Revisão", "Construção e implantação"];

const TONES = ["Consultor comercial cordial e objetivo", "Acolhedor e paciente", "Técnico e preciso", "Descontraído e próximo", "Formal e institucional"];

type Integrations = { status: { credentials: Record<CredentialKey, boolean>; n8n: boolean; claude: boolean; embeddings: boolean; evolutionUrl: boolean; evolutionWebhookSetup: boolean } };

export function Wizard({ initial, agentId: initialId, deployed, initialStep = 0 }: { initial?: AgentConfig; agentId?: string; deployed?: boolean; initialStep?: number }) {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState(initialStep);
  const [config, setConfig] = useState<AgentConfig>(initial ?? emptyConfig());
  const [agentId, setAgentId] = useState<string | null>(initialId ?? null);
  const [saving, setSaving] = useState(false);
  const [buildId, setBuildId] = useState<string | null>(null);
  const [result, setResult] = useState<"deployed" | "error" | null>(null);
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const { sources, reload, busy } = useSources(agentId);

  useEffect(() => {
    api<Integrations>("/api/integrations").then(setIntegrations).catch(() => {});
  }, []);

  const set = <K extends keyof AgentConfig>(k: K, v: Partial<AgentConfig[K]>) => setConfig((c) => ({ ...c, [k]: { ...(c[k] as object), ...v } }));
  const hasCatalog = sources.some((s) => s.kind === "catalog_pdf" && s.status === "ready");
  const hasDocs = sources.some((s) => s.kind === "document" && s.status === "ready");

  const problems = useMemo(() => {
    const p: string[] = [];
    const caps = new Set(config.capabilities);
    if (!config.identity.agentName || !config.identity.clientName) p.push("Preencha nome do agente e do cliente.");
    if (caps.has("catalog_lookup") && !hasCatalog) p.push("Consulta de catálogo ativa sem catálogo processado.");
    if (caps.has("document_lookup") && !hasDocs) p.push("Análise de documentos ativa sem documento processado.");
    if (caps.has("website_lookup") && !config.knowledge.websiteUrl) p.push("Consulta ao site ativa sem endereço do site.");
    p.push(...orderProblems(config));
    if (!config.channel.evolutionInstance) p.push("Informe a instância da Evolution API.");
    if (busy) p.push("Aguarde o processamento dos arquivos.");
    if (integrations) {
      const st = integrations.status;
      if (!st.n8n) p.push("n8n não conectado (N8N_API_URL / N8N_API_KEY).");
      if (!st.claude) p.push("Claude não conectado (ANTHROPIC_API_KEY).");
      for (const k of requiredCredentials(config)) if (!st.credentials[k]) p.push(`Credencial do n8n faltando: ${CREDENTIALS[k].label}.`);
    }
    return p;
  }, [config, hasCatalog, hasDocs, busy, integrations]);

  async function save() {
    setSaving(true);
    try {
      if (agentId) await api(`/api/agents/${agentId}`, { method: "PATCH", json: { config } });
      else {
        const r = await api<{ id: string }>("/api/agents", { method: "POST", json: { config } });
        setAgentId(r.id);
        window.history.replaceState(null, "", `/agents/${r.id}/edit`);
      }
      return true;
    } catch (e) {
      toast({ kind: "error", title: "Não consegui salvar", body: (e as Error).message });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function next() {
    if (step === 0 && (!config.identity.agentName.trim() || !config.identity.clientName.trim())) {
      toast({ kind: "error", title: "Preencha o nome do agente e do cliente" });
      return;
    }
    if (step < 4 && !(await save())) return;
    setStep((s) => Math.min(s + 1, 5));
  }

  async function build(mode: "auto" | "full" = "auto") {
    if (!(await save())) return;
    try {
      const r = await api<{ buildId: string }>(`/api/agents/${agentId}/build`, { method: "POST", json: { mode } });
      setResult(null);
      setBuildId(r.buildId);
      setStep(5);
    } catch (e) {
      toast({ kind: "error", title: "Não foi possível iniciar a construção", body: (e as Error).message });
    }
  }

  const arch = previewArchitecture(config, { catalog: hasCatalog, documents: hasDocs });

  return (
    <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
      <ol className="flex gap-1 overflow-x-auto lg:sticky lg:top-10 lg:flex-col lg:self-start">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              disabled={i === 5 && !buildId}
              onClick={() => (i <= 4 || buildId) && agentId ? setStep(i) : i === 0 && setStep(0)}
              className={cx(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors disabled:opacity-40",
                i === step ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
              )}
            >
              <span className={cx("grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-medium", i < step ? "border-accent bg-accent text-white" : i === step ? "border-accent text-accent" : "border-line-strong text-faint")}>
                {i < step ? <Check className="size-3" /> : i + 1}
              </span>
              {s}
            </button>
          </li>
        ))}
      </ol>

      <div key={step} className="animate-in min-w-0">
        {step === 0 && (
          <Section title="Identidade e objetivo" description="Quem é o agente, para quem ele trabalha e o que precisa alcançar.">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label>Nome do agente</Label>
                <Input placeholder="Ex.: Julia, Assistente Comercial" value={config.identity.agentName} onChange={(e) => set("identity", { agentName: e.target.value })} />
              </div>
              <div>
                <Label>Cliente ou empresa</Label>
                <Input placeholder="Ex.: Loja de Suplementos" value={config.identity.clientName} onChange={(e) => set("identity", { clientName: e.target.value })} />
              </div>
              <div>
                <Label>Segmento</Label>
                <Input placeholder="Ex.: varejo de suplementos" value={config.identity.segment} onChange={(e) => set("identity", { segment: e.target.value })} />
              </div>
              <div>
                <Label>Idioma de atendimento</Label>
                <select className="h-9 w-full rounded-lg border border-line bg-elev px-3 text-sm" value={config.identity.language} onChange={(e) => set("identity", { language: e.target.value })}>
                  <option value="pt-BR">Português (Brasil)</option>
                  <option value="es">Espanhol</option>
                  <option value="en">Inglês</option>
                </select>
              </div>
            </div>
            <div className="mt-4">
              <Label hint="O que conta como sucesso">Objetivo principal</Label>
              <Textarea placeholder="Ex.: tirar dúvidas sobre produtos e preços e levar o cliente a fechar o pedido pelo WhatsApp." value={config.identity.goal} onChange={(e) => set("identity", { goal: e.target.value })} />
            </div>
            <div className="mt-4">
              <Label>Personalidade e tom</Label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {TONES.map((t) => (
                  <button key={t} type="button" onClick={() => set("identity", { personality: t })} className={cx("rounded-full border px-2.5 py-1 text-xs transition-colors", config.identity.personality === t ? "border-accent bg-accent-soft text-fg" : "border-line text-muted hover:text-fg")}>
                    {t}
                  </button>
                ))}
              </div>
              <Input value={config.identity.personality} onChange={(e) => set("identity", { personality: e.target.value })} placeholder="Ou descreva com suas palavras" />
            </div>
            <div className="mt-4">
              <Label hint="Regras do negócio, o que nunca fazer, ofertas">Instruções específicas</Label>
              <Textarea className="min-h-32" placeholder="Ex.: frete grátis acima de R$ 199; não dar desconto sem aprovação; sempre oferecer o combo do mês." value={config.identity.instructions} onChange={(e) => set("identity", { instructions: e.target.value })} />
            </div>
          </Section>
        )}

        {step === 1 && agentId && (
          <Section title="Fontes de conhecimento" description="O agente consulta essas fontes durante a conversa por busca semântica (RAG), em vez de carregar tudo no prompt.">
            <div className="grid gap-4">
              <Uploader agentId={agentId} kind="catalog_pdf" title="Catálogo comercial em PDF" description="Produtos, serviços, preços, códigos e categorias são extraídos e organizados numa base pesquisável. PDFs escaneados também funcionam." accept=".pdf" sources={sources} reload={reload} />
              <Uploader agentId={agentId} kind="document" title="Documentos adicionais" description="Manuais, políticas internas, documentação técnica e planilhas." accept=".pdf,.docx,.txt,.md,.csv,.xlsx" sources={sources} reload={reload} />
              <Card className="p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><Globe className="size-4 text-accent" />Site do cliente</h3>
                <p className="mt-1 mb-3 text-xs text-muted">Lido em tempo real pela tool Consultar_Site, igual à Julia faz com o ionext.com.br.</p>
                <Input placeholder="https://empresa.com.br" value={config.knowledge.websiteUrl} onChange={(e) => set("knowledge", { websiteUrl: e.target.value.trim() })} />
              </Card>
              <div>
                <p className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">Próximas fontes</p>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    { icon: GitBranch, label: "Repositório GitHub / GitLab", d: "URL, branch e documentação" },
                    { icon: HardDrive, label: "Google Drive", d: "Pastas e documentos" },
                    { icon: NotebookPen, label: "Notion", d: "Páginas e bases" },
                    { icon: Database, label: "Banco de dados", d: "Consultas somente leitura" },
                    { icon: Webhook, label: "APIs externas", d: "Sistemas do cliente" },
                  ].map(({ icon: Icon, label, d }) => (
                    <div key={label} className="flex items-center gap-3 rounded-xl border border-dashed hairline p-3 opacity-60">
                      <Icon className="size-4 text-faint" />
                      <div className="min-w-0">
                        <p className="truncate text-sm">{label}</p>
                        <p className="text-xs text-faint">{d} · em breve</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Section>
        )}

        {step === 2 && (
          <Section title="Capacidades e integrações" description="Cada capacidade ativa vira nós específicos no workflow. Nada além disso entra.">
            {(["conhecimento", "atendimento", "operacao", "integracoes"] as const).map((group) => (
              <div key={group} className="mb-6">
                <p className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">{{ conhecimento: "Conhecimento", atendimento: "Atendimento", operacao: "Operação", integracoes: "Integrações" }[group]}</p>
                <div className="grid gap-2 md:grid-cols-2">
                  {CAPABILITIES.filter((c) => c.group === group).map((c) => {
                    const on = config.capabilities.includes(c.id);
                    const missing = c.requires.filter((r) => integrations && !integrations.status.credentials[r]);
                    return (
                      <div key={c.id} className={cx("card flex gap-3 p-4 transition-colors", on && "border-accent/50 bg-accent-soft", !c.available && "opacity-55")}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium">{c.label}</p>
                            {!c.available && <span className="rounded-full border hairline px-1.5 text-[10px] text-faint">em breve</span>}
                          </div>
                          <p className="mt-1 text-xs text-muted">{c.description}</p>
                          {c.available && c.requires.length > 0 && (
                            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
                              <KeyRound className="size-3" />
                              {c.requires.map((r) => (
                                <span key={r} className={cx(missing.includes(r) && "text-warn")}>{CREDENTIALS[r].label.split(" (")[0]}{missing.includes(r) ? " (conectar)" : ""}</span>
                              ))}
                            </p>
                          )}
                        </div>
                        <Switch
                          checked={on}
                          disabled={!c.available}
                          label={c.label}
                          onChange={(v) => setConfig((cfg) => ({ ...cfg, capabilities: v ? [...cfg.capabilities, c.id] : cfg.capabilities.filter((x) => x !== c.id) }))}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {config.capabilities.includes("scheduling") && (
              <Card className="mb-4 grid gap-4 p-5 md:grid-cols-2">
                <div>
                  <Label hint="primary = agenda principal">ID da agenda Google</Label>
                  <Input value={config.scheduling.calendarId} onChange={(e) => set("scheduling", { calendarId: e.target.value })} />
                </div>
                <div>
                  <Label>Duração da reunião (min)</Label>
                  <Input type="number" min={10} max={240} value={config.scheduling.meetingMinutes} onChange={(e) => set("scheduling", { meetingMinutes: Number(e.target.value) || 30 })} />
                </div>
              </Card>
            )}
            {config.capabilities.includes("order_capture") && (
              <Card className="mb-4 grid gap-4 p-5 md:grid-cols-2">
                <div>
                  <Label hint="Vazio = a equipe confirma">Taxa fixa de entrega (R$)</Label>
                  <Input inputMode="decimal" placeholder="Ex.: 8,00 ou 0 para grátis" value={config.orders.deliveryFee} onChange={(e) => set("orders", { deliveryFee: e.target.value })} />
                </div>
                <div>
                  <Label hint="Vazio = não informa">Tempo de preparo</Label>
                  <Input maxLength={40} placeholder="Ex.: 30 a 40 min" value={config.orders.prepTime ?? ""} onChange={(e) => set("orders", { prepTime: e.target.value })} />
                </div>
                <div>
                  <Label hint="Só o trajeto, depois de pronto">Tempo de entrega</Label>
                  <Input maxLength={40} placeholder="Ex.: 20 a 30 min" value={config.orders.deliveryTime ?? ""} onChange={(e) => set("orders", { deliveryTime: e.target.value })} />
                </div>
                {config.capabilities.includes("pix_charge") && <p className="self-end text-xs text-muted">Sem taxa fixa, pedido para entrega não recebe Pix automático, porque o total ainda pode mudar. Retirada recebe.</p>}
              </Card>
            )}
            {config.capabilities.includes("pix_charge") && <PixCard pix={config.pix} onChange={(v) => set("pix", v)} />}
            {config.capabilities.includes("followup") && (
              <Card className="grid gap-4 p-5 md:grid-cols-2">
                <div>
                  <Label hint="Entre 9h e 19h">Retomar após (horas sem resposta)</Label>
                  <Input type="number" min={1} max={168} value={config.followup.afterHours} onChange={(e) => set("followup", { afterHours: Number(e.target.value) || 24 })} />
                </div>
                <div>
                  <Label>Máximo de tentativas</Label>
                  <Input type="number" min={1} max={5} value={config.followup.maxAttempts} onChange={(e) => set("followup", { maxAttempts: Math.min(5, Math.max(1, Number(e.target.value) || 2)) })} />
                </div>
              </Card>
            )}
          </Section>
        )}

        {step === 3 && (
          <Section title="Canal de atendimento" description="Onde o agente conversa com os clientes.">
            <div className="mb-5 grid gap-2 sm:grid-cols-3">
              {CHANNELS.map((ch) => {
                const Icon = ch.id === "whatsapp" ? MessageCircle : ch.id === "website" ? MessagesSquare : Send;
                const on = config.channel.type === ch.id;
                return (
                  <div key={ch.id} className={cx("card flex items-center gap-3 p-4", on && "border-accent/60 bg-accent-soft", !ch.available && "opacity-50")}>
                    <Icon className={cx("size-5", on ? "text-accent" : "text-faint")} />
                    <div>
                      <p className="text-sm font-medium">{ch.label}</p>
                      <p className="text-xs text-faint">{ch.available ? (on ? "Selecionado" : "Disponível") : "Em breve"}</p>
                    </div>
                  </div>
                );
              })}
            </div>
            <Card className="grid gap-4 p-5 md:grid-cols-2">
              <div>
                <Label hint="Nome da instância na Evolution">Instância da Evolution API</Label>
                <Input placeholder="ex.: loja-suplementos" value={config.channel.evolutionInstance} onChange={(e) => set("channel", { evolutionInstance: e.target.value.trim() })} />
              </div>
              <div>
                <Label hint="Recebe transferências e pedidos">WhatsApp da equipe</Label>
                <Input placeholder="5561999999999" value={config.channel.handoffNumber} onChange={(e) => set("channel", { handoffNumber: e.target.value.replace(/[^\d]/g, "") })} disabled={!config.capabilities.includes("human_handoff") && !config.capabilities.includes("order_capture")} />
              </div>
              <div>
                <Label hint="Via OpenRouter, como a Julia">Modelo de linguagem</Label>
                <select className="h-9 w-full rounded-lg border border-line bg-elev px-3 text-sm" value={config.model.name} onChange={(e) => set("model", { name: e.target.value })}>
                  {["google/gemini-3.5-flash-lite", "google/gemini-3.5-flash", "openai/gpt-5.4-mini", "anthropic/claude-haiku-5-5"].map((m) => <option key={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <Label hint={config.model.temperature.toFixed(1)}>Criatividade</Label>
                <input type="range" min={0} max={1} step={0.1} value={config.model.temperature} onChange={(e) => set("model", { temperature: Number(e.target.value) })} className="mt-2 w-full accent-[var(--accent)]" />
              </div>
            </Card>
            <label className="mt-4 flex items-start gap-3 text-sm">
              <Switch checked={config.channel.replaceWebhook} onChange={(v) => set("channel", { replaceWebhook: v })} label="Substituir o webhook atual" />
              <span>
                Substituir o webhook atual da instância
                <span className="block text-xs text-muted">Deixe desligado para o app recusar implantar numa instância que já atende outro agente, como a Julia.</span>
              </span>
            </label>
            {integrations && !integrations.status.evolutionWebhookSetup && (
              <p className="mt-3 text-xs text-muted">Sem EVOLUTION_API_KEY no servidor, o webhook da instância precisa ser apontado manualmente. O endereço aparece ao fim da implantação.</p>
            )}
          </Section>
        )}

        {step === 4 && (
          <Section title="Revisão" description="Isto é o que o Claude vai projetar e implantar no seu n8n.">
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="p-5">
                <p className="text-xs font-medium tracking-wide text-faint uppercase">Agente</p>
                <p className="mt-2 text-lg font-semibold">{config.identity.agentName}</p>
                <p className="text-sm text-muted">{config.identity.clientName}{config.identity.segment ? ` · ${config.identity.segment}` : ""}</p>
                <dl className="mt-4 space-y-2 text-sm">
                  <Row k="Objetivo" v={config.identity.goal || "—"} />
                  <Row k="Tom" v={config.identity.personality || "—"} />
                  <Row k="Canal" v={`WhatsApp · ${config.channel.evolutionInstance || "instância não informada"}`} />
                  <Row k="Modelo" v={`${config.model.name} · ${config.model.temperature}`} />
                  <Row k="Fontes" v={[hasCatalog && "catálogo", hasDocs && "documentos", config.knowledge.websiteUrl && "site"].filter(Boolean).join(", ") || "nenhuma"} />
                </dl>
              </Card>
              <Card className="p-5">
                <p className="text-xs font-medium tracking-wide text-faint uppercase">Credenciais do n8n</p>
                <ul className="mt-3 space-y-2">
                  {requiredCredentials(config).map((k) => {
                    const okCred = integrations?.status.credentials[k];
                    return (
                      <li key={k} className="flex items-center gap-2 text-sm">
                        <span className={cx("size-2 rounded-full", okCred ? "bg-ok" : "bg-warn")} />
                        <span className={okCred ? "" : "text-warn"}>{CREDENTIALS[k].label}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 text-xs text-faint">As chaves ficam no n8n e no servidor. O workflow só referencia as credenciais pelo id.</p>
              </Card>
            </div>
            <Card className="mt-4 p-5">
              <p className="mb-4 text-xs font-medium tracking-wide text-faint uppercase">Arquitetura do workflow</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {arch.flow.map((n, i) => (
                  <span key={n} className="flex items-center gap-1.5">
                    <span className={cx("rounded-md border px-2 py-1 text-xs", n.startsWith("Agente") ? "border-accent/50 bg-accent-soft text-fg" : "hairline bg-elev text-muted")}>{n}</span>
                    {i < arch.flow.length - 1 && <ArrowRight className="size-3 text-faint" />}
                  </span>
                ))}
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <Mini title="Conectados ao agente" items={arch.support} />
                <Mini title="Tools" items={arch.tools.length ? arch.tools : ["nenhuma"]} />
                <Mini title="Rotinas" items={arch.extra.length ? arch.extra : ["nenhuma"]} />
              </div>
            </Card>
            {problems.length > 0 && (
              <Card className="mt-4 border-warn/40 p-5">
                <p className="flex items-center gap-2 text-sm font-medium text-warn"><AlertTriangle className="size-4" />Resolva antes de construir</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
                {problems.some((p) => p.includes("n8n") || p.includes("Claude")) && (
                  <Link href="/integrations" className="mt-3 inline-block text-sm text-accent hover:underline">Ver integrações</Link>
                )}
              </Card>
            )}
          </Section>
        )}

        {step === 5 && buildId && (
          <Section title="Construção e implantação" description="O Claude projeta o agente, o backend monta e valida o workflow e implanta no n8n. Você pode sair desta tela: a construção continua.">
            <BuildMonitor buildId={buildId} onDone={setResult} />
            {result && (
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => router.push(`/agents/${agentId}`)}>Ver detalhes do agente</Button>
                {result === "error" && <Button onClick={() => setStep(4)}>Voltar à revisão</Button>}
                {result === "error" && <Button onClick={() => build("full")}>Tentar de novo</Button>}
              </div>
            )}
          </Section>
        )}

        {step < 5 && (
          <div className="mt-8 flex items-center justify-between border-t hairline pt-5">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              Voltar
            </Button>
            {step < 4 ? (
              <Button variant="primary" loading={saving} onClick={next}>
                Continuar <ArrowRight className="size-4" />
              </Button>
            ) : (
              <div className="flex gap-2">
                {deployed && <Button onClick={() => build("full")} disabled={problems.length > 0}>Reconstruir tudo</Button>}
                <Button variant="primary" icon={deployed ? <Sparkles className="size-4" /> : <Rocket className="size-4" />} loading={saving} disabled={problems.length > 0} onClick={() => build("auto")}>
                  {deployed ? "Aplicar alterações" : "Construir agente"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 mb-6 text-sm text-muted">{description}</p>
      {children}
    </section>
  );
}

function PixCard({ pix, onChange }: { pix: AgentConfig["pix"]; onChange: (v: Partial<AgentConfig["pix"]>) => void }) {
  const toast = useToast();
  const problems = pixProblems(pix);
  const type = PIX_KEY_TYPES.find((t) => t.id === pix.keyType)!;
  async function copyTest() {
    try {
      await navigator.clipboard.writeText(pixCode(pix, 1, "TESTE"));
      toast({ kind: "success", title: "Pix de R$ 0,01 copiado", body: "Cole no app do banco e confira o nome do recebedor. Não precisa pagar." });
    } catch {
      toast({ kind: "error", title: "Não consegui copiar o código" });
    }
  }
  return (
    <Card className="mb-4 p-5">
      <p className="mb-4 text-sm font-semibold">Pix do cliente</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Label>Tipo da chave</Label>
          <select className="h-9 w-full rounded-lg border border-line bg-elev px-3 text-sm" value={pix.keyType} onChange={(e) => onChange({ keyType: e.target.value as PixKeyType })}>
            {PIX_KEY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select>
        </div>
        <div>
          <Label>Chave Pix</Label>
          <Input autoComplete="off" placeholder={`Ex.: ${type.exemplo}`} value={pix.key} onChange={(e) => onChange({ key: e.target.value })} />
        </div>
        <div>
          <Label hint="Como aparece no banco">Nome do recebedor</Label>
          <Input maxLength={80} value={pix.receiverName} onChange={(e) => onChange({ receiverName: e.target.value })} />
        </div>
        <div>
          <Label>Cidade do recebedor</Label>
          <Input maxLength={60} value={pix.city} onChange={(e) => onChange({ city: e.target.value })} />
        </div>
      </div>
      {pix.key.trim() && problems.length > 0 && <p className="mt-3 text-xs text-warn">{problems.join(" ")}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={copyTest} disabled={problems.length > 0}>Copiar Pix de R$ 0,01 para conferir</Button>
        <p className="min-w-0 flex-1 text-xs text-muted">Cole no app do banco antes de construir: se aparecer outro nome, a chave está errada. Mudar a chave ou a taxa vale assim que você salva, sem reconstruir.</p>
      </div>
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[80px_1fr] gap-3">
      <dt className="text-faint">{k}</dt>
      <dd className="line-clamp-2 text-fg">{v}</dd>
    </div>
  );
}

function Mini({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1.5 text-xs text-faint">{title}</p>
      <ul className="space-y-1">{items.map((i) => <li key={i} className="font-mono text-xs text-muted">{i}</li>)}</ul>
    </div>
  );
}
