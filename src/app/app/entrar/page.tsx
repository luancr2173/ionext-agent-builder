"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Botao, BotaoLink, Campo, Conteudo, Erro, Rodape, Titulo, Topo } from "@/components/cliente/ui";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

function Entrar() {
  const router = useRouter();
  const aviso = useSearchParams().get("aviso");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (!email.trim() || !senha) return setErro("Preencha e-mail e senha.");
    setOcupado(true); setErro("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
    if (error) {
      setOcupado(false);
      if (/not confirmed/i.test(error.message)) return router.push(`/app/confirmar?email=${encodeURIComponent(email.trim().toLowerCase())}`);
      return setErro(mensagem(error));
    }
    router.replace("/app"); router.refresh();
  }
  return (
    <form onSubmit={enviar} noValidate className="flex flex-1 flex-col">
      <Topo voltar="/app" />
      <Conteudo>
        <Titulo>Entrar</Titulo>
        {aviso === "confirmado" && <p role="status" className="rounded-[14px] bg-ok/[0.12] px-4 py-3 text-sm">E-mail confirmado. Agora é só entrar.</p>}
        {aviso === "link" && <p role="status" className="rounded-[14px] bg-warn/[0.12] px-4 py-3 text-sm">Este link venceu ou já foi usado. Entre com sua senha ou peça outro.</p>}
        <div className="space-y-4">
          <Campo rotulo="E-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
        <Erro>{erro}</Erro>
        <Link href="/app/senha" className="flex min-h-11 w-fit items-center font-medium text-[var(--accent-text)]">Esqueci minha senha</Link>
      </Conteudo>
      <Rodape>
        <Botao type="submit" carregando={ocupado}>Entrar</Botao>
        <BotaoLink href="/app/criar-conta" tipo="texto">Criar uma conta</BotaoLink>
      </Rodape>
    </form>
  );
}
export default function Pagina() { return <Suspense><Entrar /></Suspense>; }
