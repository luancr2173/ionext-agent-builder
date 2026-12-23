import { describe, expect, it } from "vitest";
import { orderTimes } from "./times";

describe("orderTimes", () => {
  const t = { prepTime: " 30 a 40 min ", deliveryTime: "20 a 30 min" };
  it("retirada e a combinar informam só o preparo", () => {
    expect(orderTimes(t, "retirada")).toBe("preparo: 30 a 40 min");
    expect(orderTimes(t, "a_combinar")).toBe("preparo: 30 a 40 min");
  });
  it("entrega informa os dois, ou só o que estiver cadastrado", () => {
    expect(orderTimes(t, "entrega")).toBe("preparo: 30 a 40 min; entrega, depois de pronto: 20 a 30 min");
    expect(orderTimes({ deliveryTime: "1 dia" }, "entrega")).toBe("entrega, depois de pronto: 1 dia");
  });
  it("sem cadastro não informa nada, e colchetes e quebras de linha não passam", () => {
    expect(orderTimes(undefined, "entrega")).toBe("");
    expect(orderTimes({ prepTime: "  ", deliveryTime: "20 min" }, "retirada")).toBe("");
    expect(orderTimes({ prepTime: "[30]\nmin" }, "retirada")).toBe("preparo: 30 min");
  });
});
