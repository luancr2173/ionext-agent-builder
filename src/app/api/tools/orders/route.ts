import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { agentConfigSchema } from "@/lib/agent-config";
import { sha } from "@/lib/build/pipeline";
import { brl, buildLines, orderCode, parseFee, parseItems, sameOrder, summarize, type CatalogProduct, type OrderLine } from "@/lib/orders/calc";
import { canCharge, pixCode, pixProblems } from "@/lib/orders/pix";
import { supabaseAdmin } from "@/lib/supabase/server";

/**
 * Pedidos dos agentes (tools Calcular_Pedido e Registrar_Pedido, o aviso à equipe e o Pix).
 * Autenticação: x-agent-token, igual à busca no catálogo. Contato e id da mensagem vêm do fluxo, não da IA.
 * Problemas que a IA pode resolver voltam com status 200 e a instrução em "resultado".
 */
const contact = { jid: z.string().min(3).max(120), messageId: z.string().min(1).max(120) };
const body = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("calcular"), ...contact, phone: z.string().max(40).default(""), name: z.string().max(120).default(""),
    itens: z.string().max(6000), entrega: z.string().max(40).default(""), endereco: z.string().max(400).default(""), observacao: z.string().max(400).default(""),
  }),
  z.object({ acao: z.literal("registrar"), ...contact, confirmacao: z.string().max(400).default(""), /** o fluxo deste agente sabe enviar o Pix */ pix: z.boolean().default(false) }),
  z.object({ acao: z.literal("reenviar_pix"), ...contact }),
  z.object({ acao: z.literal("pix"), jid: contact.jid }),
  z.object({ acao: z.literal("pix_enviado"), id: z.string().uuid(), parte: z.enum(["aviso", "codigo"]) }),
  z.object({ acao: z.literal("avisos") }),
  z.object({ acao: z.literal("avisado"), id: z.string().uuid() }),
]);
const HORAS_VALIDADE = 24;
const say = (resultado: string) => NextResponse.json({ resultado });

