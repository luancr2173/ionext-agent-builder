import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/server";
import { embed, toPgVector } from "@/lib/embeddings";
import { sha } from "@/lib/build/pipeline";

/**
 * Endpoint chamado pelas tools Consultar_Catalogo / Consultar_Documentos no n8n.
 * Autenticação: cabeçalho x-agent-token (guardado só na credencial do n8n).
 * Cada token dá acesso apenas à base do próprio agente.
 */
const body = z.object({
  query: z.string().min(1).max(500),
  scope: z.enum(["catalog", "documents"]).optional(),
  refs: z.boolean().optional(), // agentes que montam pedidos precisam da ref do produto
  limit: z.number().int().min(1).max(15).optional(),
});

export async function POST(req: Request) {
  const token = req.headers.get("x-agent-token");
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "query obrigatória" }, { status: 400 });

  const db = supabaseAdmin();
  const { data: agent } = await db.from("agents").select("id, active").eq("search_token_hash", sha(token)).maybeSingle();
  if (!agent) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { query, scope, refs, limit = 8 } = parsed.data;
  const [vec] = await embed([query]).catch(() => [null]);
  const { data, error } = await db.rpc("match_knowledge", {
    p_agent_id: agent.id,
    p_query_embedding: toPgVector(vec),
    p_query_text: query,
    p_match_count: limit,
    p_source_kind: scope === "catalog" ? "catalog_pdf" : scope === "documents" ? "document" : null,
  });
  if (error) return NextResponse.json({ error: "falha na busca" }, { status: 500 });

  const results = (data ?? []) as { id: string; kind: string; title: string | null; content: string; score: number }[];
  // texto pronto para o agente ler
  const text = results.length
    ? results.map((r, i) => `${i + 1}. ${r.kind === "product" ? "[produto] " : ""}${refs && r.kind === "product" ? `[ref ${r.id.slice(0, 8)}] ` : ""}${r.content}`).join("\n\n")
    : "Nenhum resultado encontrado na base para esta consulta. Não invente: diga ao cliente que vai confirmar a informação.";
  return NextResponse.json({ query, count: results.length, results: text });
}
