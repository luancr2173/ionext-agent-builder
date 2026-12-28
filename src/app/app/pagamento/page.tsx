import { redirect } from "next/navigation";
import { Pagamento } from "@/components/cliente/pagamento";
import { exigirAgente } from "@/lib/cliente/servidor";
import { telaDePagamento } from "@/lib/cobranca/servidor";
import { env } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 60;

export default async function PaginaPagamento({ searchParams }: { searchParams: Promise<{ cartao?: string }> }) {
  const conta = await exigirAgente();
  if (!env.contratacaoAberta()) redirect("/app/resumo");
  // se o Asaas estiver fora do ar, o plano continua visível
  const t = await telaDePagamento(conta.empresa.id).catch((e) => (console.error("pagamento", conta.empresa.id, e), null));
  if (t && !t.assinatura) redirect("/app/resumo");
  const a = t?.assinatura;
  const sb = await supabaseServer();
  const [plano, multa] = a ? await Promise.all([sb.from("app_plans").select("nome").eq("slug", a.plan_slug).single(), sb.rpc("app_exit_fee", { p_sub: a.id })]) : [null, null];
  if (multa?.error) throw multa.error; // nunca deixar cancelar sem mostrar a multa
  return (
    <Pagamento voltouDoCartao={(await searchParams).cartao === "ok"} dados={t && a ? {
      plano: plano?.data?.nome ?? "", mensalidade: a.mensalidade, status: a.status, forma: a.forma_pagamento, gratisAte: a.gratis_ate, primeira: a.primeira_cobranca, fidelidadeAte: a.fidelidade_ate,
      cadastrado: !!a.gateway_id, jaPagou: t.jaPagou, multa: Number(multa?.data ?? 0),
      cobranca: t.atual && { valor: Math.round(t.atual.value * 100), vence: t.atual.dueDate, atrasada: t.atual.status !== "PENDING", fatura: t.atual.invoiceUrl ?? null, boleto: t.atual.bankSlipUrl ?? null },
      pix: t.pix && { codigo: t.pix.payload, imagem: t.pix.encodedImage },
    } : null} />
  );
}
