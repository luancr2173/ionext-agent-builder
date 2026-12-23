"use client";
import { useState } from "react";
import { Botao, Campo, Conteudo, Erro, Rodape, Titulo, Topo } from "@/components/cliente/ui";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function EsqueciSenha() {
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState("");
  const [estado, setEstado] = useState<"" | "enviando" | "enviado">("");
  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErro("Confira o e-mail digitado.");
    setEstado("enviando"); setErro("");
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${location.origin}/app/auth?ir=/app/nova-senha` });
    setEstado(error ? "" : "enviado");
    if (error) setErro(mensagem(error));
  }
  return (
    <form onSubmit={enviar} noValidate className="flex flex-1 flex-col">
      <Topo voltar="/app/entrar" />
      <Conteudo>
        <Titulo apoio="Enviamos um link para você criar outra senha.">Esqueceu a senha?</Titulo>
        <Campo rotulo="E-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Erro>{erro}</Erro>
        {estado === "enviado" && <p role="status" className="rounded-[14px] bg-ok/[0.12] px-4 py-3 text-sm">Se este e-mail tiver conta, o link chega em instantes. Abra neste mesmo aparelho.</p>}
      </Conteudo>
      <Rodape><Botao type="submit" carregando={estado === "enviando"} disabled={estado === "enviado"}>Enviar link</Botao></Rodape>
    </form>
  );
}
