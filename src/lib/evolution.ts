import "server-only";
import { env } from "./env";

type WebhookInfo = { enabled?: boolean; url?: string; webhookByEvents?: boolean; webhookBase64?: boolean; events?: string[] } | null;

async function evo<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${env.evolutionUrl()}${path}`, {
    method,
    headers: { apikey: env.evolutionKey()!, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Evolution ${method} ${path} → ${res.status}: ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

export const evolution = {
  configured: () => !!env.evolutionUrl() && !!env.evolutionKey(),
  findWebhook: (instance: string) => evo<WebhookInfo>("GET", `/webhook/find/${encodeURIComponent(instance)}`),
  setWebhook: (instance: string, url: string) =>
    evo<unknown>("POST", `/webhook/set/${encodeURIComponent(instance)}`, {
      webhook: { enabled: true, url, byEvents: false, base64: false, events: ["MESSAGES_UPSERT"] },
    }),
  connectionState: (instance: string) => evo<{ instance?: { state?: string } }>("GET", `/instance/connectionState/${encodeURIComponent(instance)}`),
};
