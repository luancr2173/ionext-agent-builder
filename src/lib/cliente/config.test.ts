import { describe, expect, it } from "vitest";
import { apresentacao, exemploDeFala, lacunas, lerConfig, mascaraTelefone, normalizarSite, perguntasDoRamo, telefoneValido } from "./config";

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
  it("a apresentação escolhida aparece no exemplo", () => {
    const c = lerConfig({});
    for (const jeito of ["acolhedor", "direto", "formal"] as const) {
      expect(exemploDeFala("Bia", "Loja", { ...c, jeito })).toContain("Bia, assistente virtual");
      expect(exemploDeFala("Bia", "Loja", { ...c, jeito, cargo: "outro", cargoOutro: "Recepcionista " })).toContain("Bia, recepcionista");
      expect(exemploDeFala("Bia", "Loja", { ...c, jeito, cargo: "nome" })).not.toContain("virtual");
    }
    expect(apresentacao({ cargo: "outro", cargoOutro: "SDR" })).toBe("SDR");
    expect(apresentacao({ cargo: "agente", cargoOutro: "" })).toBe("agente de IA");
    expect(apresentacao({ cargo: "secretaria", cargoOutro: "" })).toBe("secretária virtual");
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
