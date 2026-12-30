import { describe, expect, it } from "vitest";
import { condicoes } from "./contrato";
import { casar, cobrancaAtual, errosDeEndereco, hojeBrasilia, novoStatus, type Assinatura, type CobrancaAsaas } from "./estado";

const linha = (p: Partial<Assinatura> = {}): Assinatura => ({
  id: "s1", company_id: "c", plan_slug: "mensal", features: [], mensalidade: 46000, fidelidade_meses: 0, forma_pagamento: "cartao", status: "gratis",
  gratis_ate: "2027-01-26", primeira_cobranca: "2027-01-27", fidelidade_ate: null, gateway_id: null, gateway_checkouts: [], gateway_encerrado: false, criado_em: "", ...p,
});
const cob = (status: string, dueDate = "2027-01-27", id = "p"): CobrancaAsaas => ({ id, status, dueDate, value: 460 });

describe("situação do plano", () => {
  it("segue as cobranças do Asaas", () => {
    const g = linha({ gateway_id: "sub" });
    expect(novoStatus(g, [cob("PENDING")], "2027-01-10")).toBe("gratis");
    expect(novoStatus(g, [cob("CONFIRMED")], "2027-01-27")).toBe("ativa");
    expect(novoStatus(g, [cob("RECEIVED"), cob("OVERDUE", "2027-02-27")], "2027-02-28")).toBe("inadimplente");
    expect(novoStatus({ ...g, status: "inadimplente" }, [cob("RECEIVED"), cob("PENDING", "2027-03-27")], "2027-03-01")).toBe("ativa");
  });
  it("boleto pendente depois do vencimento só é atraso quando o Asaas diz", () => {
    expect(novoStatus(linha({ gateway_id: "sub", status: "ativa" }), [cob("PENDING", "2027-01-30")], "2027-01-31")).toBe("ativa");
  });
  it("sem pagamento cadastrado, vale a data do contrato", () => {
    expect(novoStatus(linha(), [], "2027-01-27")).toBe("gratis");
    expect(novoStatus(linha(), [], "2027-01-28")).toBe("inadimplente");
  });
  it("não mexe em quem não foi ativado, pediu para sair ou saiu", () => {
    for (const status of ["aguardando_ativacao", "cancelamento_pedido", "cancelada"] as const) expect(novoStatus(linha({ status }), [cob("OVERDUE")], "2027-05-01")).toBe(status);
  });
  it("mostra primeiro a vencida mais antiga", () => {
    expect(cobrancaAtual([cob("PENDING", "2027-04-27", "c"), cob("OVERDUE", "2027-03-27", "b"), cob("OVERDUE", "2027-02-27", "a")])?.id).toBe("a");
    expect(cobrancaAtual([cob("RECEIVED"), cob("PENDING", "2027-04-27", "d"), cob("PENDING", "2027-03-27", "c")])?.id).toBe("c");
    expect(cobrancaAtual([cob("RECEIVED")])).toBeNull();
  });
  it("usa o dia de Brasília", () => expect(hojeBrasilia(new Date("2027-01-28T01:00:00Z"))).toBe("2027-01-27"));
});

describe("assinaturas do Asaas", () => {
  it("liga o cartão pelo checkout e apaga a repetida", () => {
    const l = linha({ gateway_checkouts: ["k1", "k2"] });
    expect(casar([l], [{ id: "sub_b", status: "ACTIVE", checkoutSession: "k2" }, { id: "sub_a", status: "ACTIVE", checkoutSession: "k1" }])).toEqual({ ligar: [{ linha: "s1", gateway: "sub_a" }], apagar: ["sub_b"] });
  });
  it("mantém a que já estava ligada", () => {
    expect(casar([linha({ gateway_id: "sub_b" })], [{ id: "sub_a", status: "ACTIVE", externalReference: "s1" }, { id: "sub_b", status: "ACTIVE" }])).toEqual({ ligar: [], apagar: ["sub_a"] });
  });
  it("apaga a de plano cancelado, mesmo se o cartão entrou depois", () => {
    expect(casar([linha({ status: "cancelada", gateway_checkouts: ["k1"] })], [{ id: "sub_a", status: "ACTIVE", checkoutSession: "k1" }]).apagar).toEqual(["sub_a"]);
  });
  it("nunca toca no que a IONEXT criou à mão", () => {
    expect(casar([linha({ status: "cancelada" })], [{ id: "manual", status: "ACTIVE", externalReference: null }])).toEqual({ ligar: [], apagar: [] });
  });
});

it("as condições mudam com o plano e o mês grátis", () => {
  const t = condicoes({ nome: "Anual", fidelidade_meses: 12, multa_pct: 20 }, "R$ 360", false).join(" ");
  expect(t).toContain("12 meses");
  expect(t).toContain("multa de 20%");
  expect(t).not.toContain("não paga nada");
  expect(t).toContain("já foi usado");
  const comGratis = condicoes({ nome: "Semestral", fidelidade_meses: 6, multa_pct: 30 }, "R$ 400", true).join(" ");
  expect(comGratis).toContain("O primeiro mês é grátis");
  expect(comGratis).toContain("não entra nessa conta");
  // o mensal não tem mês grátis, mesmo para quem nunca usou
  const mensal = condicoes({ nome: "Mensal", fidelidade_meses: 0, multa_pct: 0 }, "R$ 460", true).join(" ");
  expect(mensal).toContain("não tem fidelidade");
  expect(mensal).toContain("só nos planos com fidelidade");
  expect(mensal).not.toContain("O primeiro mês é grátis");
});

it("confere o endereço que o cartão exige", () => {
  expect(errosDeEndereco({ cep: "70040-010", rua: "Setor Bancário Norte", numero: "S/N", bairro: "Asa Norte" })).toEqual({});
  expect(Object.keys(errosDeEndereco({ cep: "7004", rua: "", numero: " ", bairro: "" }))).toEqual(["cep", "rua", "numero", "bairro"]);
});
