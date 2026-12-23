import { describe, expect, it } from "vitest";
import { canCharge, crc16, normalizePixKey, pixCode, pixProblems, type PixConfig } from "./pix";

const evp: PixConfig = { keyType: "aleatoria", key: "123e4567-e12b-12d1-a456-426655440000", receiverName: "Fulano de Tal", city: "BRASILIA" };

describe("pix", () => {
  it("gera o mesmo código do exemplo do manual do Banco Central", () => {
    expect(pixCode(evp, null)).toBe("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D");
    expect(crc16("123456789")).toBe("29B1");
  });
  it("leva o valor exato e o código do pedido", () => {
    const code = pixCode(evp, 13380, "PEDIDOBKSYX");
    expect(code).toContain("5406133.80");
    expect(code).toContain("62150511PEDIDOBKSYX6304");
    expect(pixCode(evp, 5)).toContain("54040.05");
    expect(pixCode(evp, 123456789)).toContain("54101234567.89");
  });
  it("tira acento e corta nome e cidade no limite", () => {
    const code = pixCode({ ...evp, receiverName: "Açaí & Pão São João do Centro-Oeste", city: "São José do Rio Preto" }, 100);
    expect(code).toContain("5924Acai Pao Sao Joao do Cent".replace("5924", "5925"));
    expect(code).toContain("6015Sao Jose do Rio");
  });
  it("aceita cada tipo de chave no formato do Banco Central", () => {
    expect(normalizePixKey("cpf", "529.982.247-25")).toBe("52998224725");
    expect(normalizePixKey("cnpj", "11.222.333/0001-81")).toBe("11222333000181");
    expect(normalizePixKey("cnpj", "12.abc.345/01de-35")).toBe("12ABC34501DE35");
    for (const t of ["(61) 99999-9999", "+55 61 99999-9999", "5561999999999"]) expect(normalizePixKey("telefone", t)).toBe("+5561999999999");
    expect(normalizePixKey("telefone", "(55) 99999-9999")).toBe("+5555999999999");
    expect(normalizePixKey("email", " Caixa@Loja.com.br ")).toBe("caixa@loja.com.br");
  });
  it("recusa chave errada", () => {
    expect(normalizePixKey("cpf", "529.982.247-26")).toBeNull();
    expect(normalizePixKey("cpf", "111.111.111-11")).toBeNull();
    expect(normalizePixKey("cnpj", "11.222.333/0001-82")).toBeNull();
    expect(normalizePixKey("cnpj", "52998224725")).toBeNull();
    expect(normalizePixKey("telefone", "3322-1100")).toBeNull();
    expect(normalizePixKey("email", "loja")).toBeNull();
    expect(normalizePixKey("aleatoria", "123")).toBeNull();
    expect(pixProblems({ keyType: "cpf", key: "", receiverName: "", city: "" })).toHaveLength(3);
    expect(() => pixCode({ ...evp, key: "x" }, 100)).toThrow();
    for (const v of [0, -1, 1.5, NaN]) expect(() => pixCode(evp, v)).toThrow();
  });
  it("só cobra pedido com valor fechado", () => {
    const o = { total_cents: 100, has_pending: false, delivery: "retirada", delivery_fee_cents: null };
    expect(canCharge(o)).toBe(true);
    expect(canCharge({ ...o, has_pending: true })).toBe(false);
    expect(canCharge({ ...o, delivery: "entrega" })).toBe(false);
    expect(canCharge({ ...o, delivery: "entrega", delivery_fee_cents: 0 })).toBe(true);
    expect(canCharge({ ...o, delivery: "a_combinar" })).toBe(false);
    expect(canCharge({ ...o, total_cents: 0 })).toBe(false);
  });
});
