import { describe, expect, it } from "vitest";
import { brl, buildLines, parseFee, parseItems, parsePrice, sameOrder, summarize } from "./calc";

const cat = new Map([
  ["aaaaaaaa", { ref: "aaaaaaaa", title: "Pizza grande", price: "R$ 59,90" }],
  ["bbbbbbbb", { ref: "bbbbbbbb", title: "Picanha", price: "R$ 89,90/kg" }],
  ["cccccccc", { ref: "cccccccc", title: "Bolo sob encomenda", price: "a partir de R$ 80,00" }],
]);

describe("pedidos", () => {
  it("só aceita preço único e claro", () => {
    expect(parsePrice("R$ 59,90")).toEqual({ cents: 5990, unit: "un" });
    expect(parsePrice("R$ 1.250,00")).toEqual({ cents: 125000, unit: "un" });
    expect(parsePrice("49.90")).toEqual({ cents: 4990, unit: "un" });
    expect(parsePrice("R$ 1.250")).toEqual({ cents: 125000, unit: "un" });
    expect(parsePrice("120 reais")).toEqual({ cents: 12000, unit: "un" });
    expect(parsePrice("R$ 89,90/kg")).toEqual({ cents: 8990, unit: "kg" });
    for (const p of [undefined, "", "a partir de R$ 80,00", "R$ 10,00 / R$ 12,00", "3x de R$ 40,00", "de R$ 90 por R$ 70", "sob consulta", "US$ 10,00", "R$ 10,00 atacado", "R$ 0,00", "R$ 12,345"]) expect(parsePrice(p), String(p)).toBeNull();
  });
  it("soma sem erro de centavos", () => {
    const { lines, errors } = buildLines(parseItems("aaaaaaaa | 3 | un | sem cebola\nbbbbbbbb | 1,5 | quilos").items, cat);
    expect(errors).toEqual([]);
    const s = summarize(lines, { delivery: "entrega", address: "Asa Norte, 405", notes: "" });
    expect(s.total).toBe(17970 + 13485);
    expect(s.text).toContain("Total: R$ 314,55");
    expect(s.text).toContain("3x Pizza grande: R$ 179,70 (sem cebola)");
    expect(s.text).toContain("taxa de entrega a confirmar");
  });
  it("item sem preço claro fica a confirmar e não entra no total", () => {
    const s = summarize(buildLines(parseItems("aaaaaaaa|1|un\ncccccccc|1|un").items, cat).lines, { delivery: "retirada", address: "", notes: "" });
    expect(s.pending).toBe(true);
    expect(s.text).toContain("Bolo sob encomenda: preço a confirmar");
    expect(s.text).toContain("Total dos itens com preço: R$ 59,90");
  });
  it("recusa ref inventada, quantidade vaga e unidade errada", () => {
    expect(parseItems("Pizza | 2").errors).toHaveLength(1);
    expect(parseItems("aaaaaaaa | umas | un").errors).toHaveLength(1);
    expect(parseItems("aaaaaaaa | 0 | un").errors).toHaveLength(1);
    expect(parseItems("aaaaaaaa | -2 | un").errors).toHaveLength(1);
    expect(parseItems("").errors).toHaveLength(1);
    expect(buildLines(parseItems("dddddddd|1|un").items, cat).errors[0]).toContain("não existe");
    expect(buildLines(parseItems("bbbbbbbb|2|un").items, cat).errors[0]).toContain("por kg");
    expect(buildLines(parseItems("aaaaaaaa|1,5|un").items, cat).errors[0]).toContain("inteiro");
  });
  it("reconhece o mesmo pedido recalculado e percebe qualquer mudança", () => {
    const o = (t: string, notes = "", delivery = "retirada") => ({ items: buildLines(parseItems(t).items, cat).lines, delivery, address: "", notes });
    const base = o("aaaaaaaa|3|un|Guaraná\nbbbbbbbb|1|kg");
    expect(sameOrder(base, o("bbbbbbbb|1|kg\naaaaaaaa|3|un|guarana"))).toBe(true);
    for (const x of [o("aaaaaaaa|2|un|guaraná\nbbbbbbbb|1|kg"), o("aaaaaaaa|3|un\nbbbbbbbb|1|kg"), o("aaaaaaaa|3|un|guaraná"), o("aaaaaaaa|3|un|guaraná\nbbbbbbbb|1|kg", "sem sal"), o("aaaaaaaa|3|un|guaraná\nbbbbbbbb|1|kg", "", "entrega")]) expect(sameOrder(base, x)).toBe(false);
  });
  it("soma a taxa de entrega só quando ela é conhecida e há entrega", () => {
    const { lines } = buildLines(parseItems("aaaaaaaa|2|un").items, cat);
    const s = (delivery: "entrega" | "retirada", feeCents: number | null) => summarize(lines, { delivery, address: "Asa Norte, 405", notes: "", feeCents });
    expect(s("entrega", 800)).toMatchObject({ total: 12780, feeCents: 800 });
    expect(s("entrega", 800).text).toContain("Taxa de entrega: R$ 8,00\nTotal: R$ 127,80");
    expect(s("entrega", 0).text).toContain("Taxa de entrega: grátis\nTotal: R$ 119,80");
    expect(s("entrega", null)).toMatchObject({ total: 11980, feeCents: null });
    expect(s("retirada", 800)).toMatchObject({ total: 11980, feeCents: null });
    const bolo = summarize(buildLines(parseItems("cccccccc|1|un").items, cat).lines, { delivery: "entrega", address: "Asa Norte", notes: "", feeCents: 800 });
    expect(bolo.text).toContain("Total: a confirmar");
    const base = { items: lines, delivery: "entrega", address: "", notes: "" };
    expect(sameOrder({ ...base, feeCents: 800 }, { ...base, feeCents: 900 })).toBe(false);
  });
  it("lê a taxa de entrega", () => {
    expect([parseFee(""), parseFee("0"), parseFee("8"), parseFee("R$ 8,50"), parseFee("8.5"), parseFee("a partir de 8")]).toEqual([null, 0, 800, 850, 850, undefined]);
  });
  it("formata reais", () => expect(brl(123456789)).toBe("R$ 1.234.567,89"));
});
