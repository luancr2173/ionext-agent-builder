import { notFound, redirect } from "next/navigation";
import { Personalizar } from "@/components/cliente/personalizar";
import { ETAPAS, type Etapa } from "@/lib/cliente/config";
import { exigirAgente } from "@/lib/cliente/servidor";
import { supabaseServer } from "@/lib/supabase/server";

export default async function Pagina({ params, searchParams }: { params: Promise<{ etapa: string }>; searchParams: Promise<{ de?: string }> }) {
  const { etapa } = await params;
  const n = ETAPAS.indexOf(etapa as Etapa);
  if (n < 0) notFound();
  const conta = await exigirAgente();
  if (n > conta.agente.config.etapa) redirect(`/app/personalizar/${ETAPAS[conta.agente.config.etapa]}`); // sem pular etapa
  const sb = await supabaseServer();
  const [{ data: plano }, { data: funcoes }] = etapa === "funcoes"
    ? await Promise.all([sb.from("app_plans").select("preco_base, preco_funcao").eq("slug", "semestral").single(), sb.from("app_features").select("slug, nome, disponivel").order("ordem")])
    : [{ data: null }, { data: null }];
  return (
    <Personalizar key={etapa} etapa={etapa as Etapa} editando={(await searchParams).de === "resumo"} userId={conta.userId} telefone={conta.telefone}
      empresa={conta.empresa.nome} nomeInicial={conta.agente.nome === "Assistente" ? "" : conta.agente.nome} inicial={conta.agente.config}
      precos={plano} funcoes={funcoes ?? []} />
  );
}
