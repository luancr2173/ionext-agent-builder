"use client";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, CalendarDays, Check, ChevronDown, Clock, CreditCard, Dumbbell, FileText, Globe, MessagesSquare, Mic, Plus, Scissors, Shapes, ShoppingBag, Stethoscope, Store, Trash2, TriangleAlert, Utensils, Wrench, type LucideIcon } from "lucide-react";
import { AreaTexto, Bolha, Botao, Campo, Conteudo, Erro, Interruptor, Lista, Pilulas, PilulasVarias, Progresso, Rodape, Titulo } from "./ui";
import { CamposPedidos, CamposPix } from "./venda";
import { CARGOS, ETAPAS, FORMAS, JEITOS, RAMOS, alternarFuncao, configCliente, errosDeVenda, exemploDeFala, lacunas, mascaraTelefone, normalizarSite, pagamentoPorExtenso, perguntasDoRamo, reais, soDigitos, telefoneValido, type ConfigCliente, type ErrosVenda, type Etapa, type RamoId } from "@/lib/cliente/config";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Funcao = { slug: string; nome: string; disponivel: boolean };
type Props = { etapa: Etapa; editando: boolean; userId: string; telefone: string; empresa: string; nomeInicial: string; inicial: ConfigCliente; precos: { preco_base: number; preco_funcao: number } | null; funcoes: Funcao[] };
type Mudar = (p: Partial<ConfigCliente>) => void;

