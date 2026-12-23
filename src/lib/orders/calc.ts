/** Cálculo de pedidos. Tudo em centavos e sem IA: preço vem do catálogo, a conta é daqui. */
export type CatalogProduct = { ref: string; title: string; price?: string };
export type OrderLine = { ref: string; name: string; qty: number; unit: string; note: string; unitCents: number | null; totalCents: number | null };
export type Delivery = "entrega" | "retirada" | "a_combinar";

const UNITS: Record<string, string> = {
  un: "un", und: "un", unid: "un", unidade: "un", unidades: "un", peca: "un", pecas: "un", pc: "un",
  kg: "kg", quilo: "kg", quilos: "kg", kilo: "kg", kilos: "kg", g: "g", grama: "g", gramas: "g",
  l: "l", lt: "l", litro: "l", litros: "l", ml: "ml", m: "m", metro: "m", metros: "m", m2: "m²", "m²": "m²", m3: "m³", "m³": "m³", cm: "cm",
  cx: "caixa", caixa: "caixa", caixas: "caixa", pct: "pacote", pacote: "pacote", pacotes: "pacote", duzia: "dúzia", duzias: "dúzia",
  par: "par", pares: "par", hora: "hora", horas: "hora", h: "hora", cento: "cento",
};
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
export const unitOf = (s: string) => UNITS[plain(s).replace(/\.$/, "")] ?? (plain(s) || "un");

/** Lê o preço do catálogo só quando é um valor único e claro. Qualquer dúvida vira "a confirmar". */
export function parsePrice(raw?: string): { cents: number; unit: string } | null {
  const s = plain(raw ?? "");
  if (!s || /(a partir|desde|consult|sob |ate |entre|promo|de .* por|parcel|\d\s*x\s|\d+x|%|us\$|usd|€|eur)/.test(s)) return null;
  const nums = s.match(/\d+(?:[.,\s]\d+)*/g) ?? [];
  if (nums.length !== 1) return null;
  const n = nums[0].replace(/\s/g, "");
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(n) ?? /^(\d+)\.(\d{2})$/.exec(n);
  if (!m) return null;
  const cents = Number(m[1].replace(/\./g, "")) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  if (!cents) return null;
  const rest = s.replace(nums[0], " ").replace(/r\$|reais|real|cada|por|[/():-]|\bo\b|\ba\b/g, " ").replace(/\s+/g, " ").trim();
  if (rest && !(rest in UNITS)) return null; // "m2" traria outro número e já caiu acima
  return { cents, unit: rest ? UNITS[rest] : "un" };
}

export type ParsedItem = { ref: string; qty: number; unit: string; note: string };
/** Uma linha por item: ref | quantidade | unidade | observação */
export function parseItems(text: string): { items: ParsedItem[]; errors: string[] } {
  const items: ParsedItem[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) errors.push("Nenhum item informado.");
  if (lines.length > 50) errors.push("O pedido pode ter até 50 itens.");
  for (const line of lines.slice(0, 50)) {
    const [ref = "", q = "", unit = "", ...note] = line.split("|").map((x) => x.trim());
    const qty = /^\d{1,5}([.,]\d{1,3})?$/.test(q) ? Number(q.replace(",", ".")) : NaN;
    if (!/^[0-9a-f]{8}$/i.test(ref)) errors.push(`"${line.slice(0, 60)}": falta a ref do produto, que vem em Consultar_Catalogo.`);
    else if (!(qty > 0)) errors.push(`"${line.slice(0, 60)}": quantidade inválida. Pergunte ao cliente quantos ele quer.`);
    else items.push({ ref: ref.toLowerCase(), qty, unit: unitOf(unit), note: note.join(" ").slice(0, 200) });
  }
  return { items, errors };
}

export function buildLines(items: ParsedItem[], catalog: Map<string, CatalogProduct>): { lines: OrderLine[]; errors: string[] } {
  const errors: string[] = [];
  const lines: OrderLine[] = [];
  for (const i of items) {
    const p = catalog.get(i.ref);
    if (!p) { errors.push(`A ref ${i.ref} não existe no catálogo. Consulte o catálogo de novo e use a ref certa.`); continue; }
    const price = parsePrice(p.price);
    if (price && price.unit !== i.unit) { errors.push(`${p.title} é vendido por ${price.unit}. Pergunte a quantidade em ${price.unit}.`); continue; }
    if (i.unit === "un" && !Number.isInteger(i.qty)) { errors.push(`${p.title}: quantidade em unidades precisa ser um número inteiro.`); continue; }
    lines.push({ ref: i.ref, name: p.title, qty: i.qty, unit: i.unit, note: i.note, unitCents: price?.cents ?? null, totalCents: price ? Math.round(price.cents * i.qty) : null });
  }
  return { lines, errors };
}

export const brl = (cents: number) => `R$ ${Math.floor(cents / 100).toString().replace(/\B(?=(\d{3})+$)/g, ".")},${String(cents % 100).padStart(2, "0")}`;
const qtyText = (l: OrderLine) => (l.unit === "un" ? `${l.qty}x` : `${String(l.qty).replace(".", ",")} ${l.unit} de`);

export function summarize(lines: OrderLine[], o: { delivery: Delivery; address: string; notes: string; feeCents?: number | null }) {
  const items = lines.reduce((a, l) => a + (l.totalCents ?? 0), 0);
  const fee = o.delivery === "entrega" ? (o.feeCents ?? null) : null;
  const total = items + (fee ?? 0);
  const pending = lines.some((l) => l.totalCents === null);
  const text = [
    ...lines.map((l) => `• ${qtyText(l)} ${l.name}: ${l.totalCents === null ? "preço a confirmar" : brl(l.totalCents)}${l.note ? ` (${l.note})` : ""}`),
    fee !== null ? `Taxa de entrega: ${fee ? brl(fee) : "grátis"}` : "",
    items ? `${pending ? (fee ? "Total parcial, com a entrega" : "Total dos itens com preço") : "Total"}: ${brl(total)}` : "Total: a confirmar",
    o.delivery === "entrega" ? `Entrega: ${o.address}${fee === null ? " (taxa de entrega a confirmar)" : ""}` : o.delivery === "retirada" ? "Retirada no local" : "",
    o.notes ? `Observação: ${o.notes}` : "",
  ].filter(Boolean).join("\n");
  return { total, pending, text, feeCents: fee };
}

/** Taxa de entrega digitada no Builder. Vazio = a confirmar (null); texto que não é valor = undefined. */
export function parseFee(raw: string): number | null | undefined {
  const s = raw.trim().replace(/^r\$\s*/i, "");
  if (!s) return null;
  const m = /^(\d{1,4})(?:[.,](\d{1,2}))?$/.exec(s);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0")) : undefined;
}

type Comparable = { items: OrderLine[]; delivery: string; address: string; notes: string; feeCents?: number | null };
/** Mesmo pedido, ignorando acento, maiúscula, pontuação e a ordem dos itens. */
export function sameOrder(a: Comparable, b: Comparable) {
  const t = (s: string) => plain(s).replace(/[^a-z0-9]+/g, " ").trim();
  const key = (o: Comparable) => JSON.stringify([
    o.items.map((l) => [l.ref, l.qty, l.unit, l.unitCents, t(l.note)].join("|")).sort(), o.delivery, t(o.address), t(o.notes), o.feeCents ?? null,
  ]);
  return key(a) === key(b);
}

/** Código curto, sem letras e números parecidos. */
export function orderCode(random: (max: number) => number) {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 5 }, () => abc[random(abc.length)]).join("");
}
