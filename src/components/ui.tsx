"use client";
import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Loader2, X, CheckCircle2, AlertTriangle, Info } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; loading?: boolean; icon?: ReactNode };

export function Button({ variant = "secondary", size = "md", loading, icon, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150 select-none disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98]",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-sm",
        variant === "primary" && "bg-accent text-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)_inset,0_6px_20px_-8px_var(--accent)] hover:brightness-110",
        variant === "secondary" && "bg-surface-2 text-fg border border-line hover:border-line-strong",
        variant === "ghost" && "text-muted hover:text-fg hover:bg-surface-2",
        variant === "danger" && "bg-err/10 text-err border border-err/30 hover:bg-err/15",
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <span className="text-[13px] font-medium text-fg">{children}</span>
      {hint && <span className="text-xs text-faint">{hint}</span>}
    </div>
  );
}

const fieldCls = "w-full rounded-lg border border-line bg-elev px-3 text-sm text-fg placeholder:text-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none focus:ring-2 focus:ring-[var(--ring)]";

export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(fieldCls, "h-9", p.className)} />;
}

export function Textarea(p: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx(fieldCls, "min-h-24 py-2 leading-relaxed", p.className)} />;
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40", checked ? "border-accent bg-accent" : "border-line-strong bg-surface-2")}
    >
      <span className={cx("inline-block size-3.5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[18px]" : "translate-x-[3px]")} />
    </button>
  );
}

const STATUS: Record<string, { label: string; cls: string; live?: boolean }> = {
  draft: { label: "Aguardando configuração", cls: "text-muted bg-surface-2 border-line" },
  building: { label: "Construindo", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  deployed: { label: "Implantado", cls: "text-ok bg-ok/10 border-ok/30" },
  inactive: { label: "Desativado", cls: "text-muted bg-surface-2 border-line" },
  error: { label: "Erro na implantação", cls: "text-err bg-err/10 border-err/30" },
  queued: { label: "Na fila", cls: "text-muted bg-surface-2 border-line", live: true },
  preparing: { label: "Preparando materiais", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  awaiting_engineer: { label: "Aguardando o Claude", cls: "text-warn bg-warn/10 border-warn/30", live: true },
  analyzing: { label: "Analisando requisitos", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  validating: { label: "Validando workflow", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  deploying: { label: "Implantando no n8n", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  pending: { label: "Aguardando upload", cls: "text-muted bg-surface-2 border-line", live: true },
  uploaded: { label: "Na fila", cls: "text-muted bg-surface-2 border-line", live: true },
  processing: { label: "Processando", cls: "text-accent-2 bg-accent-soft border-accent/30", live: true },
  ready: { label: "Pronto", cls: "text-ok bg-ok/10 border-ok/30" },
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { label: status, cls: "text-muted bg-surface-2 border-line" };
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", s.cls)}>
      <span className={cx("size-1.5 rounded-full bg-current", s.live && "pulse-dot")} />
      {label ?? s.label}
    </span>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("card", className)}>{children}</div>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-gradient">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------- toasts ---------- */
type Toast = { id: number; kind: "success" | "error" | "info"; title: string; body?: string };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.kind === "error" ? 9000 : 5500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="card animate-in pointer-events-auto flex gap-3 p-3.5">
            {t.kind === "success" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : t.kind === "error" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-err" /> : <Info className="mt-0.5 size-4 shrink-0 text-accent-2" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.title}</p>
              {t.body && <p className="mt-0.5 text-xs break-words text-muted">{t.body}</p>}
            </div>
            <button aria-label="Fechar" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} className="text-faint hover:text-fg">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Erro ${res.status}`);
  return data as T;
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card animate-in w-full max-w-md p-5" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button aria-label="Fechar" onClick={onClose} className="text-faint hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