export function Personalizar({ etapa, editando, userId, telefone, empresa, nomeInicial, inicial, precos, funcoes }: Props) {
  const router = useRouter();
  const n = ETAPAS.indexOf(etapa);
  const [nome, setNome] = useState(nomeInicial);
  const [c, setC] = useState<ConfigCliente>(() => ({ ...inicial, avisos: inicial.avisos || telefone }));
  const [erro, setErro] = useState("");
  const [campo, setCampo] = useState<{ nome?: string; cargo?: string; pagamento?: string; site?: string; avisos?: string; venda?: ErrosVenda }>({});
  const [ocupado, setOcupado] = useState(false);
  const mudar: Mudar = (p) => { setC((a) => ({ ...a, ...p })); setErro(""); setCampo({}); };

  async function continuar(ev: React.FormEvent) {
    ev.preventDefault();
    setErro(""); setCampo({});
    const novo = { ...c };
    if (etapa === "ramo") {
      if (!c.ramo) return setErro("Escolha o seu ramo para continuar.");
      if (c.ramo === "outro" && !c.ramoOutro.trim()) return setErro("Diga qual é o seu ramo.");
    }
    if (etapa === "jeito" && !nome.trim()) return setCampo({ nome: "Dê um nome para a sua IA." });
    if (etapa === "jeito" && c.cargo === "outro" && !c.cargoOutro.trim()) return setCampo({ cargo: "Escreva como ela se apresenta." });
    if (etapa === "conhecimento") {
      const site = normalizarSite(c.site);
      if (site === null) return setCampo({ site: "Confira o endereço do site." });
      if (c.formas.includes("outro") && !c.pagamento.trim()) return setCampo({ pagamento: "Escreva a outra forma ou desmarque Outro." });
      if (!c.formas.includes("outro")) novo.pagamento = "";
      if (!c.formas.includes("credito")) novo.parcelas = 0;
      novo.site = site;
      novo.perguntas = c.perguntas.filter((x) => x.p.trim());
    }
    if (etapa === "horarios") {
      if (!c.dias.length) return setErro("Marque pelo menos um dia de expediente.");
      if (c.fecha <= c.abre) return setErro("O horário de fechar precisa ser depois do de abrir.");
      if (!telefoneValido(c.avisos)) return setCampo({ avisos: "Digite o número com DDD." });
      novo.avisos = soDigitos(c.avisos);
    }
    if (etapa === "funcoes") {
      const venda = errosDeVenda(c);
      if (Object.keys(venda).length) {
        setCampo({ venda });
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
        return setErro("Confira os campos marcados.");
      }
    }
    novo.etapa = Math.max(inicial.etapa, n + 1);
    const ok = configCliente.safeParse(novo);
    if (!ok.success) return setErro("Algum texto passou do tamanho permitido. Encurte e tente de novo.");
    setOcupado(true);
    const { error } = await supabaseBrowser().rpc("app_save_agent", { p_nome: nome.trim() || "Assistente", p_config: ok.data });
    if (error) { setOcupado(false); return setErro(mensagem(error)); }
    router.push(editando || n === ETAPAS.length - 1 ? "/app/resumo" : `/app/personalizar/${ETAPAS[n + 1]}`);
    router.refresh();
  }

  const total = precos ? precos.preco_base + precos.preco_funcao * c.funcoes.length : 0;
  const voltar = editando ? "/app/resumo" : n ? `/app/personalizar/${ETAPAS[n - 1]}` : "/app";
  const tratar = nome.trim() || "a IA";
  return (
    <form onSubmit={continuar} noValidate className="flex flex-1 flex-col">
      {editando || n ? <Progresso etapa={n + 1} total={ETAPAS.length} voltar={voltar} /> : <ProgressoInicial />}
      <Conteudo>
        {etapa === "ramo" && <Ramo c={c} mudar={mudar} />}
        {etapa === "jeito" && (
          <>
            <Titulo>Como ela se apresenta?</Titulo>
            <Campo rotulo="Nome da IA" value={nome} erro={campo.nome} maxLength={30} autoComplete="off" placeholder="Ex.: Bia" onChange={(e) => { setNome(e.target.value); setErro(""); setCampo({}); }} />
            <div className="space-y-3">
              <Pilulas legenda="Ela se apresenta como" nome="cargo" opcoes={CARGOS} valor={c.cargo} mudar={(cargo) => mudar({ cargo })} />
              {c.cargo === "outro" && <Campo rotulo="Qual?" value={c.cargoOutro} erro={campo.cargo} maxLength={40} autoComplete="off" placeholder="Ex.: recepcionista" onChange={(e) => mudar({ cargoOutro: e.target.value })} />}
              <p className="text-sm text-muted">Se alguém perguntar, ela diz que é uma IA.</p>
            </div>
            <Pilulas legenda="Jeito de falar" nome="jeito" opcoes={JEITOS} valor={c.jeito} mudar={(jeito) => mudar({ jeito })} />
            <Lista><Interruptor rotulo="Usar emojis" apoio="Poucos, só quando combina" ligado={c.emojis} mudar={(emojis) => mudar({ emojis })} /></Lista>
            <div className="space-y-3" aria-live="polite">
              <p className="text-sm font-medium">Vai soar assim</p>
              <Bolha lado="ia">{exemploDeFala(nome.trim() || "Bia", empresa, c)}</Bolha>
            </div>
          </>
        )}
        {etapa === "conhecimento" && <Conhecimento c={c} mudar={mudar} userId={userId} tratar={tratar} erroSite={campo.site} erroPagamento={campo.pagamento} />}
        {etapa === "horarios" && <Horarios c={c} mudar={mudar} erroAvisos={campo.avisos} />}
        {etapa === "funcoes" && precos && <Funcoes c={c} mudar={mudar} funcoes={funcoes} precos={precos} erros={campo.venda ?? {}} />}
        {etapa === "funcoes" && !precos && <p className="text-muted">Não deu para carregar os preços. Atualize a página.</p>}
      </Conteudo>
      <Rodape>
        <Erro>{erro}</Erro>
        {etapa === "funcoes" && precos && (
          <div className="flex items-end justify-between gap-4 pb-1" aria-live="polite">
            <p className="text-sm text-muted">Por mês, no plano semestral</p><p className="text-xl font-semibold tracking-tight">{reais(total)}</p>
          </div>
        )}
        <Botao type="submit" carregando={ocupado} disabled={etapa === "funcoes" && !precos}>{editando ? "Salvar" : "Continuar"}</Botao>
      </Rodape>
    </form>
  );
}

function ProgressoInicial() {
  return (
    <header className="flex h-[60px] items-center gap-3 px-6">
      <div className="flex flex-1 gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={5} aria-valuenow={1} aria-label="Etapa 1 de 5">
        {ETAPAS.map((e, i) => <span key={e} className={`h-1 flex-1 rounded-full ${i ? "bg-surface-2" : "bg-accent"}`} />)}
      </div>
      <span className="text-xs font-medium text-muted" aria-hidden>1 de 5</span>
    </header>
  );
}

