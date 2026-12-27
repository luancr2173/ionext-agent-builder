import "server-only";
import { randomUUID } from "node:crypto";
import { agentConfigSchema, type AgentConfig } from "../agent-config";
import { upsertClient } from "../clients";
import { HttpError, supabaseAdmin, type requireUser } from "../supabase/server";
import { NOME_FAQ, aplicarCampos, camposDoCadastro, catalogoDaEmpresa, mudancas, novaConfig, pendencias, type Cadastro, type Campo, type Mudanca } from "./builder";
import { configCliente } from "./config";

type Sessao = Awaited<ReturnType<typeof requireUser>>;
type Linha = {
  id: string; company_id: string; nome: string; status: string; config: unknown; importado: Cadastro | null; atualizado_em: string;
  builder_agent_id: string | null; evolution_instance: string | null; companies: { nome: string; company_members: { user_id: string }[] };
};
type Agente = { id: string; name: string; status: string; config: unknown; n8n_workflow_id: string | null; updated_at: string };

export type ClienteDoApp = {
  id: string; empresa: string; nome: string; etapa: number;
  /** preenchendo: ainda no app · fila: entra na próxima · mudou: espera o ok da equipe · removido: o agente foi excluído do Builder */
  situacao: "preenchendo" | "fila" | "em_dia" | "mudou" | "removido" | "outra_pessoa" | "erro";
  agenteId: string | null; implantado: boolean; pendencias: string[]; mudancas: Mudanca[]; versao: string; erro?: string;
};

const COLUNAS = "id, company_id, nome, status, config, importado, atualizado_em, builder_agent_id, evolution_instance, companies(nome, company_members(user_id))";
const POR_VEZ = 5; // cada cadastro novo pode trazer um PDF para processar

function cadastro(l: Linha): Cadastro | null {
  const c = configCliente.safeParse(l.config);
  return c.success ? { nome: l.nome, empresa: l.companies.nome, config: c.data } : null;
}
/** A cópia guardada passa pelo mesmo leitor, para um campo novo no app não parecer mudança do cliente. */
const copia = (l: Linha): Cadastro => ({ ...l.importado!, config: configCliente.parse(l.importado!.config) });

/** Troca o arquivo que veio do app, sem tocar nos que a equipe enviou. Devolve a fonte a processar. */
async function trocarFonte(userId: string, agentId: string, kind: "catalog_pdf" | "document", novo: { nome: string; de?: string; texto?: string } | null): Promise<string[]> {
  const db = supabaseAdmin();
  const { data: velhas, error: e0 } = await db.from("knowledge_sources").select("id, storage_path").eq("agent_id", agentId).eq("kind", kind).like("storage_path", "%/app-%");
  if (e0) throw e0;
  let fonte: string | null = null;
  if (novo) {
    fonte = randomUUID();
    const caminho = `${userId}/${agentId}/app-${fonte}.${kind === "catalog_pdf" ? "pdf" : "txt"}`;
    const { error: falha } = novo.de
      ? await db.storage.from("knowledge").copy(novo.de, caminho)
      : await db.storage.from("knowledge").upload(caminho, Buffer.from(novo.texto ?? "", "utf8"), { contentType: "text/plain; charset=utf-8" });
    if (falha) throw new Error(`Não consegui trazer o arquivo ${novo.nome}: ${falha.message}`);
    const { error } = await db.from("knowledge_sources").insert({ id: fonte, agent_id: agentId, owner_id: userId, kind, name: novo.nome, status: "uploaded", storage_path: caminho });
    if (error) throw error;
  }
  if (velhas.length) {
    const { error } = await db.from("knowledge_sources").delete().in("id", velhas.map((v) => v.id));
    if (error) throw error;
    await db.storage.from("knowledge").remove(velhas.map((v) => v.storage_path as string));
  }
  return fonte ? [fonte] : [];
}

