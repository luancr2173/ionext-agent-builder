import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { agentConfigSchema } from "@/lib/agent-config";
import { sha } from "@/lib/build/pipeline";
import { brl, buildLines, orderCode, parseFee, parseItems, sameOrder, summarize, type CatalogProduct, type OrderLine } from "@/lib/orders/calc";
import { canCharge, pixCode, pixProblems } from "@/lib/orders/pix";
import { checkReceipt, parseReading } from "@/lib/orders/receipt";
import { orderTimes } from "@/lib/orders/times";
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
  /** leitura = o que a IA copiou do arquivo que o cliente mandou */
  z.object({ acao: z.literal("comprovante"), jid: contact.jid, leitura: z.string().max(6000).default("") }),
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

  // chave Pix, taxa e tempos de entrega são lidos na hora: mudar no Builder vale sem reconstruir o agente
  const config = agentConfigSchema.safeParse(agent.config).data;
  const pix = config?.capabilities.includes("pix_charge") && !pixProblems(config.pix).length ? config.pix : null;

  const times = (delivery: string) => orderTimes(config?.orders, delivery);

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

    const tempo = times(delivery) ? ` Se ele perguntar quanto demora, o tempo aproximado depois do pedido confirmado é: ${times(delivery)}.` : "";

    // A IA às vezes recalcula o mesmo pedido quando o cliente confirma: vale o resumo que ele já viu
    const { data: seen, error: seenError } = await db.from("agent_orders").select("items, delivery, address, notes, delivery_fee_cents, draft_message_id")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "rascunho").gte("created_at", new Date(Date.now() - HORAS_VALIDADE * 3600_000).toISOString())
      .order("created_at", { ascending: false }).limit(1);
    if (seenError) return fail(seenError);
    const address = delivery === "entrega" ? p.endereco.trim() : "";
    if (seen?.[0] && sameOrder({ ...seen[0], items: seen[0].items as OrderLine[], feeCents: seen[0].delivery_fee_cents }, { items: r.lines, delivery, address, notes: p.observacao, feeCents: s.feeCents }))
      return say(seen[0].draft_message_id === p.messageId
        ? `Este pedido já foi calculado agora. Mostre o resumo ao cliente e pergunte se pode confirmar:\n${s.text}\n${tempo}`.trim()
        : `Nada mudou: é o mesmo resumo que o cliente já viu. Se a última mensagem dele confirma o pedido, use Registrar_Pedido agora, sem mostrar o resumo de novo. Se não confirma, responda ao que ele disse.\n${s.text}\n${tempo}`.trim());

    const old = await db.from("agent_orders").update({ status: "substituido" }).eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "rascunho");
    if (old.error) return fail(old.error);
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = orderCode((n) => randomInt(n));
      const { error: e } = await db.from("agent_orders").insert({
        agent_id: agent.id, code, contact_jid: p.jid, contact_phone: p.phone, contact_name: p.name, items: r.lines, total_cents: s.total, has_pending: s.pending, delivery_fee_cents: s.feeCents,
        delivery, address, notes: p.observacao.trim(), summary: s.text, draft_message_id: p.messageId,
      });
      if (!e) return say(`Pedido calculado, mas ainda NÃO registrado. Mostre este resumo ao cliente sem mudar nomes nem valores e pergunte se pode confirmar:\n${s.text}\nSó use Registrar_Pedido depois que ele responder confirmando.${tempo}`);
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
    const tempo = times(o.delivery);
    if (charge) return say(`Pedido registrado, e a equipe recebe o aviso agora. Logo depois da sua resposta, o sistema envia sozinho o Pix copia e cola de ${brl(o.total_cents)}. Diga ao cliente que o pedido foi anotado, que o Pix chega na próxima mensagem e que o pedido é confirmado e vai para o preparo depois que ele mandar o comprovante por aqui, em PDF ou print. Não escreva código nem chave Pix e não diga que o pagamento foi feito. ${tempo ? `Se ele perguntar quanto demora, o tempo aproximado, contado depois do comprovante conferido, é: ${tempo}.` : "Não prometa prazo."}`);
    return say(`Pedido registrado, e a equipe recebe o aviso agora. Não ofereça Pix agora: a equipe combina o pagamento. Diga ao cliente que a equipe vai confirmar o pedido e combinar o pagamento. Não diga quando isso acontece (nem "em instantes") nem que o pagamento foi feito.${tempo ? ` Informe o tempo aproximado, contado depois que a equipe confirmar: ${tempo}.` : ""}`);
  }

  if (p.acao === "reenviar_pix") {
    const { data: last, error } = await db.from("agent_orders").select("id, confirmed_at, pix_requested_at, paid_at")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "confirmado").order("confirmed_at", { ascending: false }).limit(1);
    if (error) return fail(error);
    const o = last?.[0];
    if (!o) return say("Pix NÃO enviado: este contato ainda não tem pedido confirmado. Monte o pedido com Calcular_Pedido e espere ele confirmar.");
    if (o.paid_at) return say("Pix NÃO enviado: o comprovante deste pedido já foi conferido e o pedido já está confirmado. Diga isso ao cliente.");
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

  // O texto vai para o agente como a mensagem do cliente. Sem comprovante, o fluxo trata o arquivo como antes.
  if (p.acao === "comprovante") {
    const r = parseReading(p.leitura);
    if (!pix || r?.comprovante === false) return NextResponse.json({ comprovante: false });
    const reply = (texto: string) => NextResponse.json({ comprovante: true, texto: `[O cliente enviou um comprovante de pagamento, e o sistema já conferiu. ${texto}]` });
    const { data, error } = await db.from("agent_orders").select("id, code, total_cents, confirmed_at, paid_at, delivery")
      .eq("agent_id", agent.id).eq("contact_jid", p.jid).eq("status", "confirmado").not("pix_requested_at", "is", null)
      .gte("confirmed_at", new Date(Date.now() - 2 * HORAS_VALIDADE * 3600_000).toISOString()).order("confirmed_at", { ascending: false }).limit(5);
    if (error) return fail(error);
    const open = (data ?? []).filter((o) => !o.paid_at);
    if (!r) {
      // o arquivo não abriu ou a IA está fora do ar: com pedido esperando pagamento, a equipe precisa saber
      if (!open.length) return NextResponse.json({ comprovante: false });
      const { error: e } = await db.from("agent_orders").update({ receipt_problem: "o cliente mandou um arquivo, e o sistema não conseguiu ler", notified_at: null, notice_claimed_at: null }).eq("id", open[0].id).is("paid_at", null);
      if (e) return fail(e);
      return NextResponse.json({ comprovante: true, texto: `[O cliente enviou uma foto ou um PDF, e o sistema não conseguiu abrir. O pedido ${open[0].code} ainda espera o pagamento e NÃO foi confirmado. Diga que o arquivo não abriu, peça para ele mandar de novo e avise que a equipe também vai conferir. Não confirme o pagamento.]` });
    }
    if (!open.length) return reply(data?.length
      ? `O pedido ${data[0].code} já estava com o pagamento conferido e confirmado. Diga isso ao cliente.`
      : "Não há pedido esperando pagamento deste contato. Agradeça, não confirme nada e pergunte a que pedido ele se refere.");

    const checks = open.map((o) => ({ o, check: checkReceipt(r, o, pix) }));
    const { o, check } = checks.find((c) => c.check.ok) ?? checks[0];
    let problems = check.ok ? [] : check.problems;
    if (check.ok) {
      // pago: a equipe recebe o aviso de que pode preparar, e o Pix não é mais enviado
      const paid = new Date().toISOString();
      const { data: done, error: e } = await db.from("agent_orders")
        .update({ paid_at: paid, receipt_id: check.id, receipt: r, receipt_problem: null, pix_sent_at: paid, notified_at: null, notice_claimed_at: null })
        .eq("id", o.id).is("paid_at", null).select("id");
      if (!e) return reply(done?.length
        ? `O comprovante bate com o pedido ${o.code}, de ${brl(Number(o.total_cents))}, e o pedido está CONFIRMADO. Agradeça e diga que o comprovante foi conferido e que o pedido está confirmado e vai para o preparo. ${times(o.delivery) ? `Informe também o tempo aproximado, contado a partir de agora: ${times(o.delivery)}. Diga que é uma estimativa e não some nem mude os números.` : "Não prometa prazo, nem com \"logo\" ou \"em breve\"."}`
        : `O pedido ${o.code} já estava com o pagamento conferido e confirmado. Diga isso ao cliente.`);
      if (e.code !== "23505") return fail(e);
      problems = ["este comprovante já foi usado em outro pedido"];
    }
    const saved = await db.from("agent_orders").update({ receipt: r, receipt_problem: problems.join("; "), notified_at: null, notice_claimed_at: null }).eq("id", o.id).is("paid_at", null);
    if (saved.error) return fail(saved.error);
    return reply(`O pedido ${o.code} NÃO foi confirmado. ${(!check.ok && check.client) || "O comprovante não pôde ser confirmado automaticamente: agradeça e diga que a equipe vai conferir. Não acuse o cliente nem explique o motivo."} Não diga que o pagamento foi aprovado nem que o pedido vai para o preparo.`);
  }

  if (p.acao === "avisos") {
    const { data, error } = await db.rpc("claim_order_notices", { p_agent_id: agent.id });
    if (error) return fail(error);
    const rows = (data ?? []) as { id: string; code: string; contact_name: string; contact_phone: string; summary: string; confirmation: string | null; total_cents: number; pix_requested_at: string | null; paid_at: string | null; delivery: string; receipt_id: string | null; receipt_problem: string | null }[];
    const total = (o: (typeof rows)[number]) => brl(Number(o.total_cents));
    const title = (o: (typeof rows)[number]) => o.paid_at ? `✅ Pedido ${o.code} confirmado: pode preparar` : o.receipt_problem ? `⚠️ Pedido ${o.code}: confira o comprovante` : `🧾 Novo pedido ${o.code}`;
    const next = (o: (typeof rows)[number]) =>
      o.paid_at ? `💠 Comprovante de ${total(o)} conferido.${times(o.delivery) ? `\n⏱️ Tempo informado ao cliente: ${times(o.delivery)}.` : ""}\nTransação: ${o.receipt_id}\nA conferência é do comprovante, e não do banco. Na dúvida, veja se o valor caiu antes de entregar.`
      : o.receipt_problem ? `O comprovante não liberou o pedido: ${o.receipt_problem}.\nNão prepare ainda. Veja no banco se ${total(o)} caiu e fale com o cliente.`
      : o.pix_requested_at ? `⏳ Aguardando o pagamento de ${total(o)} por Pix. Não prepare ainda: você recebe outro aviso quando o comprovante for conferido.`
      : "Falta a equipe confirmar com ele e combinar o pagamento.";
    // uma resposta em lista vira um item por pedido no n8n; lista vazia não segue adiante
    return NextResponse.json(rows.map((o) => ({
      id: o.id,
      texto: `${title(o)}\nCliente: ${o.contact_name || "sem nome"}${o.contact_phone ? ` (${o.contact_phone})` : ""}\n\n${o.summary}\n\n${o.paid_at || o.receipt_problem ? "" : `O cliente confirmou: "${o.confirmation ?? ""}"\n`}${next(o)}`,
    })));
  }

  const { error } = await db.from("agent_orders").update({ notified_at: new Date().toISOString() }).eq("agent_id", agent.id).eq("id", p.id);
  return error ? fail(error) : NextResponse.json({ ok: true });
}
