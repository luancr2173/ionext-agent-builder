"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ReceiptText } from "lucide-react";
import type { Contrato } from "@/lib/cobranca/equipe";
import { reais } from "@/lib/cliente/config";
import { api, Button, cx, Modal, useToast } from "./ui";

const ESTADO: Record<Contrato["status"], { texto: string; cls: string }> = {
  aguardando_ativacao: { texto: "Contratou", cls: "text-accent bg-surface-2 border-line" },
  gratis: { texto: "Mês grátis", cls: "text-ok bg-ok/10 border-ok/30" },
  ativa: { texto: "Ativo", cls: "text-ok bg-ok/10 border-ok/30" },
  inadimplente: { texto: "Em atraso", cls: "text-err bg-err/10 border-err/30" },
  cancelamento_pedido: { texto: "Quer cancelar", cls: "text-warn bg-warn/10 border-warn/30" },
  cancelada: { texto: "Cancelado", cls: "text-muted bg-surface-2 border-line" },
};
const ACOES = {
  ativar: { botao: "Colocar no ar", titulo: "Colocar no ar?", texto: "Confirme que o WhatsApp do cliente está conectado e que a IA respondeu. Nos planos com fidelidade, o mês grátis começa agora; no mensal, a cobrança." },
  encerrar: { botao: "Encerrar contrato", titulo: "Encerrar o contrato?", texto: "A mensalidade é cancelada no Asaas, com as cobranças pendentes e vencidas. Isso não pode ser desfeito." },
};

/** Quem contratou pelo app, em que pé está o pagamento e o que falta a equipe fazer. */
export function Contratos() {
  const toast = useToast();
  const [lista, setLista] = useState<Contrato[]>([]);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<{ c: Contrato; acao: keyof typeof ACOES } | null>(null);
  const [cobrar, setCobrar] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const ler = useCallback(async () => {
    try { setLista((await api<{ contratos: Contrato[] }>("/api/contratos")).contratos); setErro(""); } catch (e) { setErro((e as Error).message); }
  }, []);
  useEffect(() => { ler(); }, [ler]);

  async function agir() {
    if (!aberto) return;
    setOcupado(true);
    try {
      const r = await api<{ aviso: string }>(`/api/contratos/${aberto.c.id}`, { method: "POST", json: aberto.acao === "encerrar" ? { acao: "encerrar", cobrarMulta: cobrar && aberto.c.multa > 0, multa: aberto.c.multa } : { acao: "ativar" } });
      toast({ kind: "success", title: aberto.acao === "ativar" ? "Cliente no ar" : "Contrato encerrado", body: r.aviso });
    } catch (e) { toast({ kind: "error", title: "Não deu certo", body: (e as Error).message }); }
    setAberto(null); setOcupado(false);
    await ler();
  }
  if (erro) return <p className="card mb-6 p-4 text-sm text-err">Não consegui trazer os contratos do app: {erro}</p>;
  if (!lista.length) return null;
  return (
    <section className="card mb-6 p-5" aria-label="Contratos do app">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><ReceiptText className="size-4 text-accent" />Contratos do app</h2>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {lista.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 last:pb-0">
            <div className="min-w-0 flex-1 basis-60">
              <p className="truncate text-sm font-medium">{c.empresa} <span className="font-normal text-muted">· {c.plano}, {reais(c.mensalidade)} por mês, {c.forma}</span></p>
              <p className="text-xs break-words text-muted">{c.aviso}</p>
            </div>
            <span className={cx("rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", ESTADO[c.status].cls)}>{ESTADO[c.status].texto}</span>
            {c.pode && <Button size="sm" variant={c.pode === "ativar" ? "primary" : "secondary"} onClick={() => { setCobrar(true); setAberto({ c, acao: c.pode! }); }}>{ACOES[c.pode].botao}</Button>}
            {c.agenteId && <Link href={`/agents/${c.agenteId}`} className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-2 px-3 text-[13px] font-medium hover:border-line-strong">Abrir agente</Link>}
          </li>
        ))}
      </ul>
      {aberto && (
        <Modal open onClose={() => setAberto(null)} title={ACOES[aberto.acao].titulo}>
          <p className="text-sm text-muted">{aberto.c.empresa}. {ACOES[aberto.acao].texto}</p>
          {aberto.acao === "encerrar" && aberto.c.multa > 0 && (
            <label className="mt-4 flex cursor-pointer gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} />
              <span>Cobrar a multa de {reais(aberto.c.multa)} pelo Asaas<span className="block text-xs text-muted">Vence em 7 dias. Desmarque para dispensar o cliente da multa.</span></span>
            </label>
          )}
          <div className="mt-4 flex justify-end"><Button variant="primary" loading={ocupado} onClick={agir}>{ACOES[aberto.acao].botao}</Button></div>
        </Modal>
      )}
    </section>
  );
}
