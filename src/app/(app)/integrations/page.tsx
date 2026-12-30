"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, PlugZap } from "lucide-react";
import { AvisoAsaas } from "@/components/aviso-asaas";
import { api, Button, Card, cx, PageHeader } from "@/components/ui";
import { CREDENTIALS, type CredentialKey } from "@/lib/agent-config";

type Res = {
  status: { supabase: boolean; claude: boolean; embeddings: boolean; n8n: boolean; evolutionUrl: boolean; evolutionWebhookSetup: boolean; credentials: Record<CredentialKey, boolean> };
  n8nCheck: { ok: boolean; message: string } | null;
  appUrl: string;
  model: string;
};

export default function IntegrationsPage() {
  const [r, setR] = useState<Res | null>(null);
  const [testing, setTesting] = useState(false);

  const load = async (test = false) => {
    setTesting(test);
    try {
      setR(await api<Res>(`/api/integrations${test ? "?test=1" : ""}`));
    } finally {
      setTesting(false);
    }
  };
  useEffect(() => {
    load(false);
  }, []);

  if (!r) return <div className="shimmer h-80 rounded-xl" />;
  const s = r.status;

  return (
    <>
      <PageHeader
        title="Integrações"
        description="O que o Agent Builder precisa para construir e implantar agentes. As chaves ficam nas variáveis de ambiente do servidor (Vercel) e nunca chegam ao navegador."
        actions={<Button icon={<PlugZap className="size-4" />} loading={testing} onClick={() => load(true)}>Testar conexão com o n8n</Button>}
      />
      {r.n8nCheck && (
        <Card className={cx("mb-6 p-4 text-sm", r.n8nCheck.ok ? "border-ok/40 text-ok" : "border-err/40 text-err")}>{r.n8nCheck.message}</Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Group title="Plataforma">
          <Item ok={s.supabase} label="Supabase" env="NEXT_PUBLIC_SUPABASE_URL · NEXT_PUBLIC_SUPABASE_ANON_KEY · SUPABASE_SERVICE_ROLE_KEY" />
          <Item ok={s.claude} label={`Engenheiro: ${r.model}`} env="OPENROUTER_API_KEY (mesmo saldo da Julia) · OPENROUTER_MODEL (opcional) — ou ANTHROPIC_API_KEY" />
          <Item ok={s.embeddings} label="Embeddings OpenAI" env="OPENAI_API_KEY — sem ela a busca usa só texto" optional />
          <Item ok label={`URL pública: ${r.appUrl}`} env="APP_URL — usada pelas tools de conhecimento no n8n" />
        </Group>
        <Group title="n8n e WhatsApp">
          <Item ok={s.n8n} label="API do n8n" env="N8N_API_URL · N8N_API_KEY (Settings → n8n API)" />
          <Item ok={s.evolutionWebhookSetup} label="Apontar o webhook da instância automaticamente" env="EVOLUTION_API_URL · EVOLUTION_API_KEY — sem elas o endereço do webhook aparece no fim da implantação para você colar na Evolution" optional />
        </Group>
        <AvisoAsaas />
        <Group title="Credenciais no n8n (ids)" className="md:col-span-2">
          <p className="mb-3 text-xs text-muted">Use as mesmas credenciais da Julia: no n8n, abra a credencial e copie o id da URL (/home/credentials/<b>ID</b>).</p>
          <div className="grid gap-x-6 md:grid-cols-2">
            {(Object.keys(CREDENTIALS) as CredentialKey[]).map((k) => (
              <Item key={k} ok={s.credentials[k]} label={CREDENTIALS[k].label} env={`${CREDENTIALS[k].env} — ${CREDENTIALS[k].help}`} optional={k === "googleCalendar" || k === "jina" || k === "gemini"} />
            ))}
          </div>
        </Group>
        <Group title="Preparação única" className="md:col-span-2">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>Rode <code className="font-mono text-fg">supabase/migrations/0001_init.sql</code> no SQL Editor do Supabase.</li>
            <li>Rode <code className="font-mono text-fg">n8n/setup.sql</code> no Postgres usado pelo n8n (tabelas de buffer e contatos).</li>
            <li>Crie seu usuário em Supabase → Authentication → Users.</li>
          </ol>
        </Group>
      </div>
    </>
  );
}

function Group({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cx("p-5", className)}>
      <p className="mb-3 text-xs font-medium tracking-wide text-faint uppercase">{title}</p>
      {children}
    </Card>
  );
}

function Item({ ok, label, env, optional }: { ok: boolean; label: string; env: string; optional?: boolean }) {
  return (
    <div className="flex gap-3 py-2">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : <CircleDashed className={cx("mt-0.5 size-4 shrink-0", optional ? "text-faint" : "text-warn")} />}
      <div className="min-w-0">
        <p className="text-sm">{label}{!ok && optional ? <span className="text-faint"> · opcional</span> : ""}</p>
        <p className="mt-0.5 font-mono text-[11px] break-words text-faint">{env}</p>
      </div>
    </div>
  );
}