async function levarArquivos(userId: string, agentId: string, l: Linha, agora: Cadastro, quais: readonly Campo[]) {
  const campos = camposDoCadastro(agora);
  const fontes: string[] = [];
  if (quais.includes("catalogo")) {
    const pdf = campos.catalogo;
    if (pdf && !catalogoDaEmpresa(pdf.caminho, l.companies.company_members.map((m) => m.user_id))) throw new Error("O PDF do cadastro não pertence a esta empresa.");
    fontes.push(...(await trocarFonte(userId, agentId, "catalog_pdf", pdf && { nome: pdf.nome, de: pdf.caminho })));
  }
  if (quais.includes("perguntas")) fontes.push(...(await trocarFonte(userId, agentId, "document", campos.perguntas ? { nome: NOME_FAQ, texto: campos.perguntas } : null)));
  return fontes;
}

/** Cria o rascunho. Quem marca `importado` primeiro é quem cria: duas telas abertas não duplicam o agente. */
async function criar({ sb, user }: Sessao, l: Linha, agora: Cadastro): Promise<{ agente: Agente; fontes: string[] } | null> {
  const db = supabaseAdmin();
  const reserva = db.from("company_agents").update({ importado: agora }).eq("id", l.id).is("builder_agent_id", null);
  const { data: minha, error: e1 } = await (l.importado ? reserva : reserva.is("importado", null)).select("id");
  if (e1) throw e1;
  if (!minha.length) return null;
  let agente: Agente | null = null;
  try {
    const config = agentConfigSchema.parse(novaConfig(agora, l.evolution_instance ?? ""));
    const clientId = await upsertClient(sb, user.id, config.identity.clientName, config.identity.segment);
    const { data, error } = await sb.from("agents").insert({ owner_id: user.id, client_id: clientId, name: config.identity.agentName, config })
      .select("id, name, status, config, n8n_workflow_id, updated_at").single();
    if (error) throw error;
    agente = data as Agente;
    const fontes = await levarArquivos(user.id, agente.id, l, agora, ["catalogo", "perguntas"]);
    const { data: ligado, error: e2 } = await db.from("company_agents").update({ builder_agent_id: agente.id }).eq("id", l.id).is("builder_agent_id", null).select("id");
    if (e2) throw e2;
    if (!ligado.length) throw new Error("Este cadastro já foi trazido em outra tela.");
    return { agente, fontes };
  } catch (e) {
    if (agente) await sb.from("agents").delete().eq("id", agente.id);
    await db.from("company_agents").update({ importado: l.importado }).eq("id", l.id).is("builder_agent_id", null);
    throw e;
  }
}

async function aplicar({ sb, user }: Sessao, l: Linha, agora: Cadastro, agente: Agente, quais: readonly Campo[]) {
  const config: AgentConfig = agentConfigSchema.parse(aplicarCampos(agentConfigSchema.parse(agente.config), camposDoCadastro(agora), quais));
  // arquivos primeiro: se o PDF falhar, nada fica pela metade na configuração
  const fontes = await levarArquivos(user.id, agente.id, l, agora, quais);
  const clientId = await upsertClient(sb, user.id, config.identity.clientName, config.identity.segment);
  const { data, error } = await sb.from("agents")
    .update({ config, name: config.identity.agentName, client_id: clientId, updated_at: new Date().toISOString() })
    .eq("id", agente.id).eq("updated_at", agente.updated_at).select("id");
  if (error) throw error;
  if (!data.length) throw new HttpError(409, "O agente foi alterado em outra tela. Atualize a página e tente de novo.");
  const { error: e2 } = await supabaseAdmin().from("company_agents").update({ importado: agora }).eq("id", l.id);
  if (e2) throw e2;
  return { config, fontes };
}

async function agentesDe({ sb }: Sessao, linhas: Linha[]) {
  const ids = linhas.map((l) => l.builder_agent_id).filter((x): x is string => !!x);
  if (!ids.length) return new Map<string, Agente>();
  const { data, error } = await sb.from("agents").select("id, name, status, config, n8n_workflow_id, updated_at").in("id", ids);
  if (error) throw error;
  return new Map((data as Agente[]).map((a) => [a.id, a]));
}

/**
 * Traz os cadastros prontos e as mudanças de quem ainda não foi implantado.
 * Agente implantado só muda com o ok da equipe: taxa e chave Pix valem assim que são salvas.
 */
