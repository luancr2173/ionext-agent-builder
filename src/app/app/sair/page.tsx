"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Botao, BotaoLink, Conteudo, Rodape, Titulo } from "@/components/cliente/ui";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function Sair() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  return (
    <>
      <div className="h-[60px]" />
      <Conteudo><Titulo apoio="O que você já preencheu fica salvo.">Sair da sua conta?</Titulo></Conteudo>
      <Rodape>
        <BotaoLink href="/app">Continuar no app</BotaoLink>
        <Botao tipo="texto" carregando={ocupado} onClick={async () => { setOcupado(true); await supabaseBrowser().auth.signOut({ scope: "local" }); router.replace("/app"); router.refresh(); }}>Sair</Botao>
      </Rodape>
    </>
  );
}
