"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Botao, BotaoLink, Campo, Conteudo, Erro, Rodape, Titulo, Topo } from "@/components/cliente/ui";
import { mascaraTelefone, soDigitos, telefoneValido } from "@/lib/cliente/config";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

export default function CriarConta() {
  const router = useRouter();
  const [f, setF] = useState({ nome: "", whatsapp: "", email: "", senha: "" });
  const [erros, setErros] = useState<Partial<typeof f>>({});
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    const e: Partial<typeof f> = {};
    if (f.nome.trim().length < 2) e.nome = "Digite seu nome.";
    if (!telefoneValido(f.whatsapp)) e.whatsapp = "Digite o número com DDD.";
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Confira o e-mail digitado.";
    if (f.senha.length < 8) e.senha = "Use pelo menos 8 caracteres.";
    setErros(e); setErro("");
    if (Object.keys(e).length) return;
    setOcupado(true);
    const email = f.email.trim().toLowerCase();
    const { data, error } = await supabaseBrowser().auth.signUp({
      email, password: f.senha,
      options: { data: { nome: f.nome.trim(), whatsapp: soDigitos(f.whatsapp) }, emailRedirectTo: `${location.origin}/app/auth` },
    });
    if (error) { setOcupado(false); return setErro(mensagem(error)); }
    // com confirmação ligada, o Supabase não avisa que o e-mail já existe: ele volta sem identidades
    if (data.user && data.user.identities?.length === 0) { setOcupado(false); return setErro(mensagem({ message: "already registered" })); }
    if (data.session) { router.replace("/app/empresa"); router.refresh(); }
    else router.replace(`/app/confirmar?email=${encodeURIComponent(email)}`);
  }
  const c = (k: keyof typeof f) => ({ value: f[k], erro: erros[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === "whatsapp" ? mascaraTelefone(e.target.value) : e.target.value }) });
  return (
    <form onSubmit={enviar} noValidate className="flex flex-1 flex-col">
      <Topo voltar="/app" />
      <Conteudo>
        <Titulo apoio="É com ela que você acompanha sua IA.">Crie sua conta</Titulo>
        <div className="space-y-4">
          <Campo rotulo="Seu nome" autoComplete="name" {...c("nome")} />
          <Campo rotulo="Seu WhatsApp" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(61) 90000-0000" {...c("whatsapp")} />
          <Campo rotulo="E-mail" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" {...c("email")} />
          <Campo rotulo="Senha" type="password" autoComplete="new-password" placeholder="Mínimo de 8 caracteres" {...c("senha")} />
        </div>
        <Erro>{erro}</Erro>
      </Conteudo>
      <Rodape>
        <Botao type="submit" carregando={ocupado}>Criar conta</Botao>
        <BotaoLink href="/app/entrar" tipo="texto">Já tenho conta</BotaoLink>
      </Rodape>
    </form>
  );
}
