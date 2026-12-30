import Image from "next/image";
import { redirect } from "next/navigation";
import { Bolha, BotaoLink, Rodape } from "@/components/cliente/ui";
import { lerConta, proximaRota } from "@/lib/cliente/servidor";

export default async function BoasVindas() {
  const conta = await lerConta();
  if (conta) redirect(proximaRota(conta));
  return (
    <>
      <div className="px-6 pt-6"><Image src="/app/simbolo.png" alt="IONEXT" width={44} height={38} priority /></div>
      <main className="flex flex-1 flex-col gap-6 px-6 py-6">
        <div className="flex flex-1 flex-col justify-center gap-2" role="img" aria-label="Exemplo de conversa em que a IA marca um horário">
          <Bolha lado="cliente">Oi, vocês têm horário amanhã?</Bolha>
          <div className="self-end"><Bolha lado="ia">Oi! Aqui é a Bia, assistente virtual. Amanhã tenho 10h ou 15h. Qual fica melhor?</Bolha></div>
          <Bolha lado="cliente">15h</Bolha>
          <div className="self-end"><Bolha lado="ia">Marcado para amanhã, às 15h. Até lá!</Bolha></div>
        </div>
        <div className="space-y-3">
          <h1 className="text-[40px] leading-[42px] font-semibold tracking-[-0.03em]">Sua IA no WhatsApp, <span className="serifa">do seu jeito.</span></h1>
          <p className="leading-6 text-muted">Dê um nome, ensine sobre o seu negócio e teste antes de ligar no seu número.</p>
        </div>
      </main>
      <Rodape>
        <BotaoLink href="/app/criar-conta">Criar minha IA</BotaoLink>
        <BotaoLink href="/app/entrar" tipo="texto">Já tenho conta</BotaoLink>
        <p className="text-center text-sm text-muted">Primeiro mês grátis nos planos semestral e anual.</p>
      </Rodape>
    </>
  );
}
