import { describe, expect, it } from "vitest";
import { agentConfigSchema, orderProblems } from "../agent-config";
import { aplicarCampos, camposDoCadastro, catalogoDaEmpresa, mudancas, novaConfig, pendencias, type Cadastro } from "./builder";
import { configCliente } from "./config";

const cad = (p: object = {}, nome = "Bia"): Cadastro => ({
  nome, empresa: "Pizzaria Teste",
  config: configCliente.parse({
    etapa: 5, ramo: "restaurante", emojis: false, site: "pizza.com.br", endereco: "Rua 1", formas: ["pix", "credito"], parcelas: 3, avisos: "61999998888",
    catalogo: { caminho: "00000000-0000-0000-0000-00000000000a/app/catalogo-1.pdf", nome: "cardapio.pdf" },
    perguntas: [{ p: "Vocês entregam?", r: "Sim, no centro." }, { p: "Aceitam reserva?", r: "" }],
    funcoes: ["pedidos", "pagamento"], pedidos: { taxa: "8,00", preparo: "30 a 40 min", entrega: "20 min" },
    pix: { tipo: "cpf", chave: "529.982.247-25", nome: "Fulana", cidade: "Brasília" }, ...p,
  }),
});

describe("cadastro do app no Builder", () => {
  it("leva tudo o que era copiado à mão", () => {
    const c = agentConfigSchema.parse(novaConfig(cad()));
    expect(c.identity).toMatchObject({ agentName: "Bia", clientName: "Pizzaria Teste", segment: "Restaurante", personality: "Acolhedor. Não usa emojis." });
    expect(c.orders).toEqual({ deliveryFee: "8,00", prepTime: "30 a 40 min", deliveryTime: "20 min" });
    expect(c.pix).toEqual({ keyType: "cpf", key: "529.982.247-25", receiverName: "Fulana", city: "Brasília" });
    expect(c.channel.handoffNumber).toBe("5561999998888");
    expect(c.knowledge.websiteUrl).toBe("https://pizza.com.br");
    expect(c.capabilities).toEqual(expect.arrayContaining(["memory", "order_capture", "pix_charge", "catalog_lookup", "website_lookup", "human_handoff"]));
    expect(c.capabilities).not.toContain("scheduling");
    for (const t of ["Rua 1", "Pix e cartão de crédito em até 3x", "Sim, no centro.", "- Aceitam reserva?", "das 08:00 às 18:00"]) expect(c.identity.instructions).toContain(t);
    expect(orderProblems(c)).toEqual([]);
  });
  it("respostas longas viram documento em vez de estourar o limite", () => {
    const o = cad({ perguntas: Array.from({ length: 30 }, (_, i) => ({ p: `Pergunta ${i}?`, r: "x".repeat(600) })) });
    expect(camposDoCadastro(o).perguntas).toContain("Pergunta 29?");
    const c = agentConfigSchema.parse(novaConfig(o));
    expect(c.capabilities).toContain("document_lookup");
    expect(c.identity.instructions).not.toContain("xxxx");
    agentConfigSchema.parse(novaConfig(cad({ perguntas: Array.from({ length: 30 }, () => ({ p: "?".repeat(200), r: "" })) })));
  });
  it("mostra só o que o cliente mudou e preserva o que a equipe fez", () => {
    const a = cad(), atual = novaConfig(a);
    atual.channel.evolutionInstance = "pizzaria";
    atual.identity.goal = "Meu objetivo";
    expect(mudancas(a, cad(), atual)).toEqual([]);
    const n = cad({ pedidos: { taxa: "10,00", preparo: "30 a 40 min", entrega: "20 min" }, funcoes: ["pedidos"] });
    const m = mudancas(a, n, atual);
    expect(m.map((x) => [x.campo, x.antes, x.depois, x.editado])).toEqual([["taxa", "8,00", "10,00", false], ["cap:pix_charge", "Ligado", "Desligado", false]]);
    const d = aplicarCampos(atual, camposDoCadastro(n), m.map((x) => x.campo));
    expect(d.orders.deliveryFee).toBe("10,00");
    expect(d.capabilities).not.toContain("pix_charge");
    expect(d).toMatchObject({ channel: { evolutionInstance: "pizzaria" }, identity: { goal: "Meu objetivo" }, pix: atual.pix });
    expect(mudancas(a, n, d)).toEqual([]);
  });
  it("avisa quando a equipe também editou o campo", () => {
    const a = cad(), atual = novaConfig(a);
    atual.identity.instructions += "\nNão dar desconto.";
    expect(mudancas(a, cad({ endereco: "Rua 2" }), atual)).toMatchObject([{ campo: "instrucoes", editado: true }]);
  });
  it("a ordem das chaves que volta do banco não conta como mudança", () => {
    const a = cad(), atual = novaConfig(a);
    const { keyType, ...resto } = atual.pix;
    atual.pix = { ...resto, keyType };
    expect(mudancas({ ...a, config: { ...a.config, catalogo: { nome: a.config.catalogo!.nome, caminho: a.config.catalogo!.caminho } } }, cad(), atual)).toEqual([]);
  });
  it("ligar Pix depois preenche a conta sem acusar conflito", () => {
    const a = cad({ funcoes: ["pedidos"] });
    expect(mudancas(a, cad(), novaConfig(a)).map((m) => [m.campo, m.editado])).toEqual([["pix", false], ["cap:pix_charge", false]]);
  });
  it("lista o que a equipe ainda precisa fazer", () => {
    const o = cad({ funcoes: ["agendamento", "pedidos"], catalogo: null, atende: "fora" });
    expect(pendencias(o, novaConfig(o))).toHaveLength(5);
  });
  it("não aceita PDF de outra conta", () => {
    const eu = "00000000-0000-0000-0000-00000000000a", outro = "00000000-0000-0000-0000-00000000000b";
    expect(catalogoDaEmpresa(`${eu}/app/catalogo-1.pdf`, [eu])).toBe(true);
    expect(catalogoDaEmpresa(`${outro}/app/catalogo-1.pdf`, [eu])).toBe(false);
    expect(catalogoDaEmpresa(`${eu}/app/../../${outro}/x.pdf`, [eu])).toBe(false);
  });
});
