import "server-only";
import { redirect } from "next/navigation";
import { supabaseServer } from "../supabase/server";
import { ETAPAS, lerConfig, type ConfigCliente } from "./config";

export type Conta = {
  userId: string;
  telefone: string;
  empresa: { id: string; nome: string } | null;
  agente: { nome: string; status: string; config: ConfigCliente } | null;
};

/** Conta logada, com a empresa DELA. A equipe enxerga todas as empresas, por isso o filtro explícito. */
export async function lerConta(): Promise<Conta | null> {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const base = { userId: data.user.id, telefone: String(data.user.user_metadata?.whatsapp ?? "") };
  const { data: m, error } = await sb.from("company_members").select("company_id, companies(id, nome)").eq("user_id", data.user.id).maybeSingle();
  if (error) throw error;
  if (!m) return { ...base, empresa: null, agente: null };
  const { data: a, error: e2 } = await sb.from("company_agents").select("nome, status, config").eq("company_id", m.company_id).maybeSingle();
  if (e2) throw e2;
  const empresa = m.companies as unknown as { id: string; nome: string };
  return { ...base, empresa, agente: a ? { nome: a.nome, status: a.status, config: lerConfig(a.config) } : null };
}

/** Onde a pessoa parou. */
export function proximaRota(c: Conta): string {
  if (!c.empresa || !c.agente) return "/app/empresa";
  const n = c.agente.config.etapa;
  return n < ETAPAS.length ? `/app/personalizar/${ETAPAS[n]}` : "/app/resumo";
}

export async function exigirAgente() {
  const c = await lerConta();
  if (!c) redirect("/app/entrar");
  if (!c.empresa || !c.agente) redirect("/app/empresa");
  return c as Conta & { empresa: NonNullable<Conta["empresa"]>; agente: NonNullable<Conta["agente"]> };
}