export async function POST(req: Request) {
  const token = req.headers.get("x-agent-token");
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = supabaseAdmin();
  const { data: agent } = await db.from("agents").select("id, config").eq("search_token_hash", sha(token)).maybeSingle();
  if (!agent) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "pedido inválido", resultado: "Dados do pedido incompletos. Confira itens e quantidades e tente de novo." }, { status: 400 });
  const p = parsed.data;
  const fail = (e: unknown) => {
    console.error("orders", e);
    return NextResponse.json({ error: "falha no pedido", resultado: "O pedido não foi salvo por um problema técnico. Diga ao cliente que a equipe vai confirmar por aqui." }, { status: 500 });
  };

  // chave Pix e taxa de entrega são lidas na hora: mudar no Builder vale sem reconstruir o agente
  const config = agentConfigSchema.safeParse(agent.config).data;
  const pix = config?.capabilities.includes("pix_charge") && !pixProblems(config.pix).length ? config.pix : null;

  if (p.acao === "calcular") {
    const { items, errors } = parseItems(p.itens);
    if (errors.length) return say(`Pedido não calculado. ${errors.join(" ")}`);
    const entrega = p.entrega.toLowerCase();
    const delivery = entrega.startsWith("entreg") ? "entrega" : entrega.startsWith("retir") ? "retirada" : "a_combinar";
    if (delivery === "entrega" && p.endereco.trim().length < 5) return say("Pedido não calculado. Falta o endereço de entrega: pergunte ao cliente.");

    const { data: products, error } = await db.from("knowledge_items").select("id, title, data, knowledge_sources!inner(status)")
      .eq("agent_id", agent.id).eq("kind", "product").eq("knowledge_sources.status", "ready")
      // a ref é o começo do id: busca a faixa de ids que começa com ela
      .or([...new Set(items.map((i) => i.ref))].map((r) => `and(id.gte.${r}-0000-0000-0000-000000000000,id.lte.${r}-ffff-ffff-ffff-ffffffffffff)`).join(","));
    if (error) return fail(error);
    const catalog = new Map<string, CatalogProduct>();
    for (const x of products ?? []) {
      const ref = String(x.id).slice(0, 8);
      if (catalog.has(ref)) return say(`Pedido não calculado: a ref ${ref} serve para mais de um produto. Diga ao cliente que a equipe vai confirmar este item.`);
      catalog.set(ref, { ref, title: x.title ?? "Produto", price: (x.data as { price?: string } | null)?.price });
    }
    const r = buildLines(items, catalog);
    if (r.errors.length) return say(`Pedido não calculado. ${r.errors.join(" ")}`);
    const s = summarize(r.lines, { delivery, address: p.endereco.trim(), notes: p.observacao.trim(), feeCents: parseFee(config?.orders.deliveryFee ?? "") ?? null });

    // A IA às vezes recalcula o mesmo pedido quando o cliente confirma: vale o resumo que ele já viu
    const { data: seen, error: seenError } = await db.from("agent_orders").select("items, delivery, address, notes, delivery_fee_cents, draft_message_id")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "rascunho").gte("created_at", new Date(Date.now() - HORAS_VALIDADE * 3600_000).toISOString())
      .order("created_at", { ascending: false }).limit(1);
    if (seenError) return fail(seenError);
    const address = delivery === "entrega" ? p.endereco.trim() : "";
    if (seen?.[0] && sameOrder({ ...seen[0], items: seen[0].items as OrderLine[], feeCents: seen[0].delivery_fee_cents }, { items: r.lines, delivery, address, notes: p.observacao, feeCents: s.feeCents }))
      return say(seen[0].draft_message_id === p.messageId
        ? `Este pedido já foi calculado agora. Mostre o resumo ao cliente e pergunte se pode confirmar:\n${s.text}`
        : `Nada mudou: é o mesmo resumo que o cliente já viu. Se a última mensagem dele confirma o pedido, use Registrar_Pedido agora, sem mostrar o resumo de novo. Se não confirma, responda ao que ele disse.\n${s.text}`);

    const old = await db.from("agent_orders").update({ status: "substituido" }).eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "rascunho");
    if (old.error) return fail(old.error);
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = orderCode((n) => randomInt(n));
      const { error: e } = await db.from("agent_orders").insert({
        agent_id: agent.id, code, contact_jid: p.jid, contact_phone: p.phone, contact_name: p.name, items: r.lines, total_cents: s.total, has_pending: s.pending, delivery_fee_cents: s.feeCents,
        delivery, address, notes: p.observacao.trim(), summary: s.text, draft_message_id: p.messageId,
      });
      if (!e) return say(`Pedido calculado, mas ainda NÃO registrado. Mostre este resumo ao cliente sem mudar nomes nem valores e pergunte se pode confirmar:\n${s.text}\nSó use Registrar_Pedido depois que ele responder confirmando.`);
      if (e.code !== "23505") return fail(e);
    }
    return fail("código repetido");
  }

  if (p.acao === "registrar") {
    // a memória do agente não guarda o retorno das tools: vale o último resumo deste contato
    const { data: last, error } = await db.from("agent_orders").select("id, status, draft_message_id, created_at, total_cents, has_pending, delivery, delivery_fee_cents")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).in("status", ["rascunho", "confirmado"]).order("created_at", { ascending: false }).limit(1);
    if (error) return fail(error);
    const o = last?.[0];
    if (!o) return say("Pedido NÃO registrado: ainda não há resumo para este contato. Use Calcular_Pedido e mostre o resumo.");
    if (o.status === "confirmado") return say("O último pedido deste contato já estava registrado e a equipe já foi avisada. Não registre de novo. Se é um pedido novo, use Calcular_Pedido.");
    if (o.draft_message_id === p.messageId) return say("Pedido NÃO registrado: o cliente ainda não viu o resumo. Mostre o resumo e espere ele responder confirmando.");
    if (Date.now() - new Date(o.created_at).getTime() > HORAS_VALIDADE * 3600_000) return say("Pedido NÃO registrado: o resumo tem mais de 24 horas e o preço pode ter mudado. Use Calcular_Pedido de novo e confirme com o cliente.");
    if (!p.confirmacao.trim()) return say("Pedido NÃO registrado: falta a frase em que o cliente confirmou. Se ele não confirmou, pergunte.");
    const charge = p.pix && !!pix && canCharge(o);
    const { data: done, error: e } = await db.from("agent_orders").update({ status: "confirmado", confirmation: p.confirmacao.trim(), confirmed_at: new Date().toISOString(), ...(charge ? { pix_requested_at: new Date().toISOString() } : {}) })
      .eq("id", o.id).eq("status", "rascunho").select("id");
    if (e) return fail(e);
    if (!done?.length) return say("Este pedido já foi tratado. Não registre de novo.");
    if (charge) return say(`Pedido registrado, e a equipe recebe o aviso agora. Logo depois da sua resposta, o sistema envia sozinho o Pix copia e cola de ${brl(o.total_cents)}. Diga ao cliente que o pedido foi registrado, que o Pix chega na próxima mensagem e que ele pode mandar o comprovante por aqui para a equipe conferir. Não escreva código nem chave Pix, não prometa prazo e não diga que o pagamento foi feito.`);
    return say("Pedido registrado, e a equipe recebe o aviso agora. Não ofereça Pix agora: a equipe combina o pagamento. Diga ao cliente que a equipe vai confirmar o pedido e combinar o pagamento. Não diga quando isso acontece (nem \"em instantes\") nem que o pagamento foi feito.");
  }

  if (p.acao === "reenviar_pix") {
    const { data: last, error } = await db.from("agent_orders").select("id, confirmed_at, pix_requested_at")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "confirmado").order("confirmed_at", { ascending: false }).limit(1);
    if (error) return fail(error);
    const o = last?.[0];
    if (!o) return say("Pix NÃO enviado: este contato ainda não tem pedido confirmado. Monte o pedido com Calcular_Pedido e espere ele confirmar.");
    if (!pix || !o.pix_requested_at) return say("Pix NÃO enviado: a equipe combina o pagamento deste pedido. Diga isso ao cliente, sem prometer prazo.");
    if (Date.now() - new Date(o.confirmed_at).getTime() > HORAS_VALIDADE * 3600_000) return say("Pix NÃO enviado: o pedido tem mais de 24 horas. Diga que a equipe vai confirmar o pagamento com ele.");
    const { error: e } = await db.from("agent_orders").update({ pix_sent_at: null, pix_claimed_at: null }).eq("id", o.id);
    if (e) return fail(e);
    return say("O sistema envia o Pix copia e cola de novo logo depois da sua resposta. Diga só que o código chega na próxima mensagem. Não escreva código nem chave Pix.");
  }

  // O fluxo envia ao cliente: um aviso e, em mensagem separada, só o código, para copiar com um toque
  if (p.acao === "pix") {
    if (!pix) return NextResponse.json([]);
    const { data, error } = await db.rpc("claim_order_pix", { p_agent_id: agent.id, p_jid: p.jid });
    if (error) return fail(error);
    const o = (data as { id: string; code: string; total_cents: number }[] | null)?.[0];
    if (!o) return NextResponse.json([]);
    const code = pixCode(pix, Number(o.total_cents), `PEDIDO${o.code}`);
    const saved = await db.from("agent_orders").update({ pix_code: code }).eq("id", o.id);
    if (saved.error) return fail(saved.error);
    return NextResponse.json([
      { id: o.id, parte: "aviso", texto: `Pix do pedido ${o.code}: ${brl(Number(o.total_cents))}\nRecebedor: ${pix.receiverName.trim()}\n\nCopie o código da próxima mensagem e cole no app do seu banco, em Pix copia e cola. Confira o nome do recebedor antes de pagar.` },
      { id: o.id, parte: "codigo", texto: code },
    ]);
  }

  if (p.acao === "pix_enviado") {
    if (p.parte === "aviso") return NextResponse.json({ ok: true }); // só vale quando o código chegou
    const { error } = await db.from("agent_orders").update({ pix_sent_at: new Date().toISOString() }).eq("agent_id", agent.id).eq("id", p.id);
    return error ? fail(error) : NextResponse.json({ ok: true });
  }

  if (p.acao === "avisos") {
    const { data, error } = await db.rpc("claim_order_notices", { p_agent_id: agent.id });
    if (error) return fail(error);
    const rows = (data ?? []) as { id: string; code: string; contact_name: string; contact_phone: string; summary: string; confirmation: string | null; total_cents: number; pix_requested_at: string | null }[];
    // uma resposta em lista vira um item por pedido no n8n; lista vazia não segue adiante
    return NextResponse.json(rows.map((o) => ({
      id: o.id,
      texto: `🧾 Novo pedido ${o.code}\nCliente: ${o.contact_name || "sem nome"}${o.contact_phone ? ` (${o.contact_phone})` : ""}\n\n${o.summary}\n\nO cliente confirmou: "${o.confirmation ?? ""}"\n${o.pix_requested_at ? `💠 O cliente recebe agora o Pix de ${brl(Number(o.total_cents))}. Antes de entregar, confira no banco se o valor caiu: comprovante pode ser falso.` : "Falta a equipe confirmar com ele e combinar o pagamento."}`,
    })));
  }

  const { error } = await db.from("agent_orders").update({ notified_at: new Date().toISOString() }).eq("agent_id", agent.id).eq("id", p.id);
  return error ? fail(error) : NextResponse.json({ ok: true });
}
