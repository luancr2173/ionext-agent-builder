"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EscolherForma } from "./contratar";
import { AreaTexto, Botao, Campo, BotaoLink, Conteudo, Erro, Lista, Rodape, Titulo, Topo } from "./ui";
import { api } from "../ui";
import { reais } from "@/lib/cliente/config";
import { fimDaFidelidade } from "@/lib/cobranca/contrato";
import { dataBr, errosDeEndereco, FORMAS_COBRANCA, type Endereco, type Forma, type StatusAssinatura } from "@/lib/cobranca/estado";

type Dados = {
  plano: string; mensalidade: number; status: StatusAssinatura; forma: Forma; gratisAte: string | null; primeira: string | null; fidelidadeAte: string | null; cadastrado: boolean; jaPagou: boolean; multa: number;
  cobranca: { valor: number; vence: string; atrasada: boolean; fatura: string | null; boleto: string | null } | null;
  pix: { codigo: string; imagem: string } | null;
};

export function Pagamento({ dados: d, voltouDoCartao }: { dados: Dados | null; voltouDoCartao: boolean }) {
  const router = useRouter();
  const [tela, setTela] = useState<"" | "trocar" | "cancelar" | "endereco">("");
  const [forma, setForma] = useState<Forma | null>(d?.forma ?? null);
  const [end, setEnd] = useState<Endereco>({ cep: "", rua: "", numero: "", bairro: "" });
  const [errosEnd, setErrosEnd] = useState<Partial<Endereco>>({});
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState("");

  async function agir(json: object, depois: (r: { link?: string | null; pedirEndereco?: boolean }) => void) {
    setErro(""); setOcupado(true);
    try {
      depois(await api("/api/app/pagamento", { method: "POST", json }));
    } catch (e) { setErro((e as Error).message); setOcupado(false); }
  }
  const atualizar = () => { setTela(""); setOcupado(false); router.refresh(); };
  const preparar = (endereco?: Endereco) => agir({ acao: "preparar", endereco }, (r) => {
    if (r.link) return window.location.assign(r.link);
    if (r.pedirEndereco) { setOcupado(false); return setTela("endereco"); }
    atualizar();
  });

  if (!d) return (
    <>
      <Topo voltar="/app/resumo" />
      <Conteudo><Titulo apoio="O serviço de pagamento não respondeu. Seu plano não mudou.">Não consegui abrir o pagamento</Titulo></Conteudo>
      <Rodape><Botao onClick={() => router.refresh()}>Tentar de novo</Botao></Rodape>
    </>
  );
  if (tela === "trocar") return (
    <>
      <div className="h-[60px]" />
      <Conteudo><Titulo>Trocar a forma de pagamento</Titulo><EscolherForma valor={forma} mudar={setForma} /><Erro>{erro}</Erro></Conteudo>
      <Rodape>
        <Botao carregando={ocupado} onClick={() => (forma === d.forma ? setTela("") : agir({ acao: "trocar", forma }, atualizar))}>Salvar</Botao>
        <Botao tipo="texto" disabled={ocupado} onClick={() => { setErro(""); setTela(""); }}>Voltar</Botao>
      </Rodape>
    </>
  );
  if (tela === "endereco") {
    const campo = (k: keyof Endereco) => ({ value: end[k], erro: errosEnd[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setEnd({ ...end, [k]: e.target.value }); setErrosEnd({ ...errosEnd, [k]: undefined }); } });
    return (
      <form noValidate className="flex flex-1 flex-col pt-[60px]" onSubmit={(ev) => { ev.preventDefault(); const e = errosDeEndereco(end); setErrosEnd(e); if (!Object.keys(e).length) preparar(end); }}>
        <Conteudo>
          <Titulo apoio="O Asaas pede este dado para aceitar o cartão.">Endereço de cobrança</Titulo>
          <div className="space-y-4">
            <Campo rotulo="CEP" inputMode="numeric" autoComplete="postal-code" maxLength={9} {...campo("cep")} />
            <Campo rotulo="Rua ou avenida" autoComplete="address-line1" maxLength={200} {...campo("rua")} />
            <div className="flex gap-3">
              <Campo rotulo="Número" className="w-28" autoComplete="off" maxLength={20} {...campo("numero")} />
              <Campo rotulo="Bairro" className="flex-1" autoComplete="address-level3" maxLength={100} {...campo("bairro")} />
            </div>
          </div>
          <Erro>{erro}</Erro>
        </Conteudo>
        <Rodape>
          <Botao type="submit" carregando={ocupado}>Continuar para o cartão</Botao>
          <Botao tipo="texto" disabled={ocupado} onClick={() => { setErro(""); setTela(""); }}>Voltar</Botao>
        </Rodape>
      </form>
    );
  }
  if (tela === "cancelar") {
    const naHora = d.status === "aguardando_ativacao" || d.status === "gratis";
    return (
      <>
        <div className="h-[60px]" />
        <Conteudo>
          <Titulo apoio={naHora ? "Você não paga nada, e a IA deixa de atender." : `A IONEXT recebe o pedido e fala com você. ${fimDaFidelidade(d.fidelidadeAte)}.`}>{naHora ? "Cancelar o plano?" : "Pedir o cancelamento?"}</Titulo>
          {!naHora && d.multa > 0 && <p className="rounded-[14px] bg-warn/[0.12] px-4 py-3 text-sm leading-5">Sair antes do fim da fidelidade tem multa de <strong>{reais(d.multa)}</strong>, calculada sobre as mensalidades que faltam.</p>}
          <AreaTexto rotulo="O que aconteceu? (opcional)" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          <Erro>{erro}</Erro>
        </Conteudo>
        <Rodape>
          <Botao disabled={ocupado} onClick={() => { setErro(""); setTela(""); }}>Manter o plano</Botao>
          <Botao tipo="texto" carregando={ocupado} onClick={() => agir({ acao: "cancelar", motivo }, () => { if (naHora) router.replace("/app/resumo"); atualizar(); })}>{naHora ? "Cancelar agora" : "Enviar pedido"}</Botao>
        </Rodape>
      </>
    );
  }

  const cobravel = ["gratis", "ativa", "inadimplente"].includes(d.status);
  const c = d.cobranca;
  const esperandoCartao = voltouDoCartao && !d.cadastrado;
  const [titulo, apoio] = {
    aguardando_ativacao: ["Plano contratado", "A IONEXT vai falar com você para ligar a IA no seu WhatsApp. O pagamento abre aqui quando ela entrar no ar."],
    gratis: ["Você está no mês grátis", `Vai até ${d.gratisAte ? dataBr(d.gratisAte) : ""}. A primeira cobrança é em ${d.primeira ? dataBr(d.primeira) : ""}.`],
    ativa: d.cadastrado ? ["Seu plano está em dia", ""] : ["Falta cadastrar o pagamento", "Cadastre para manter a IA atendendo."],
    inadimplente: ["Pagamento em atraso", "Regularize para manter a IA atendendo."],
    cancelamento_pedido: ["Cancelamento pedido", `A IONEXT vai falar com você para concluir.${d.multa ? ` Multa pela saída antecipada: ${reais(d.multa)}.` : ""}`],
    cancelada: ["Plano cancelado", ""],
  }[d.status];
  return (
    <>
      <Topo voltar="/app/resumo" />
      <Conteudo>
        <Titulo apoio={apoio}>{titulo}</Titulo>
        <Lista>
          {([["Plano", `${d.plano}. ${fimDaFidelidade(d.fidelidadeAte)}`], ["Mensalidade", reais(d.mensalidade)], ["Forma de pagamento", FORMAS_COBRANCA.find((f) => f.id === d.forma)!.nome]] as const)
            .filter(([k]) => k !== "Plano" || d.status !== "aguardando_ativacao").map(([k, v]) => <div key={k} className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-3"><span className="text-sm text-muted">{k}</span><span className="text-right font-medium">{v}</span></div>)}
        </Lista>
        {esperandoCartao && <p role="status" className="rounded-[14px] bg-accent-soft px-4 py-3 text-sm">Estamos confirmando o seu cartão. Costuma levar menos de um minuto.</p>}
        {cobravel && d.cadastrado && d.forma === "cartao" && !c?.atrasada && <p className="text-sm leading-5 text-muted">Cartão cadastrado. A cobrança é automática{c ? `, e a próxima é em ${dataBr(c.vence)}` : ""}.</p>}
        {cobravel && c && (d.forma !== "cartao" || c.atrasada) && (
          <section className="space-y-4 rounded-[20px] border border-line bg-surface p-4" aria-label="Cobrança atual">
            <div className="flex items-end justify-between gap-4"><p className={`text-sm ${c.atrasada ? "text-err" : "text-muted"}`}>{c.atrasada ? "Venceu" : "Vence"} em {dataBr(c.vence)}</p><p className="text-xl font-semibold tracking-tight">{reais(c.valor)}</p></div>
            {d.pix && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- imagem embutida que vem do Asaas */}
                <img src={`data:image/png;base64,${d.pix.imagem}`} alt="QR code do Pix" width={200} height={200} className="mx-auto rounded-xl bg-white p-2" />
                <Botao onClick={async () => { try { await navigator.clipboard.writeText(d.pix!.codigo); setCopiado(true); } catch { setErro("Não consegui copiar. Use o QR code ou abra a fatura."); } }}>{copiado ? "Código copiado" : "Copiar código Pix"}</Botao>
              </>
            )}
            {!d.pix && (c.boleto || c.fatura) && <a href={c.boleto ?? c.fatura!} target="_blank" rel="noopener noreferrer" className="flex min-h-[52px] items-center justify-center rounded-full bg-white px-6 font-medium text-black">{c.boleto ? "Abrir boleto" : "Pagar agora"}</a>}
          </section>
        )}
        <Erro>{erro}</Erro>
        {["aguardando_ativacao", ...(cobravel ? [d.status] : [])].includes(d.status) && (
          <div>
            {!d.jaPagou && <Botao tipo="texto" onClick={() => { setForma(d.forma); setTela("trocar"); }}>Trocar forma de pagamento</Botao>}
            {d.status !== "inadimplente" && <Botao tipo="texto" onClick={() => setTela("cancelar")}>{d.status === "ativa" ? "Pedir cancelamento" : "Cancelar plano"}</Botao>}
          </div>
        )}
      </Conteudo>
      {cobravel && !d.cadastrado && (
        <Rodape>
          <Botao carregando={ocupado} onClick={esperandoCartao ? () => router.refresh() : () => preparar()}>{esperandoCartao ? "Atualizar" : d.forma === "cartao" ? "Cadastrar cartão" : "Gerar cobrança"}</Botao>
          {d.forma === "cartao" && !esperandoCartao && <p className="text-center text-sm text-muted">Você digita o cartão na página segura do Asaas.{d.status === "gratis" && d.primeira ? ` Lá aparece “Pagamento confirmado”, mas a cobrança só acontece em ${dataBr(d.primeira)}.` : ""}</p>}
        </Rodape>
      )}
      {d.status === "aguardando_ativacao" && <Rodape><BotaoLink href="/app/contratar" tipo="secundario">Mudar de plano</BotaoLink></Rodape>}
    </>
  );
}
