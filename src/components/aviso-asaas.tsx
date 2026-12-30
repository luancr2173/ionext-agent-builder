"use client";
import { useEffect, useState } from "react";
import type { EstadoDoAviso } from "@/lib/cobranca/aviso";
import { api, Button, Card, cx, useToast } from "./ui";

type Res = EstadoDoAviso & { email: string };
const AVISO = { ligado: "Aviso de pagamento ligado", parado: "O Asaas parou de avisar. Ligue de novo.", desligado: "Aviso de pagamento desligado" };

/** Mensalidade dos clientes: a conta do Asaas, o aviso de pagamento e se a contratação está aberta. */
export function AvisoAsaas() {
  const toast = useToast();
  const [r, setR] = useState<Res | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { api<Res>("/api/integrations/asaas").then(setR, (e) => setErro((e as Error).message)); }, []);
  async function ligar() {
    setOcupado(true);
    try { setR(await api<Res>("/api/integrations/asaas", { method: "POST" })); setErro(""); toast({ kind: "success", title: "Aviso ligado no Asaas" }); } catch (e) { toast({ kind: "error", title: "Não deu certo", body: (e as Error).message }); }
    setOcupado(false);
  }
  return (
    <Card className="p-5 md:col-span-2">
      <p className="mb-3 text-xs font-medium tracking-wide text-faint uppercase">Mensalidade dos clientes (Asaas)</p>
      {erro && <p className="text-sm text-err">{erro}</p>}
      {!r && !erro && <p className="text-sm text-muted">Conferindo no Asaas…</p>}
      {r && !r.chave && <p className="text-sm text-muted">Falta a chave ASAAS_API_KEY na Vercel.</p>}
      {r?.chave && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64 space-y-1 text-sm">
            <p>{r.contaReal ? "Conta real do Asaas" : "Conta de teste do Asaas"}</p>
            <p className={cx(r.aviso === "ligado" ? "text-ok" : "text-warn")}>{AVISO[r.aviso]}</p>
            <p className="text-muted">{r.aberta ? "Contratação aberta para clientes" : "Contratação fechada para clientes"}</p>
            {r.aviso !== "ligado" && <p className="text-xs text-muted">Se o aviso falhar, o Asaas escreve para {r.email}.</p>}
          </div>
          <Button variant={r.aviso === "ligado" ? "secondary" : "primary"} loading={ocupado} onClick={ligar}>{r.aviso === "ligado" ? "Ligar de novo" : "Ligar aviso"}</Button>
        </div>
      )}
    </Card>
  );
}
