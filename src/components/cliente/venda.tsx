"use client";
import { Campo, Pilulas } from "./ui";
import type { ConfigCliente, ErrosVenda } from "@/lib/cliente/config";
import { PIX_KEY_TYPES } from "@/lib/orders/pix";

type Props = { c: ConfigCliente; mudar: (p: Partial<ConfigCliente>) => void; erros: ErrosVenda };

/** Campos que aparecem embaixo da função "Pedidos e orçamentos" quando ela está ligada. */
export function CamposPedidos({ c, mudar, erros }: Props) {
  const v = c.pedidos;
  const set = (p: Partial<ConfigCliente["pedidos"]>) => mudar({ pedidos: { ...v, ...p } });
  return (
    <div className="space-y-4 px-4 py-4">
      {!c.catalogo && <p className="text-sm text-warn">Envie o catálogo em PDF com os preços na etapa 3. É dele que saem os valores do pedido.</p>}
      <Campo rotulo="Tempo de preparo" value={v.preparo} maxLength={40} autoComplete="off" placeholder="Ex.: 30 a 40 min" ajuda="A IA informa ao confirmar o pedido. Vazio, ela não promete prazo." onChange={(e) => set({ preparo: e.target.value })} />
      <Campo rotulo="Tempo de entrega" value={v.entrega} maxLength={40} autoComplete="off" placeholder="Ex.: 20 a 30 min" ajuda="Só o trajeto, depois de pronto." onChange={(e) => set({ entrega: e.target.value })} />
      <Campo rotulo="Taxa fixa de entrega (R$)" value={v.taxa} erro={erros.taxa} maxLength={20} inputMode="decimal" autoComplete="off" placeholder="Ex.: 8,00" ajuda="Escreva 0 se for grátis. Vazio, você confirma a taxa em cada pedido." onChange={(e) => set({ taxa: e.target.value })} />
    </div>
  );
}

/** Campos da função "Cobrança por Pix". */
export function CamposPix({ c, mudar, erros }: Props) {
  const v = c.pix;
  const set = (p: Partial<ConfigCliente["pix"]>) => mudar({ pix: { ...v, ...p } });
  return (
    <div className="space-y-4 px-4 py-4">
      <Pilulas legenda="Tipo da chave Pix" nome="tipo-pix" opcoes={PIX_KEY_TYPES} valor={v.tipo} mudar={(tipo) => set({ tipo })} />
      <Campo rotulo="Chave Pix" value={v.chave} erro={erros.chave} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={`Ex.: ${PIX_KEY_TYPES.find((t) => t.id === v.tipo)!.exemplo}`} ajuda="O dinheiro cai direto na sua conta." onChange={(e) => set({ chave: e.target.value })} />
      <Campo rotulo="Nome de quem recebe" value={v.nome} erro={erros.recebedor} maxLength={80} placeholder="Nome completo ou razão social" ajuda="Igual ao que aparece no banco. A IA compara com o comprovante." onChange={(e) => set({ nome: e.target.value })} />
      <Campo rotulo="Cidade" value={v.cidade} erro={erros.cidade} maxLength={60} onChange={(e) => set({ cidade: e.target.value })} />
      <p className="text-sm leading-5 text-muted">A IA confere o comprovante, e não a sua conta. Na dúvida, veja no banco se o valor caiu antes de entregar.</p>
      {!c.pedidos.taxa.trim() && <p className="text-sm leading-5 text-warn">Sem a taxa fixa de entrega, o Pix sai sozinho só para retirada.</p>}
    </div>
  );
}
