import "server-only";
import { env } from "../env";
import type { N8nWorkflow } from "./types";

/** Cliente da API pública oficial do n8n (/api/v1). A chave nunca sai do servidor. */
export class N8nError extends Error {
  constructor(message: string, public status: number, public body: unknown) {
    super(message);
  }
}

function base() {
  const url = env.n8nUrl();
  const key = env.n8nKey();
  if (!url || !key) throw new Error("n8n não configurado: defina N8N_API_URL e N8N_API_KEY.");
  return { url, key };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  // n8n reiniciando ("Database is not ready") ou proxy instável: tenta de novo com espera
  for (let attempt = 1; ; attempt++) {
    try {
      return await callOnce<T>(method, path, body);
    } catch (e) {
      const status = e instanceof N8nError ? e.status : 0;
      if (attempt >= 4 || ![0, 502, 503, 504].includes(status)) throw e;
      await new Promise((r) => setTimeout(r, attempt * 4000));
    }
  }
}

async function callOnce<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { url, key } = base();
  let res: Response;
  try {
    res = await fetch(`${url}/api/v1${path}`, {
      method,
      headers: { "X-N8N-API-KEY": key, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    const cause = (e as { cause?: { code?: string; message?: string } }).cause;
    throw new N8nError(
      `Não consegui alcançar o n8n em ${url} (${cause?.code ?? ""} ${cause?.message ?? (e as Error).message}). Confira se N8N_API_URL é só o endereço base, sem /api/v1 nem barra no fim, e se o n8n está no ar.`,
      0,
      null,
    );
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const msg = (data as { message?: string })?.message ?? text.slice(0, 300);
    throw new N8nError(`n8n ${method} ${path} → ${res.status}: ${msg}`, res.status, data);
  }
  return data as T;
}

export type N8nWorkflowRecord = N8nWorkflow & { id: string; active: boolean; updatedAt?: string };

export type Execution = { id: string; status: string; startedAt?: string };

export const n8n = {
  ping: () => call<{ data: unknown[] }>("GET", "/workflows?limit=1"),
  getWorkflow: (id: string) => call<N8nWorkflowRecord>("GET", `/workflows/${id}`),
  createWorkflow: (wf: N8nWorkflow) => call<N8nWorkflowRecord>("POST", "/workflows", wf),
  updateWorkflow: (id: string, wf: N8nWorkflow) => call<N8nWorkflowRecord>("PUT", `/workflows/${id}`, wf),
  activate: (id: string) => call<N8nWorkflowRecord>("POST", `/workflows/${id}/activate`),
  deactivate: (id: string) => call<N8nWorkflowRecord>("POST", `/workflows/${id}/deactivate`),
  deleteWorkflow: (id: string) => call<unknown>("DELETE", `/workflows/${id}`),
  createCredential: (name: string, type: string, data: Record<string, unknown>) =>
    call<{ id: string; name: string }>("POST", "/credentials", { name, type, data }),
  deleteCredential: (id: string) => call<unknown>("DELETE", `/credentials/${id}`),
  /** últimas execuções, da mais nova para a mais antiga (o n8n só lista as que já terminaram) */
  executions: async (workflowId: string, limit = 10) =>
    (await call<{ data: Execution[] }>("GET", `/executions?workflowId=${workflowId}&limit=${limit}`)).data,
  executionError: async (id: string) => {
    const r = await call<{ data?: { resultData?: { error?: { message?: string; node?: { name?: string } } } } }>("GET", `/executions/${id}?includeData=true`);
    const err = r.data?.resultData?.error;
    return err ? `${err.node?.name ? `nó "${err.node.name}": ` : ""}${err.message ?? "erro sem mensagem"}` : null;
  },
  editorUrl: (id: string) => `${base().url}/workflow/${id}`,
  webhookUrl: (path: string) => `${base().url}/webhook/${path}`,
};

/** Resultado da verificação: só vale execução posterior a `afterId`, para não confundir com falhas antigas. */
export function smokeResult(executions: Execution[], afterId: number): Execution | null {
  const fresh = executions.filter((e) => Number(e.id) > afterId && !["running", "new", "waiting"].includes(e.status));
  return fresh.find((e) => e.status === "success") ?? fresh[0] ?? null;
}
