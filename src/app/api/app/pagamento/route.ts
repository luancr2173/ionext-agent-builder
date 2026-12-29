import { z } from "zod";
import { handle, ok } from "@/lib/api";
import { mensagem } from "@/lib/cliente/erros";
import { lerConta } from "@/lib/cliente/servidor";
import { AsaasError } from "@/lib/cobranca/asaas";
import { conciliar, prepararPagamento, trocarForma } from "@/lib/cobranca/servidor";
import { errosDeEndereco } from "@/lib/cobranca/estado";
import { env } from "@/lib/env";
import { HttpError, supabaseServer } from "@/lib/supabase/server";

export const maxDuration = 60;
const body = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("preparar"), endereco: z.object({ cep: z.string().max(9), rua: z.string().max(200), numero: z.string().max(20), bairro: z.string().max(100) }).optional() }),
  z.object({ acao: z.literal("trocar"), forma: z.enum(["cartao", "pix_automatico", "boleto"]) }),
  z.object({ acao: z.literal("cancelar"), motivo: z.string().max(500).default("") }),
]);

/** Pagamento do cliente logado. A empresa vem da sessão, nunca do corpo. */
export async function POST(req: Request) {
  return handle(async () => {
    const conta = await lerConta();
    if (!conta?.empresa) throw new HttpError(401, "Faça login para continuar");
    const id = conta.empresa.id;
    const b = body.parse(await req.json());
    try {
      if (b.acao === "preparar") {
        if (b.endereco && Object.keys(errosDeEndereco(b.endereco)).length) throw new HttpError(400, "Confira o endereço.");
        return ok(await prepararPagamento(id, b.endereco ?? null));
      }
      if (b.acao === "trocar") { await trocarForma(id, b.forma); return ok({ ok: true }); }
      const { data, error } = await (await supabaseServer()).rpc("app_cancel", { p_motivo: b.motivo.trim() || null });
      if (error) throw new HttpError(409, mensagem(error));
      // cancelou no app: a cobrança sai do Asaas. Se falhar agora, sai na próxima conciliação.
      if (data === "cancelada" && env.contratacaoAberta()) await conciliar(id).catch((e) => console.error("cancelar no Asaas", id, e));
      return ok({ status: data });
    } catch (e) {
      if (e instanceof AsaasError) {
        console.error("asaas", id, e);
        if (e.status === 400 && b.acao === "preparar" && b.endereco) throw new HttpError(400, "O serviço de pagamento não aceitou os dados. Confira o CEP e o endereço.");
        throw new HttpError(502, "O serviço de pagamento não respondeu. Tente de novo em instantes.");
      }
      throw e;
    }
  });
}
