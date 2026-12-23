"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MailCheck } from "lucide-react";
import { Botao, BotaoLink, Conteudo, Erro, Rodape, Titulo, Topo } from "@/components/cliente/ui";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

function Confirmar() {
  const email = useSearchParams().get("email") ?? "";
  const [estado, setEstado] = useState<"" | "enviando" | "enviado">("");
  const [erro, setErro] = useState("");
  async function reenviar() {
    setEstado("enviando"); setErro("");
    const { error } = await supabaseBrowser().auth.resend({ type: "signup", email, options: { emailRedirectTo: `${location.origin}/app/auth` } });
    setEstado(error ? "" : "enviado");
    if (error) setErro(mensagem(error));
  }
  return (
    <>
      <Topo voltar="/app/criar-conta" />
      <Conteudo>
        <MailCheck className="size-10 text-ok" aria-hidden />
        <Titulo apoio={<>Enviamos um link para <strong className="font-medium break-all text-fg">{email || "o seu e-mail"}</strong>. Toque nele para continuar. Se não chegar, veja a caixa de spam.</>}>Confirme seu e-mail</Titulo>
        <Erro>{erro}</Erro>
        {estado === "enviado" && <p role="status" className="text-sm text-muted">Enviamos outro link.</p>}
      </Conteudo>
      <Rodape>
        <BotaoLink href="/app/entrar">Já confirmei</BotaoLink>
        {email && <Botao tipo="texto" onClick={reenviar} carregando={estado === "enviando"} disabled={estado === "enviado"}>Enviar de novo</Botao>}
      </Rodape>
    </>
  );
}
export default function Pagina() { return <Suspense><Confirmar /></Suspense>; }
