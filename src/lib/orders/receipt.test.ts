import { describe, expect, it } from "vitest";
import { checkReceipt, parseAmount, parseReading, parseTransactionId, type Reading } from "./receipt";

const pix = { keyType: "telefone" as const, key: "61999999999", receiverName: "Cantina José", city: "Brasilia" };
const order = { total_cents: 14180, confirmed_at: "2026-12-23T15:17:59Z" };
const now = new Date("2026-12-23T15:26:00Z");
const good: Reading = { comprovante: true, tipo: "pix", situacao: "concluido", valor: "141,80", recebedor: "CANTINA JOSE DA SILVA LTDA", chave: "", data: "2026-12-23", hora: "12:20", id: "E18236120202612231520s0123456789" };
const problems = (r: Partial<Reading>, at = now) => {
  const c = checkReceipt({ ...good, ...r }, order, pix, at);
  return c.ok ? [] : c.problems;
};

describe("comprovante do Pix", () => {
  it("libera quando tudo confere", () => {
    expect(checkReceipt(good, order, pix, now)).toEqual({ ok: true, id: good.id });
    expect(problems({ recebedor: "Outro nome", chave: "+55 (61) 99999-9999" })).toEqual([]);
    expect(problems({ hora: "" })).toEqual([]);
    expect(problems({ hora: "11:20" })).toEqual([]); // Manaus
  });
  it("não libera com um só dado errado", () => {
    expect(problems({ valor: "14,18" })).toEqual([expect.stringContaining("R$")]);
    expect(problems({ valor: "" })).toHaveLength(1);
    expect(problems({ situacao: "agendado" })).toEqual(["o Pix está só agendado"]);
    expect(problems({ situacao: "" })).toHaveLength(1);
    expect(problems({ tipo: "boleto" })).toHaveLength(1);
    expect(problems({ recebedor: "Cantina Maria", chave: "***.999.999-**" })).toHaveLength(1);
    expect(problems({ id: "" })).toEqual(["não deu para ler o código da transação"]);
    expect(problems({ id: "E18236120202612231400s0123456789", hora: "11:00" })).toEqual(["o Pix foi feito antes do pedido"]);
    expect(problems({ data: "2026-12-22" })).toEqual(["a data escrita não combina com o código da transação"]);
    expect(problems({ data: "" })).toEqual(["não deu para ler a data"]);
    expect(problems({}, new Date("2026-12-23T15:10:00Z"))).toEqual(["a data do Pix está no futuro"]);
  });
  it("lê a resposta da IA com ou sem markdown e recusa o que não é JSON", () => {
    expect(parseReading('```json\n{"comprovante":true,"tipo":"pix","valor":141.8,"id":null}\n```')).toMatchObject({ comprovante: true, valor: "141.8", id: "", hora: "" });
    for (const s of ["", "não sei", '{"comprovante":"sim"}', "{quebrado}"]) expect(parseReading(s)).toBeNull();
  });
  it("entende os formatos de valor", () => {
    expect(["R$ 1.234,56", "1234.56", "141,8", "141", "1.234", "1,234.56"].map(parseAmount)).toEqual([123456, 123456, 14180, 14100, 123400, 123456]);
    for (const v of ["", "abc", "-5,00", "1,2,3"]) expect(parseAmount(v)).toBeNull();
  });
  it("só aceita código de transação completo", () => {
    expect(parseTransactionId("E18236120 202612231520 s0123456789")?.at.toISOString()).toBe("2026-12-23T15:20:00.000Z");
    for (const v of ["", "E123", good.id.slice(0, -1), good.id.replace("202612", "202699"), "D" + good.id.slice(1)]) expect(parseTransactionId(v)).toBeNull();
  });
});
