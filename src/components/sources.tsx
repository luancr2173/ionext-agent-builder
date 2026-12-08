"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, UploadCloud, Trash2, RefreshCw, BookOpen } from "lucide-react";
import { api, Button, cx, StatusPill, Switch, useToast } from "./ui";
import { supabaseBrowser } from "@/lib/supabase/browser";

export type Source = { id: string; kind: string; name: string; status: string; stats: Record<string, unknown>; error: string | null };

export function useSources(agentId: string | null) {
  const [sources, setSources] = useState<Source[]>([]);
  const load = useCallback(async () => {
    if (!agentId) return;
    const r = await api<{ sources: Source[] }>(`/api/agents/${agentId}`);
    setSources(r.sources ?? []);
  }, [agentId]);
  useEffect(() => {
    load();
  }, [load]);
  const busy = sources.some((s) => ["pending", "uploaded", "processing"].includes(s.status));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [busy, load]);
  return { sources, reload: load, busy };
}

export function Uploader({
  agentId,
  kind,
  title,
  description,
  accept,
  sources,
  reload,
}: {
  agentId: string;
  kind: "catalog_pdf" | "document";
  title: string;
  description: string;
  accept: string;
  sources: Source[];
  reload: () => void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const mine = sources.filter((s) => s.kind === kind);

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    setUploading(list.map((f) => f.name));
    const sb = supabaseBrowser();
    let first = true;
    for (const file of list) {
      try {
        const r = await api<{ sourceId: string; path: string; token: string }>(`/api/agents/${agentId}/sources`, {
          method: "POST",
          json: { kind, filename: file.name, size: file.size, replace: replace && first },
        });
        first = false;
        const { error } = await sb.storage.from("knowledge").uploadToSignedUrl(r.path, r.token, file, { contentType: file.type || undefined });
        if (error) throw new Error(error.message);
        await api(`/api/sources/${r.sourceId}`, { method: "POST" });
        toast({ kind: "info", title: `${file.name} enviado`, body: "Processando: extração, estruturação e embeddings." });
      } catch (e) {
        toast({ kind: "error", title: `Falha ao enviar ${file.name}`, body: (e as Error).message });
      }
      reload();
    }
    setUploading([]);
  }

  async function remove(id: string) {
    try {
      await api(`/api/sources/${id}`, { method: "DELETE" });
      reload();
    } catch (e) {
      toast({ kind: "error", title: "Não consegui remover", body: (e as Error).message });
    }
  }

  async function retry(id: string) {
    try {
      await api(`/api/sources/${id}`, { method: "POST" });
      reload();
    } catch (e) {
      toast({ kind: "error", title: "Não consegui reprocessar", body: (e as Error).message });
    }
  }

  return (
    <div className="card p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            {kind === "catalog_pdf" ? <BookOpen className="size-4 text-accent" /> : <FileText className="size-4 text-accent" />}
            {title}
          </h3>
          <p className="mt-1 text-xs text-muted">{description}</p>
        </div>
        {mine.length > 0 && (
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted">
            Substituir atuais
            <Switch checked={replace} onChange={setReplace} label="Substituir arquivos atuais" />
          </label>
        )}
      </div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          upload(e.dataTransfer.files);
        }}
        className={cx(
          "flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center transition-all",
          drag ? "border-accent bg-accent-soft" : "border-line-strong hover:border-accent/60 hover:bg-surface-2/50",
        )}
      >
        <UploadCloud className={cx("size-6", drag ? "text-accent" : "text-faint")} />
        <span className="text-sm">{uploading.length ? `Enviando ${uploading.join(", ")}…` : "Arraste arquivos ou clique para enviar"}</span>
        <span className="text-xs text-faint">{accept.replaceAll(",", " · ")} · até 50 MB</span>
      </button>
      <input ref={input} type="file" multiple accept={accept} className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
      {mine.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border hairline">
          {mine.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
              <FileText className="size-4 shrink-0 text-faint" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{s.name}</p>
                <p className="truncate text-xs text-faint">
                  {s.status === "ready"
                    ? kind === "catalog_pdf"
                      ? `${s.stats.products ?? 0} produtos · ${s.stats.withPrice ?? 0} com preço · ${s.stats.chunks ?? 0} trechos${s.stats.embeddings ? "" : " · sem embeddings (busca por texto)"}`
                      : `${s.stats.chunks ?? 0} trechos indexados`
                    : s.status === "error"
                      ? s.error
                      : "Extraindo e indexando…"}
                </p>
              </div>
              <StatusPill status={s.status} />
              {s.status === "error" && (
                <button aria-label="Reprocessar" onClick={() => retry(s.id)} className="text-faint hover:text-fg">
                  <RefreshCw className="size-4" />
                </button>
              )}
              <button aria-label="Remover" onClick={() => remove(s.id)} className="text-faint hover:text-err">
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function UploadHint() {
  return <Button variant="ghost" size="sm" disabled>Salve a etapa 1 para enviar arquivos</Button>;
}
