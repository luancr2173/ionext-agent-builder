"use client";
import Link from "next/link";
import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Check, ArrowLeft, LoaderCircle } from "lucide-react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const BOTAO = "flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-6 text-base font-medium transition-opacity disabled:opacity-50";
const TIPOS = {
  primario: "bg-white text-black active:opacity-80",
  secundario: "border border-line bg-white/[0.08] active:opacity-80",
  texto: "text-[var(--accent-text)] active:opacity-70",
};
type Tipo = keyof typeof TIPOS;

export function Botao({ tipo = "primario", carregando, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tipo?: Tipo; carregando?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || carregando} aria-busy={carregando || undefined} className={cx(BOTAO, TIPOS[tipo], className)}>
      {carregando && <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />}
      {children}
    </button>
  );
}
export function BotaoLink({ tipo = "primario", href, children }: { tipo?: Tipo; href: string; children: ReactNode }) {
  return <Link href={href} className={cx(BOTAO, TIPOS[tipo])}>{children}</Link>;
}

export function Topo({ voltar, titulo }: { voltar: string; titulo?: string }) {
  return (
    <header className="flex h-[60px] items-center px-6">
      <Link href={voltar} aria-label="Voltar" className="-ml-2.5 grid size-11 place-items-center rounded-full"><ArrowLeft className="size-6" aria-hidden /></Link>
      {titulo && <p className="ml-1 font-medium">{titulo}</p>}
    </header>
  );
}

export function Progresso({ etapa, total, voltar }: { etapa: number; total: number; voltar: string }) {
  return (
    <header className="flex h-[60px] items-center gap-3 px-6">
      <Link href={voltar} aria-label="Voltar" className="-ml-2.5 grid size-11 shrink-0 place-items-center rounded-full"><ArrowLeft className="size-6" aria-hidden /></Link>
      <div className="flex flex-1 gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={etapa} aria-label={`Etapa ${etapa} de ${total}`}>
        {Array.from({ length: total }, (_, i) => <span key={i} className={cx("h-1 flex-1 rounded-full", i < etapa ? "bg-accent" : "bg-surface-2")} />)}
      </div>
      <span className="text-xs font-medium text-muted" aria-hidden>{etapa} de {total}</span>
    </header>
  );
}

export function Titulo({ children, apoio }: { children: ReactNode; apoio?: ReactNode }) {
  return (
    <div className="space-y-2">
      <h1 className="text-[28px] leading-8 font-semibold tracking-[-0.025em] text-balance">{children}</h1>
      {apoio && <p className="leading-6 text-muted">{apoio}</p>}
    </div>
  );
}

const CAIXA = "w-full rounded-[14px] border bg-surface px-4 outline-none focus:border-[var(--accent-text)]";

export function Campo({ rotulo, erro, ajuda, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string; erro?: string; ajuda?: string }) {
  const id = useId();
  const nota = erro || ajuda;
  return (
    <div className={cx("min-w-0 space-y-2", className)}>
      <label htmlFor={id} className="block text-sm font-medium">{rotulo}</label>
      <input id={id} {...p} aria-invalid={!!erro || undefined} aria-describedby={nota ? `${id}-n` : undefined} className={cx(CAIXA, "h-[52px]", erro ? "border-err" : "border-line-strong")} />
      {nota && <p id={`${id}-n`} className={cx("text-sm", erro ? "text-err" : "text-muted")}>{nota}</p>}
    </div>
  );
}
export function AreaTexto({ rotulo, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { rotulo: string }) {
  const id = useId();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">{rotulo}</label>
      <textarea id={id} rows={2} {...p} className={cx(CAIXA, "border-line-strong py-3 leading-6")} />
    </div>
  );
}

/** Escolha única em pílulas (rádio de verdade: funciona no teclado e no leitor de tela). */
const PILULA = "relative flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--accent-text)]";
type Opcoes<T> = { legenda: string; nome: string; opcoes: readonly { id: T; nome: string }[] };

