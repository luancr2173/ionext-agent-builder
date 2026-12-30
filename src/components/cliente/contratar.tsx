"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Botao, Conteudo, Erro, Lista, Rodape, Titulo, Topo } from "./ui";
import { reais } from "@/lib/cliente/config";
import { mensagem } from "@/lib/cliente/erros";
import { condicoes, DADOS, temMesGratis, VERSAO_CONTRATO } from "@/lib/cobranca/contrato";
import { FORMAS_COBRANCA, type Forma } from "@/lib/cobranca/estado";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Plano = { slug: string; nome: string; preco_base: number; preco_funcao: number; fidelidade_meses: number; multa_pct: number };
const RADIO = "relative flex min-h-[60px] cursor-pointer items-center gap-3 px-4 py-3 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-[var(--accent-text)]";
const Marca = ({ ligada }: { ligada: boolean }) => <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full border ${ligada ? "border-accent" : "border-line-strong"}`}>{ligada && <span className="size-2.5 rounded-full bg-accent" />}</span>;

export function EscolherForma({ valor, mudar }: { valor: Forma | null; mudar: (f: Forma) => void }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-medium">Como você quer pagar</legend>
      <Lista>
        {FORMAS_COBRANCA.map((f) => (
          <label key={f.id} className={RADIO}>
            <input type="radio" name="forma" checked={valor === f.id} onChange={() => mudar(f.id)} className="absolute inset-0 cursor-pointer opacity-0" />
            <Marca ligada={valor === f.id} />
            <span className="min-w-0 flex-1"><span className="block font-medium">{f.nome}</span><span className="block text-sm text-muted">{f.apoio}</span></span>
          </label>
        ))}
      </Lista>
    </fieldset>
  );
}

export function Contratar({ planos, funcoes, nomes, mesGratis, inicial }: { planos: Plano[]; funcoes: string[]; nomes: string[]; mesGratis: boolean; inicial: { plano: string; forma: Forma | null } }) {
  const router = useRouter();
  const [slug, setSlug] = useState(inicial.plano);
  const [forma, setForma] = useState<Forma | null>(inicial.forma);
  const [aceites, setAceites] = useState({ condicoes: false, dados: false });
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const total = (p: Plano) => p.preco_base + p.preco_funcao * new Set(funcoes).size;
  const plano = planos.find((p) => p.slug === slug) ?? planos[0];

  async function contratar() {
    if (!forma) return setErro("Escolha como você quer pagar.");
    if (!aceites.condicoes || !aceites.dados) return setErro("Marque os dois aceites para contratar.");
    setErro(""); setOcupado(true);
    const { error } = await supabaseBrowser().rpc("app_accept_contract", { p_plan: plano.slug, p_features: funcoes, p_forma: forma, p_versao: VERSAO_CONTRATO, p_aceite_dados: true });
    if (error) { setOcupado(false); return setErro(mensagem(error)); }
    router.replace("/app/pagamento"); router.refresh();
  }
  const aceite = (k: keyof typeof aceites, texto: string) => (
    <label className="flex min-h-11 cursor-pointer gap-3 text-sm leading-5">
      <input type="checkbox" checked={aceites[k]} onChange={(e) => { setAceites({ ...aceites, [k]: e.target.checked }); setErro(""); }} className="mt-0.5 size-5 shrink-0 accent-[var(--accent)]" />{texto}
    </label>
  );
  return (
    <>
      <Topo voltar="/app/resumo" />
      <Conteudo>
        <Titulo apoio={temMesGratis(plano, mesGratis) ? "Nada é cobrado agora. O mês grátis começa quando a IA entra no ar." : "Nada é cobrado agora. A cobrança começa quando a IA entra no ar."}>Escolha o seu plano</Titulo>
        <fieldset>
          <legend className="sr-only">Plano</legend>
          <Lista>
            {planos.map((p) => (
              <label key={p.slug} className={RADIO}>
                <input type="radio" name="plano" checked={p === plano} onChange={() => { setSlug(p.slug); setErro(""); }} className="absolute inset-0 cursor-pointer opacity-0" />
                <Marca ligada={p === plano} />
                <span className="min-w-0 flex-1"><span className="block font-medium">{p.nome}</span><span className="block text-sm text-muted">{p.fidelidade_meses ? `${temMesGratis(p, mesGratis) ? "1 mês grátis + fidelidade" : "Fidelidade"} de ${p.fidelidade_meses} meses` : "Sem fidelidade"}</span></span>
                <span className="text-right whitespace-nowrap"><span className="block text-lg font-semibold tracking-tight">{reais(total(p))}</span><span className="block text-sm text-muted">por mês</span></span>
              </label>
            ))}
          </Lista>
        </fieldset>
        <p className="text-sm leading-5 text-muted">Inclui: {["Atendimento", ...nomes].join(", ")}.</p>
        <EscolherForma valor={forma} mudar={(f) => { setForma(f); setErro(""); }} />
        <section aria-labelledby="cond" className="space-y-3">
          <h2 id="cond" className="text-sm font-medium">Condições</h2>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-5 text-muted">{condicoes(plano, reais(total(plano)), mesGratis).map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
        <div className="space-y-3">
          {aceite("condicoes", "Li e aceito as condições acima.")}
          {aceite("dados", DADOS)}
        </div>
        <Erro>{erro}</Erro>
      </Conteudo>
      <Rodape><Botao carregando={ocupado} onClick={contratar}>Contratar por {reais(total(plano))} ao mês</Botao></Rodape>
    </>
  );
}
