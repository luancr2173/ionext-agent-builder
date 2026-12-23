/** Tempos cadastrados pela empresa, prontos para a IA e para o aviso à equipe. Sem cadastro, volta vazio: ninguém inventa prazo. */
export function orderTimes(times: { prepTime?: string; deliveryTime?: string } | undefined, delivery: string): string {
  const clean = (t?: string) => (t ?? "").replace(/[[\]\s]+/g, " ").trim();
  const prep = clean(times?.prepTime);
  // entrega só vale para pedido de entrega; "a combinar" informa só o preparo
  const trip = delivery === "entrega" ? clean(times?.deliveryTime) : "";
  return [prep && `preparo: ${prep}`, trip && `entrega, depois de pronto: ${trip}`].filter(Boolean).join("; ");
}