function GrupoPilulas<T extends string>({ legenda, nome, opcoes, tipo, marcada, mudar }: Opcoes<T> & { tipo: "radio" | "checkbox"; marcada: (id: T) => boolean; mudar: (id: T) => void }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{legenda}</legend>
      <div className="flex flex-wrap gap-2">
        {opcoes.map((o) => (
          <label key={o.id} className={cx(PILULA, marcada(o.id) ? "border-accent bg-accent-soft" : "border-line-strong bg-surface")}>
            <input type={tipo} name={nome} checked={marcada(o.id)} onChange={() => mudar(o.id)} className="absolute inset-0 cursor-pointer opacity-0" />
            {tipo === "checkbox" && marcada(o.id) && <Check className="size-4 text-[var(--accent-text)]" aria-hidden />}
            {o.nome}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Escolha única. */
export function Pilulas<T extends string>({ valor, mudar, ...p }: Opcoes<T> & { valor: T; mudar: (v: T) => void }) {
  return <GrupoPilulas {...p} tipo="radio" marcada={(id) => id === valor} mudar={mudar} />;
}

/** Pode marcar mais de uma. */
export function PilulasVarias<T extends string>({ valores, mudar, ...p }: Opcoes<T> & { valores: T[]; mudar: (v: T[]) => void }) {
  return <GrupoPilulas {...p} tipo="checkbox" marcada={(id) => valores.includes(id)} mudar={(id) => mudar(valores.includes(id) ? valores.filter((x) => x !== id) : [...valores, id])} />;
}

export function Interruptor({ rotulo, apoio, ligado, mudar, icone, desligado, selo }: { rotulo: string; apoio?: string; ligado: boolean; mudar?: (v: boolean) => void; icone?: ReactNode; desligado?: boolean; selo?: string }) {
  const id = useId();
  return (
    <div className="flex min-h-[60px] items-center gap-3 px-4 py-3">
      {icone && <span className="shrink-0 text-muted" aria-hidden>{icone}</span>}
      <div className="min-w-0 flex-1">
        <p id={id} className={cx("font-medium", desligado && "text-muted")}>{rotulo}</p>
        {apoio && <p id={`${id}-a`} className="text-sm text-muted">{apoio}</p>}
      </div>
      {selo ? <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted">{selo}</span> : (
        <button type="button" role="switch" aria-checked={ligado} aria-labelledby={id} aria-describedby={apoio ? `${id}-a` : undefined} disabled={desligado} onClick={() => mudar?.(!ligado)} className="-m-2 shrink-0 p-2">
          <span className={cx("flex h-[30px] w-[50px] items-center rounded-full border p-[2px] transition-colors", ligado ? "justify-end border-transparent bg-accent" : "border-line-strong bg-surface-2")}>
            <span className="size-6 rounded-full bg-white" />
          </span>
        </button>
      )}
    </div>
  );
}

export const Lista = ({ children }: { children: ReactNode }) => <div className="divide-y divide-line overflow-hidden rounded-[20px] border border-line bg-surface">{children}</div>;
export const Conteudo = ({ children }: { children: ReactNode }) => <main className="flex flex-1 flex-col gap-6 px-6 pt-2 pb-6">{children}</main>;
export const Rodape = ({ children }: { children: ReactNode }) => (
  <footer className="sticky bottom-0 space-y-2 bg-gradient-to-t from-[#0a0a0c] from-80% to-transparent px-6 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))]">{children}</footer>
);
export const Erro = ({ children }: { children?: string }) => <div role="alert">{children && <p className="rounded-[14px] bg-err/[0.12] px-4 py-3 text-sm">{children}</p>}</div>;
export const Bolha = ({ lado, children }: { lado: "cliente" | "ia"; children: ReactNode }) => (
  <p className={cx("w-fit max-w-[270px] rounded-[20px] px-3.5 py-2.5 leading-6", lado === "ia" ? "bg-accent-soft" : "bg-surface-2")}>{children}</p>
);
