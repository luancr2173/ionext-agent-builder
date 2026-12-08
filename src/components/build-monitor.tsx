"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, AlertTriangle, CircleDot } from "lucide-react";
import { BUILD_STEPS } from "@/lib/steps";
import { api, cx, useToast } from "./ui";

type Log = { id: number; level: string; step: string; message: string; created_at: string };
type Build = { id: string; status: string; mode: string; version: number; error: string | null };

export function BuildMonitor({ buildId, onDone, silent }: { buildId: string; onDone?: (status: "deployed" | "error") => void; silent?: boolean }) {
  const [build, setBuild] = useState<Build | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const lastId = useRef(0);
  const finished = useRef(false);
  const toast = useToast();
  const logBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    lastId.current = 0;
    finished.current = false;
    setLogs([]);
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const tick = async () => {
      try {
        const r = await api<{ build: Build; logs: Log[] }>(`/api/builds/${buildId}?after=${lastId.current}`);
        if (!alive) return;
        setBuild(r.build);
        if (r.logs.length) {
          lastId.current = r.logs[r.logs.length - 1].id;
          setLogs((l) => [...l, ...r.logs]);
        }
        if ((r.build.status === "deployed" || r.build.status === "error") && !finished.current) {
          finished.current = true;
          if (silent) { onDone?.(r.build.status as "deployed" | "error"); return; }
          if (r.build.status === "deployed") toast({ kind: "success", title: "Seu agente foi construído e implantado com sucesso!" });
          else toast({ kind: "error", title: "Erro na implantação", body: r.build.error ?? undefined });
          onDone?.(r.build.status as "deployed" | "error");
          return;
        }
      } catch {
        /* rede instável: tenta de novo */
      }
      if (alive) timer = setTimeout(tick, 1500);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildId]);

  useEffect(() => {
    logBox.current?.scrollTo({ top: logBox.current.scrollHeight, behavior: "smooth" });
  }, [logs.length]);

  const status = build?.status ?? "queued";
  const failedStep = status === "error" ? [...logs].reverse().find((l) => l.step !== "error")?.step : null;
  const order = BUILD_STEPS.map((s) => s.id as string);
  const idx = status === "error" ? order.indexOf(failedStep ?? "preparing") : status === "awaiting_engineer" ? order.indexOf("analyzing") : order.indexOf(status);
  const currentIdx = idx >= 0 ? idx : 1;
  const awaiting = status === "awaiting_engineer";

  return (
    <div className="grid gap-5 md:grid-cols-[260px_1fr]">
      <ol className="space-y-1">
        {BUILD_STEPS.map((s, i) => {
          const done = status === "deployed" || i < currentIdx;
          const active = i === currentIdx && status !== "deployed";
          const failed = status === "error" && i === currentIdx;
          return (
            <li key={s.id} className={cx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors", active && !failed && "bg-accent-soft", failed && "bg-err/10")}>
              <span
                className={cx(
                  "grid size-5 shrink-0 place-items-center rounded-full border",
                  done ? "border-ok bg-ok/15 text-ok" : failed ? "border-err text-err" : active ? "border-accent text-accent" : "border-line-strong text-faint",
                )}
              >
                {done ? <Check className="size-3" /> : failed ? <AlertTriangle className="size-3" /> : active ? <Loader2 className="size-3 animate-spin" /> : <CircleDot className="size-2.5" />}
              </span>
              <span className={cx(done || active ? "text-fg" : "text-faint", failed && "text-err")}>{failed ? "Erro na implantação" : active && awaiting ? "Aguardando o Claude (chat)" : s.label}</span>
            </li>
          );
        })}
      </ol>
      <div className="flex min-h-72 flex-col overflow-hidden rounded-xl border hairline bg-elev">
        <div className="flex items-center justify-between border-b hairline px-4 py-2.5">
          <p className="font-mono text-xs text-faint">build {buildId.slice(0, 8)} {build ? `· v${build.version} · ${build.mode === "prompt_only" ? "atualização do prompt" : "workflow completo"}` : ""}</p>
          {status !== "deployed" && status !== "error" && <Loader2 className="size-3.5 animate-spin text-accent-2" />}
        </div>
        <div ref={logBox} className="max-h-[420px] flex-1 space-y-1.5 overflow-auto p-4 font-mono text-[12.5px] leading-relaxed">
          {!logs.length && <div className="shimmer h-4 w-2/3 rounded" />}
          {logs.map((l) => (
            <div key={l.id} className="animate-in flex gap-3">
              <span className="shrink-0 text-faint">{new Date(l.created_at).toLocaleTimeString("pt-BR")}</span>
              <span className={cx(l.level === "error" ? "text-err" : l.level === "warn" ? "text-warn" : l.step === "deployed" ? "text-ok" : "text-muted")}>{l.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
