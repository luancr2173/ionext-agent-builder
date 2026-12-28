import { redirect } from "next/navigation";
import { Contratar } from "@/components/cliente/contratar";
import { ETAPAS } from "@/lib/cliente/config";
import { exigirAgente, proximaRota } from "@/lib/cliente/servidor";
import type { Forma } from "@/lib/cobranca/estado";
import { env } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";

export default async function PaginaContratar() {
  const conta = await exigirAgente();
  const c = conta.agente.config;
  if (c.etapa < ETAPAS.length) redirect(proximaRota(conta));
  if (!env.contratacaoAberta()) redirect("/app/resumo");
  const sb = await supabaseServer();
  const [planos, funcoes, atual, gratis] = await Promise.all([
    sb.from("app_plans").select("slug, nome, preco_base, preco_funcao, fidelidade_meses, multa_pct").order("ordem"),
    sb.from("app_features").select("slug, nome").in("slug", c.funcoes),
    sb.from("subscriptions").select("status, plan_slug, forma_pagamento").eq("company_id", conta.empresa.id).neq("status", "cancelada").maybeSingle(),
    sb.rpc("app_free_month"),
  ]);
  for (const r of [planos, funcoes, atual, gratis]) if (r.error) throw r.error;
  if (atual.data && atual.data.status !== "aguardando_ativacao") redirect("/app/pagamento");
  return (
    <Contratar planos={planos.data!} funcoes={c.funcoes} nomes={(funcoes.data ?? []).map((f) => f.nome)} mesGratis={gratis.data === true}
      inicial={{ plano: atual.data?.plan_slug ?? "semestral", forma: (atual.data?.forma_pagamento as Forma | undefined) ?? null }} />
  );
}
