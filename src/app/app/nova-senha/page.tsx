"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Botao, Campo, Conteudo, Erro, Rodape, Titulo, Topo } from "@/components/cliente/ui";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function NovaSenha() {
  const router = useRouter();
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (senha.length < 8) return setErro("Use pelo menos 8 caracteres.");
    setOcupado(true); setErro("");
    const { error } = await supabaseBrowser().auth.updateUser({ password: senha });
    if (error) { setOcupado(false); return setErro(mensagem(error)); }
    router.replace("/app"); router.refresh();
  }
  return (
    <form onSubmit={enviar} noValidate className="flex flex-1 flex-col">
      <Topo voltar="/app/entrar" />
      <Conteudo>
        <Titulo>Crie uma nova senha</Titulo>
        <Campo rotulo="Nova senha" type="password" autoComplete="new-password" placeholder="Mínimo de 8 caracteres" value={senha} onChange={(e) => setSenha(e.target.value)} />
        <Erro>{erro}</Erro>
      </Conteudo>
      <Rodape><Botao type="submit" carregando={ocupado}>Salvar senha</Botao></Rodape>
    </form>
  );
}