export async function sincronizar(s: Sessao): Promise<{ clientes: ClienteDoApp[]; fontes: string[]; trazidos: number }> {
  const { data, error } = await s.sb.from("company_agents").select(COLUNAS).neq("status", "encerrado").order("criado_em", { ascending: false });
  if (error) throw error;
  const linhas = data as unknown as Linha[];
  const agentes = await agentesDe(s, linhas);
  const fontes: string[] = [];
  const clientes: ClienteDoApp[] = [];
  let trazidos = 0, vagas = POR_VEZ;
  for (const l of linhas) {
    const agora = cadastro(l);
    const item: ClienteDoApp = {
      id: l.id, empresa: l.companies.nome, nome: l.nome, etapa: agora?.config.etapa ?? 0, situacao: "preenchendo", agenteId: l.builder_agent_id,
      implantado: false, pendencias: [], mudancas: [], versao: l.atualizado_em,
    };
    clientes.push(item);
    try {
      if (!agora) { if (l.importado) Object.assign(item, { situacao: "erro", erro: "O cadastro no app está ilegível." }); continue; }
      let agente = l.builder_agent_id ? agentes.get(l.builder_agent_id) : undefined;
      if (!l.builder_agent_id) {
        if (l.importado) { item.situacao = "removido"; continue; }
        if (agora.config.etapa < 5) continue;
        if (vagas-- <= 0) { item.situacao = "fila"; continue; }
        const r = await criar(s, l, agora);
        if (!r) { item.situacao = "fila"; continue; }
        agente = r.agente;
        fontes.push(...r.fontes);
        trazidos++;
      } else if (!agente) { item.situacao = "outra_pessoa"; continue; }
      else if (l.importado) {
        const lista = mudancas(copia(l), agora, agentConfigSchema.parse(agente.config));
        const livre = !agente.n8n_workflow_id && agente.status !== "building" && !lista.some((m) => m.editado);
        if (lista.length && livre) {
          const r = await aplicar(s, l, agora, agente, lista.map((m) => m.campo));
          agente = { ...agente, config: r.config };
          fontes.push(...r.fontes);
          trazidos++;
        } else item.mudancas = lista;
      }
      Object.assign(item, {
        agenteId: agente.id, implantado: !!agente.n8n_workflow_id, situacao: item.mudancas.length ? "mudou" : "em_dia",
        pendencias: pendencias(agora, agentConfigSchema.parse(agente.config)),
      });
    } catch (e) {
      console.error("app-clients", l.id, e);
      Object.assign(item, { situacao: "erro", erro: (e as Error).message });
    }
  }
  return { clientes, fontes, trazidos };
}

/** A equipe decidiu: aplica os campos marcados; os outros ficam como estão no Builder e não voltam a aparecer. */
export async function decidir(s: Sessao, id: string, versao: string, escolhidos: string[]) {
  const { data, error } = await s.sb.from("company_agents").select(COLUNAS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Cadastro não encontrado");
  const l = data as unknown as Linha;
  const agora = cadastro(l);
  if (!agora || !l.importado) throw new HttpError(409, "Este cadastro ainda não está no Builder.");
  if (l.atualizado_em !== versao) throw new HttpError(409, "O cliente mudou o cadastro de novo. Confira a lista atualizada.");
  const agente = l.builder_agent_id ? (await agentesDe(s, [l])).get(l.builder_agent_id) : undefined;
  if (!agente) throw new HttpError(404, "Agente não encontrado");
  if (agente.status === "building") throw new HttpError(409, "O agente está em construção. Espere terminar.");
  const quais = mudancas(copia(l), agora, agentConfigSchema.parse(agente.config)).map((m) => m.campo).filter((c) => escolhidos.includes(c));
  return aplicar(s, l, agora, agente, quais);
}

/** Traz de novo um cadastro cujo agente foi excluído do Builder. */
export async function trazerDeNovo(s: Sessao, id: string) {
  const { data, error } = await s.sb.from("company_agents").select(COLUNAS).eq("id", id).maybeSingle();
  if (error) throw error;
  const l = data as unknown as Linha | null;
  const agora = l && cadastro(l);
  if (!l || !agora) throw new HttpError(404, "Cadastro não encontrado");
  const r = await criar(s, l, agora);
  if (!r) throw new HttpError(409, "Este cadastro já está no Builder.");
  return { agenteId: r.agente.id, fontes: r.fontes };
}
