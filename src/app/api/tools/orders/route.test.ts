import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentConfigSchema } from "@/lib/agent-config";

/** Banco de mentira: cada tabela devolve sempre as mesmas linhas, qualquer que seja o filtro. */
const state = vi.hoisted(() => ({ config: {} as object, orders: [] as object[] }));
vi.mock("@/lib/build/pipeline", () => ({ sha: (s: string) => s }));
vi.mock("@/lib/supabase/server", () => ({
  supabaseAdmin: () => {
    const query = (rows: object[]): unknown => new Proxy({}, {
      get: (_, k) => k === "then" ? (ok: (v: object) => void) => ok({ data: rows, error: null })
        : k === "maybeSingle" ? async () => ({ data: rows[0], error: null })
        : () => query(rows),
    });
    return { from: (t: string) => query(t === "agents" ? [{ id: "a", config: state.config }] : state.orders), rpc: () => query(state.orders) };
  },
}));
import { POST } from "./route";

const call = async (body: object) => (await POST(new Request("http://x", { method: "POST", headers: { "x-agent-token": "t" }, body: JSON.stringify({ jid: "5561@s", messageId: "m2", ...body }) }))).json();
const set = (delivery: string, times = {}, extra = {}) => {
  state.config = agentConfigSchema.parse({
    identity: { agentName: "Bia", clientName: "Cantina" }, capabilities: ["catalog_lookup", "order_capture", "pix_charge"],
    pix: { keyType: "cpf", key: "529.982.247-25", receiverName: "Luan", city: "Brasília" }, orders: { deliveryFee: "8,00", ...times },
  });
  state.orders = [{ id: "o", code: "72H3Z", status: "rascunho", draft_message_id: "m1", created_at: new Date().toISOString(), confirmed_at: new Date(Date.now() - 60_000).toISOString(), paid_at: null, total_cents: 1400, has_pending: false, delivery, delivery_fee_cents: 800, summary: "resumo", ...extra }];
};
const receipt = () => {
  const t = new Date().toISOString();
  const local = new Date(Date.now() - 3 * 3600_000).toISOString();
  return JSON.stringify({ comprovante: true, tipo: "pix", situacao: "concluido", valor: "14,00", recebedor: "Luan", chave: null, data: local.slice(0, 10), hora: local.slice(11, 16), id: `E00000000${t.slice(0, 16).replace(/\D/g, "")}ABCDEFGHIJK` });
};
const both = { prepTime: "30 a 40 min", deliveryTime: "20 a 30 min" };

describe("tempo de preparo e de entrega", () => {
  beforeEach(() => set("retirada", both));

  it("comprovante aprovado: retirada informa o preparo, e entrega informa os dois", async () => {
    const pickup = (await call({ acao: "comprovante", leitura: receipt() })).texto;
    expect(pickup).toContain("CONFIRMADO");
    expect(pickup).toContain("preparo: 30 a 40 min. ");
    expect(pickup).not.toContain("20 a 30");
    set("entrega", both);
    expect((await call({ acao: "comprovante", leitura: receipt() })).texto).toContain("preparo: 30 a 40 min; entrega, depois de pronto: 20 a 30 min");
  });
  it("sem tempo cadastrado, não promete prazo", async () => {
    set("entrega");
    const { texto } = await call({ acao: "comprovante", leitura: receipt() });
    expect(texto).toContain("CONFIRMADO");
    expect(texto).toContain("Não prometa prazo.");
  });
  it("comprovante recusado não informa tempo", async () => {
    const { texto } = await call({ acao: "comprovante", leitura: receipt().replace("14,00", "10,00") });
    expect(texto).toContain("NÃO foi confirmado");
    expect(texto).not.toContain("30 a 40");
  });
  it("registro com e sem Pix traz o tempo com a contagem certa", async () => {
    expect((await call({ acao: "registrar", confirmacao: "sim", pix: true })).resultado).toContain("depois do comprovante conferido, é: preparo: 30 a 40 min");
    expect((await call({ acao: "registrar", confirmacao: "sim" })).resultado).toContain("depois que a equipe confirmar: preparo: 30 a 40 min");
  });
  it("aviso à equipe repete o tempo informado", async () => {
    set("entrega", both, { paid_at: new Date().toISOString(), receipt_id: "E1" });
    expect((await call({ acao: "avisos" }))[0].texto).toContain("⏱️ Tempo informado ao cliente: preparo: 30 a 40 min; entrega, depois de pronto: 20 a 30 min.");
  });
});
