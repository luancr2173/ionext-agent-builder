import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, ChevronRight, TriangleAlert } from "lucide-react";
import { Conteudo, Lista, Titulo } from "@/components/cliente/ui";
import { apresentacao, ETAPAS, JEITOS, RAMOS, lacunas, mascaraTelefone, reais } from "@/lib/cliente/config";
import { exigirAgente, proximaRota } from "@/lib/cliente/servidor";
import { supabaseServer } from "@/lib/supabase/server";

export default async function Resumo() {
  const conta = await exigirAgente();
  const { nome, config: c } = conta.agente;
  if (c.etapa < ETAPAS.length) redirect(proximaRota(conta));
  const sb = await supabaseServer();
  const [{ data: valor }, { data: fs }] = await Promise.all([sb.rpc("app_quote", { p_plan: "semestral", p_features: c.funcoes }), sb.from("app_features").select("slug, nome")]);
  const falta = lacunas(c);
  const extras = c.funcoes.map((s) => fs?.find((f) => f.slug === s)?.nome ?? s);
  const linhas = [
    ["ramo", "Ramo", c.ramo === "outro" ? c.ramoOutro : (RAMOS.find((r) => r.id === c.ramo)?.nome ?? "")],
    ["jeito", "Nome e jeito de falar", `${[nome, apresentacao(c)].filter(Boolean).join(", ")}. Jeito ${JEITOS.find((j) => j.id === c.jeito)!.nome.toLowerCase()}`],
    ["conhecimento", "O que ela sabe", falta.length ? `Falta: ${falta.join(", ")}` : "Tudo preenchido"],
    ["horarios", "Horários e avisos", `${c.atende === "sempre" ? "Atende dia e noite" : "Atende fora do expediente"}. Avisos no ${mascaraTelefone(c.avisos).replace(" ", "\u00a0").replace("-", "\u2011")}`],
    ["funcoes", "Funções", ["Atendimento", ...extras].join(", ")],
  ] as const;
  return (
    <>
      <header className="flex h-[60px] items-center justify-end px-6"><Link href="/app/sair" className="-mr-3 flex min-h-11 items-center px-3 text-sm font-medium text-muted">Sair</Link></header>
      <Conteudo>
        <Titulo apoio="Está tudo salvo. Toque em um item para mudar.">{nome} está configurada</Titulo>
        <Lista>
          {linhas.map(([id, rotulo, texto]) => (
            <Link key={id} href={`/app/personalizar/${id}?de=resumo`} className="flex min-h-[68px] items-center gap-3 px-4 py-3">
              {id === "conhecimento" && falta.length ? <TriangleAlert className="size-5 shrink-0 text-warn" aria-hidden /> : <Check className="size-5 shrink-0 text-ok" aria-hidden />}
              <span className="min-w-0 flex-1"><span className="block font-medium">{rotulo}</span><span className="block text-sm text-muted">{texto}</span></span>
              <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
            </Link>
          ))}
        </Lista>
        {typeof valor === "number" && (
          <div className="flex items-end justify-between gap-4 rounded-[20px] border border-line bg-surface p-4">
            <p className="text-sm text-muted">Por mês, no plano semestral, depois do mês grátis</p><p className="text-xl font-semibold tracking-tight whitespace-nowrap">{reais(valor)}</p>
          </div>
        )}
        <p className="text-sm leading-5 text-muted">O teste da IA e a contratação ainda não estão abertos. Deixar tudo pronto não custa nada.</p>
      </Conteudo>
    </>
  );
}