const ICONE_RAMO: Record<RamoId, LucideIcon> = { clinica: Stethoscope, academia: Dumbbell, beleza: Scissors, loja: Store, restaurante: Utensils, servicos: Wrench, outro: Shapes };
function Ramo({ c, mudar }: { c: ConfigCliente; mudar: Mudar }) {
  return (
    <>
      <Titulo apoio="A IA já começa com as perguntas mais comuns dele.">Qual é o seu ramo?</Titulo>
      <fieldset>
        <legend className="sr-only">Ramo</legend>
        <div className="grid grid-cols-2 gap-3">
          {RAMOS.map((r) => {
            const I = ICONE_RAMO[r.id]; const on = c.ramo === r.id;
            return (
              <label key={r.id} className={`relative flex cursor-pointer rounded-[20px] border p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--accent-text)] ${r.id === "outro" ? "col-span-2 items-center gap-3" : "h-[104px] flex-col justify-between"} ${on ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
                <input type="radio" name="ramo" checked={on} onChange={() => mudar({ ramo: r.id, perguntas: perguntasDoRamo(r.id, c.perguntas) })} className="absolute inset-0 cursor-pointer opacity-0" />
                <I className={`size-6 ${on ? "text-[var(--accent-text)]" : "text-muted"}`} aria-hidden />
                <span className="font-medium">{r.id === "outro" ? "Meu ramo não está aqui" : r.nome}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {c.ramo === "outro" && <Campo rotulo="Qual é o seu ramo?" value={c.ramoOutro} maxLength={60} onChange={(e) => mudar({ ramoOutro: e.target.value })} />}
    </>
  );
}

function Secao({ icone: I, titulo, apoio, pronto, aberta, alternar, children }: { icone: LucideIcon; titulo: string; apoio: string; pronto: boolean; aberta: boolean; alternar: () => void; children: ReactNode }) {
  return (
    <div>
      <button type="button" aria-expanded={aberta} onClick={alternar} className="flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left">
        <I className="size-6 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1"><span className="block font-medium">{titulo}</span><span className="block truncate text-sm text-muted">{apoio}</span></span>
        {pronto && !aberta ? <Check className="size-6 shrink-0 text-ok" aria-label="Preenchido" /> : <ChevronDown className={`size-5 shrink-0 text-muted transition-transform ${aberta ? "rotate-180" : ""}`} aria-hidden />}
      </button>
      {aberta && <div className="space-y-4 px-4 pt-1 pb-4">{children}</div>}
    </div>
  );
}

const LIMITE_PDF = 20 * 1024 * 1024;
function Conhecimento({ c, mudar, userId, tratar, erroSite, erroPagamento }: { c: ConfigCliente; mudar: Mudar; userId: string; tratar: string; erroSite?: string; erroPagamento?: string }) {
  const [aberta, setAberta] = useState("");
  const [envio, setEnvio] = useState<"" | "enviando">("");
  const [erroPdf, setErroPdf] = useState("");
  const arquivo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (erroSite) setAberta("site"); else if (erroPagamento) setAberta("end"); }, [erroSite, erroPagamento]);
  const sec = (id: string) => ({ aberta: aberta === id, alternar: () => setAberta(aberta === id ? "" : id) });
  const respondidas = c.perguntas.filter((x) => x.r.trim()).length;
  const falta = lacunas(c);
  async function enviar(f: File | undefined) {
    if (!f) return;
    setErroPdf("");
    if (f.type !== "application/pdf" && !/\.pdf$/i.test(f.name)) return setErroPdf("Envie um arquivo em PDF.");
    if (f.size > LIMITE_PDF) return setErroPdf("O PDF pode ter até 20 MB.");
    setEnvio("enviando");
    const caminho = `${userId}/app/catalogo-${Date.now()}.pdf`;
    const { error } = await supabaseBrowser().storage.from("knowledge").upload(caminho, f, { contentType: "application/pdf" });
    setEnvio("");
    if (arquivo.current) arquivo.current.value = "";
    if (error) return setErroPdf("Não deu para enviar o arquivo. Tente de novo.");
    mudar({ catalogo: { caminho, nome: f.name.slice(0, 200) } });
  }
  const pergunta = (i: number, v: Partial<{ p: string; r: string }>) => mudar({ perguntas: c.perguntas.map((x, j) => (j === i ? { ...x, ...v } : x)) });
  return (
    <>
      <Titulo apoio="Ela só responde com o que estiver aqui. O que não souber, passa para você.">O que ela precisa saber?</Titulo>
      <Lista>
        <Secao icone={FileText} titulo="Catálogo ou tabela em PDF" apoio={c.catalogo?.nome ?? "Serviços, produtos e preços"} pronto={!!c.catalogo} {...sec("pdf")}>
          <input ref={arquivo} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => enviar(e.target.files?.[0])} />
          {c.catalogo && <p className="text-sm break-all">{c.catalogo.nome}</p>}
          <Botao tipo="secundario" carregando={envio === "enviando"} onClick={() => arquivo.current?.click()}>{c.catalogo ? "Trocar PDF" : "Escolher PDF"}</Botao>
          <p className={`text-sm ${erroPdf ? "text-err" : "text-muted"}`} role={erroPdf ? "alert" : undefined}>{erroPdf || "Até 20 MB."}</p>
          {c.catalogo && <Botao tipo="texto" onClick={() => mudar({ catalogo: null })}>Tirar este PDF</Botao>}
        </Secao>
        <Secao icone={Globe} titulo="Seu site" apoio={c.site.replace(/^https?:\/\//, "") || "Se você tiver"} pronto={!!c.site.trim()} {...sec("site")}>
          <Campo rotulo="Endereço do site" type="url" inputMode="url" autoCapitalize="none" placeholder="suaempresa.com.br" value={c.site} erro={erroSite} maxLength={200} onChange={(e) => mudar({ site: e.target.value })} />
        </Secao>
        <Secao icone={Store} titulo="Endereço e pagamento" apoio={pagamentoPorExtenso(c) || "Onde fica e como o cliente paga"} pronto={!!c.endereco.trim() && !!pagamentoPorExtenso(c)} {...sec("end")}>
          <AreaTexto rotulo="Endereço" value={c.endereco} maxLength={300} placeholder="Rua, número, bairro e ponto de referência" onChange={(e) => mudar({ endereco: e.target.value })} />
          <PilulasVarias legenda="Formas de pagamento" nome="formas" opcoes={FORMAS} valores={c.formas} mudar={(formas) => mudar({ formas })} />
          {c.formas.includes("credito") && (
            <div className="space-y-2">
              <label htmlFor="parcelas" className="block text-sm font-medium">Parcelas no crédito</label>
              <select id="parcelas" value={c.parcelas} onChange={(e) => mudar({ parcelas: Number(e.target.value) })} className="h-[52px] w-full rounded-[14px] border border-line-strong bg-surface px-3">
                <option value={0}>Escolha</option>
                <option value={1}>Só à vista</option>
                {Array.from({ length: 11 }, (_, i) => <option key={i} value={i + 2}>Em até {i + 2}x</option>)}
              </select>
            </div>
          )}
          {c.formas.includes("outro") && <Campo rotulo="Qual outra forma?" value={c.pagamento} erro={erroPagamento} maxLength={300} placeholder="Ex.: vale-refeição" onChange={(e) => mudar({ pagamento: e.target.value })} />}
        </Secao>
        <Secao icone={MessagesSquare} titulo="Perguntas frequentes" apoio={`${respondidas} de ${c.perguntas.length} respondidas`} pronto={!!c.perguntas.length && respondidas === c.perguntas.length} {...sec("faq")}>
          {c.perguntas.map((x, i) => (
            <div key={i} className="space-y-2 border-b border-line pb-4 last-of-type:border-0">
              {RAMOS.some((r) => (r.perguntas as readonly string[]).includes(x.p))
                ? <AreaTexto rotulo={x.p} value={x.r} maxLength={600} placeholder="Escreva a resposta" onChange={(e) => pergunta(i, { r: e.target.value })} />
                : <><Campo rotulo="Pergunta" value={x.p} maxLength={200} onChange={(e) => pergunta(i, { p: e.target.value })} /><AreaTexto rotulo="Resposta" value={x.r} maxLength={600} onChange={(e) => pergunta(i, { r: e.target.value })} /></>}
              <button type="button" onClick={() => mudar({ perguntas: c.perguntas.filter((_, j) => j !== i) })} className="-ml-2 flex min-h-11 items-center gap-2 px-2 text-sm text-muted"><Trash2 className="size-4" aria-hidden />Tirar<span className="sr-only"> a pergunta {x.p}</span></button>
            </div>
          ))}
          {c.perguntas.length < 30 && <Botao tipo="secundario" onClick={() => mudar({ perguntas: [...c.perguntas, { p: "", r: "" }] })}><Plus className="size-5" aria-hidden />Outra pergunta</Botao>}
        </Secao>
      </Lista>
      {!!falta.length && (
        <p className="flex gap-3 rounded-[20px] bg-warn/[0.12] p-4 text-sm leading-5" aria-live="polite">
          <TriangleAlert className="size-5 shrink-0 text-warn" aria-hidden />
          <span>Falta: {falta.join(", ")}. Você pode continuar, mas nesses assuntos {tratar} vai dizer que precisa confirmar com você.</span>
        </p>
      )}
    </>
  );
}

const DIAS = [["S", "Segunda", 1], ["T", "Terça", 2], ["Q", "Quarta", 3], ["Q", "Quinta", 4], ["S", "Sexta", 5], ["S", "Sábado", 6], ["D", "Domingo", 0]] as const;
function Horarios({ c, mudar, erroAvisos }: { c: ConfigCliente; mudar: Mudar; erroAvisos?: string }) {
  const t = c.transferir;
  return (
    <>
      <Titulo>Quando ela chama você?</Titulo>
      <Pilulas legenda="A IA atende" nome="atende" opcoes={[{ id: "sempre", nome: "Dia e noite" }, { id: "fora", nome: "Só fora do expediente" }]} valor={c.atende} mudar={(atende) => mudar({ atende })} />
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Seu expediente</legend>
        <div className="flex gap-1">
          {DIAS.map(([l, nome, d]) => {
            const on = c.dias.includes(d);
            return <button key={d} type="button" aria-pressed={on} aria-label={nome} onClick={() => mudar({ dias: on ? c.dias.filter((x) => x !== d) : [...c.dias, d].sort() })} className={`h-11 min-w-0 flex-1 rounded-full border text-sm font-medium ${on ? "border-accent bg-accent-soft" : "border-line-strong bg-surface text-muted"}`}>{l}</button>;
          })}
        </div>
        <div className="flex gap-3">
          <Campo rotulo="Abre" className="flex-1" type="time" value={c.abre} onChange={(e) => mudar({ abre: e.target.value })} />
          <Campo rotulo="Fecha" className="flex-1" type="time" value={c.fecha} onChange={(e) => mudar({ fecha: e.target.value })} />
        </div>
      </fieldset>
      <div className="space-y-3">
        <h2 className="text-sm font-medium">Passar para uma pessoa quando</h2>
        <Lista>
          <Interruptor rotulo="O cliente pedir" ligado={t.pedir} mudar={(pedir) => mudar({ transferir: { ...t, pedir } })} />
          <Interruptor rotulo="Houver reclamação" ligado={t.reclamacao} mudar={(reclamacao) => mudar({ transferir: { ...t, reclamacao } })} />
          <Interruptor rotulo="Ela não souber responder" ligado={t.naoSabe} mudar={(naoSabe) => mudar({ transferir: { ...t, naoSabe } })} />
        </Lista>
      </div>
      <Campo rotulo="WhatsApp que recebe os avisos" type="tel" inputMode="tel" value={mascaraTelefone(c.avisos)} erro={erroAvisos} onChange={(e) => mudar({ avisos: soDigitos(e.target.value).slice(0, 13) })} />
    </>
  );
}

const ICONE_FUNCAO: Record<string, LucideIcon> = { agendamento: CalendarDays, followup: Clock, audio_imagem: Mic, pedidos: ShoppingBag, pagamento: CreditCard, canais: Globe };
const APOIO_FUNCAO: Record<string, string> = { agendamento: "Marca direto na sua agenda", followup: "Chama de volta quem parou de responder", audio_imagem: "Ouve áudios e entende as fotos do cliente", pedidos: "Monta o pedido, soma e avisa você", pagamento: "Envia o Pix com o valor e confere o comprovante. Liga Pedidos junto" };
function Funcoes({ c, mudar, funcoes, precos, erros }: { c: ConfigCliente; mudar: Mudar; funcoes: Funcao[]; precos: { preco_base: number; preco_funcao: number }; erros: ErrosVenda }) {
  return (
    <>
      <Titulo apoio="Comece com o básico. Dá para mudar depois.">O que ela vai fazer?</Titulo>
      <div className="space-y-2 rounded-[20px] border border-line bg-surface p-4">
        <div className="flex items-center gap-3"><Bot className="size-6 shrink-0 text-[var(--accent-text)]" aria-hidden /><h2 className="flex-1 font-medium">Atendimento e qualificação</h2><span className="font-medium whitespace-nowrap">{reais(precos.preco_base)}</span></div>
        <p className="text-sm text-muted">Responde dúvidas, faz as perguntas certas e guarda cada contato.</p>
      </div>
      <Lista>
        {funcoes.map((f) => {
          const I = ICONE_FUNCAO[f.slug] ?? Shapes; const on = c.funcoes.includes(f.slug);
          return (
            <Fragment key={f.slug}>
              <Interruptor icone={<I className="size-6" />} rotulo={f.nome} apoio={f.disponivel ? `${APOIO_FUNCAO[f.slug] ? `${APOIO_FUNCAO[f.slug]}. ` : ""}+\u00a0${reais(precos.preco_funcao)} por mês` : undefined} ligado={on} desligado={!f.disponivel} selo={f.disponivel ? undefined : "Em breve"} mudar={(v) => mudar({ funcoes: alternarFuncao(c.funcoes, f.slug, v) })} />
              {on && f.slug === "pedidos" && <CamposPedidos c={c} mudar={mudar} erros={erros} />}
              {on && f.slug === "pagamento" && <CamposPix c={c} mudar={mudar} erros={erros} />}
            </Fragment>
          );
        })}
      </Lista>
    </>
  );
}
