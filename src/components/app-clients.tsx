"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import type { ClienteDoApp } from "@/lib/cliente/importar";
import { api, Button, cx, Modal, useToast } from "./ui";

const ESTADO: Record<ClienteDoApp["situacao"], { texto: string; cls: string }> = {
  preenchendo: { texto: "Preenchendo no app", cls: "text-muted bg-surface-2 border-line" },
  fila: { texto: "Na fila", cls: "text-muted bg-surface-2 border-line" },
  em_dia: { texto: "No Builder", cls: "text-ok bg-ok/10 border-ok/30" },
  mudou: { texto: "Mudou o cadastro", cls: "text-warn bg-warn/10 border-warn/30" },
  removido: { texto: "Excluído do Builder", cls: "text-muted bg-surface-2 border-line" },
  outra_pessoa: { texto: "Com outra pessoa da equipe", cls: "text-muted bg-surface-2 border-line" },
  erro: { texto: "Não veio", cls: "text-err bg-err/10 border-err/30" },
};

/** Cadastros do app do cliente. Abrir a lista já traz os que ficaram prontos. */
export function AppClients({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const [clientes, setClientes] = useState<ClienteDoApp[]>([]);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<ClienteDoApp | null>(null);
  const [ocupado, setOcupado] = useState("");
  const iniciado = useRef(false);

  const sincronizar = useCallback(async () => {
    try {
      const r = await api<{ clientes: ClienteDoApp[]; trazidos: number }>("/api/app-clients", { method: "POST" });
      setClientes(r.clientes);
      setErro("");
      if (r.trazidos) onChange();
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [onChange]);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    sincronizar();
  }, [sincronizar]);

  async function agir(c: ClienteDoApp, json: object, titulo: string) {
    setOcupado(c.id);
    try {
      await api(`/api/app-clients/${c.id}`, { method: "POST", json });
      toast({ kind: "success", title: titulo });
      onChange();
    } catch (e) {
      toast({ kind: "error", title: "Não deu certo", body: (e as Error).message });
    }
    setAberto(null);
    await sincronizar();
    setOcupado("");
  }

  // quem já está no ar e em dia não precisa de atenção
  const visiveis = clientes.filter((c) => !(c.situacao === "em_dia" && c.implantado));
  if (erro) return <p className="card mb-6 p-4 text-sm text-err">Não consegui trazer os cadastros do app: {erro}</p>;
  if (!visiveis.length) return null;
  return (
    <section className="card mb-6 p-5" aria-label="Clientes do app">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Smartphone className="size-4 text-accent" />Clientes do app</h2>
      <p className="mt-1 text-xs text-muted">Quem termina o cadastro no app vira um agente aqui, já preenchido. Nada vai para o WhatsApp sem você construir.</p>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {visiveis.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 last:pb-0">
            <div className="min-w-0 flex-1 basis-60">
              <p className="truncate text-sm font-medium">{c.empresa} <span className="font-normal text-muted">· {c.nome}</span></p>
              {c.situacao === "preenchendo" && <p className="text-xs text-muted">{c.etapa} de 5 etapas</p>}
              {c.erro && <p className="text-xs break-words text-err">{c.erro}</p>}
              {c.pendencias.length > 0 && <p className="text-xs text-muted">Falta: {c.pendencias.join("; ")}.</p>}
            </div>
            <span className={cx("rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", ESTADO[c.situacao].cls)}>{ESTADO[c.situacao].texto}</span>
            {c.situacao === "mudou" && <Button size="sm" variant="primary" onClick={() => setAberto(c)}>Ver o que mudou</Button>}
            {c.situacao === "removido" && <Button size="sm" loading={ocupado === c.id} onClick={() => agir(c, { acao: "trazer" }, "Cadastro trazido de novo")}>Trazer de novo</Button>}
            {c.situacao === "em_dia" && c.agenteId && <Link href={`/agents/${c.agenteId}/edit`} className="inline-flex h-8 items-center rounded-lg border border-line bg-surface-2 px-3 text-[13px] font-medium hover:border-line-strong">Revisar</Link>}
          </li>
        ))}
      </ul>
      {aberto && (
        <Modal open onClose={() => setAberto(null)} title={`O que mudou: ${aberto.empresa}`}>
          <Mudancas c={aberto} ocupado={ocupado === aberto.id} decidir={(campos) => agir(aberto, { acao: "decidir", versao: aberto.versao, campos }, campos.length ? "Mudanças aplicadas" : "Builder mantido como estava")} />
        </Modal>
      )}
    </section>
  );
}

function Mudancas({ c, ocupado, decidir }: { c: ClienteDoApp; ocupado: boolean; decidir: (campos: string[]) => void }) {
  // o que a equipe também editou começa desmarcado
  const [marcados, setMarcados] = useState<string[]>(() => c.mudancas.filter((m) => !m.editado).map((m) => m.campo));
  const naHora = c.implantado && c.mudancas.some((m) => ["taxa", "preparo", "entrega", "pix", "catalogo"].includes(m.campo));
  return (
    <>
      <ul className="max-h-[55vh] space-y-3 overflow-y-auto">
        {c.mudancas.map((m) => (
          <li key={m.campo} className="rounded-lg border hairline p-3">
            <label className="flex cursor-pointer gap-3">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" checked={marcados.includes(m.campo)} onChange={(e) => setMarcados((x) => (e.target.checked ? [...x, m.campo] : x.filter((y) => y !== m.campo)))} />
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-medium">{m.rotulo}</span>
                {m.editado && <span className="block text-xs text-warn">Você também editou este campo no Builder. Marcar troca o seu pelo do cliente.</span>}
                <span className="mt-1 block max-h-28 overflow-y-auto text-xs break-words whitespace-pre-wrap text-faint">Hoje: {m.antes}</span>
                <span className="mt-1 block max-h-28 overflow-y-auto text-xs break-words whitespace-pre-wrap">Cliente: {m.depois}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {c.implantado && (
        <p className="mt-3 text-xs text-muted">
          {naHora && "Pix, taxa, tempos e catálogo valem na hora. Confirme uma chave Pix nova com o cliente antes de aplicar. "}
          O resto vale depois de Aplicar alterações no agente.{c.mudancas.some((m) => m.campo === "catalogo") && " Se ele monta pedidos, use Reconstruir tudo após trocar o catálogo."}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button variant="primary" loading={ocupado} onClick={() => decidir(marcados)}>{marcados.length ? "Aplicar marcados" : "Manter como está"}</Button>
      </div>
    </>
  );
}
