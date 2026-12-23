import { describe, expect, it } from "vitest";
import { exemploDeFala, lacunas, lerConfig, mascaraTelefone, normalizarSite, perguntasDoRamo, telefoneValido } from "./config";

describe("configuração do cliente", () => {
  it("abre com valores padrão mesmo se o banco vier vazio ou estranho", () => {
    expect(lerConfig({}).dias).toEqual([1, 2, 3, 4, 5]);
    expect(lerConfig({ jeito: "gritando" }).jeito).toBe("acolhedor");
    expect(lerConfig(null).etapa).toBe(0);
  });
  it("trocar de ramo mantém as respostas já dadas", () => {
    const p = perguntasDoRamo("loja", [{ p: "Tem estacionamento?", r: "Sim" }, { p: "Atendem convênio?", r: "" }]);
    expect(p[0]).toEqual({ p: "Tem estacionamento?", r: "Sim" });
    expect(p.some((x) => x.p === "Atendem convênio?")).toBe(false);
    expect(p.some((x) => x.p === "Vocês entregam?")).toBe(true);
  });
  it("a IA sempre se identifica como assistente virtual", () => {
    for (const j of ["acolhedor", "direto", "formal"] as const) expect(exemploDeFala("Bia", "Loja", j, false)).toContain("assistente virtual");
  });
  it("valida telefone e site", () => {
    expect(telefoneValido("(61) 99621-3055")).toBe(true);
    expect(telefoneValido("5561996213055")).toBe(true);
    expect(telefoneValido("(61) 3322-1100")).toBe(true);
    expect(telefoneValido("996213055")).toBe(false);
    expect(mascaraTelefone("61996213055")).toBe("(61) 99621-3055");
    expect(mascaraTelefone("6133221100")).toBe("(61) 3322-1100");
    expect(normalizarSite("loja.com.br")).toBe("https://loja.com.br");
    expect(normalizarSite("javascript:alert(1)")).toBeNull();
    expect(normalizarSite("nada")).toBeNull();
  });
  it("lista o que falta", () => {
    expect(lacunas(lerConfig({}))).toEqual(["catálogo ou site", "endereço", "formas de pagamento"]);
  });
});
