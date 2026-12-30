import { dataBr } from "./estado";

/** Mudou qualquer frase abaixo? Mude a versão: ela fica guardada em cada aceite. */
export const VERSAO_CONTRATO = "2026-12-30";
type Plano = { nome: string; fidelidade_meses: number; multa_pct: number };

/** O mês grátis vem antes da fidelidade e só existe nos planos que têm fidelidade (a mesma regra de `app_activate`). */
export const temMesGratis = (p: Pick<Plano, "fidelidade_meses">, disponivel: boolean) => disponivel && p.fidelidade_meses > 0;

/** `disponivel`: este CPF ou CNPJ ainda não usou o mês grátis. */
export function condicoes(p: Plano, valor: string, disponivel: boolean): string[] {
  const mesGratis = temMesGratis(p, disponivel);
  return [
    mesGratis ? `O primeiro mês é grátis e começa quando a IA entra no ar. Depois, ${valor} por mês.` : `São ${valor} por mês, a partir do dia em que a IA entra no ar. ${p.fidelidade_meses ? "O mês grátis deste CPF ou CNPJ já foi usado." : "O mês grátis vale só nos planos com fidelidade."}`,
    ...(mesGratis ? ["Cancelando durante o mês grátis, você não paga nada."] : []),
    p.fidelidade_meses
      ? `O plano ${p.nome} tem fidelidade de ${p.fidelidade_meses} meses, contados da primeira cobrança.${mesGratis ? " O mês grátis não entra nessa conta." : ""}${p.multa_pct ? ` Quem sai antes, a pedido ou por falta de pagamento, paga multa de ${p.multa_pct}% das mensalidades que faltam.` : ""}`
      : `O plano ${p.nome} não tem fidelidade.`,
    `${mesGratis ? "Depois do mês grátis, o" : "O"} cancelamento é pedido pelo app e a IONEXT responde a você.`,
    "O preço vale para as funções escolhidas agora. Incluir outra função muda a mensalidade.",
  ];
}
export const DADOS = "Autorizo a IONEXT a tratar os dados da minha empresa e das conversas no WhatsApp para fazer a IA funcionar.";
export const fimDaFidelidade = (d: string | null) => (d ? `Fidelidade até ${dataBr(d)}` : "Sem fidelidade");
