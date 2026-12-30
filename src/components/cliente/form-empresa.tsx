"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Botao, Campo, Conteudo, Erro, Rodape, Titulo } from "./ui";
import { mensagem } from "@/lib/cliente/erros";
import { supabaseBrowser } from "@/lib/supabase/browser";

const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

export function FormEmpresa() {
  const router = useRouter();
  const [f, setF] = useState({ nome: "", documento: "", cidade: "", uf: "DF" });
  const [erros, setErros] = useState<Partial<typeof f>>({});
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    const e: Partial<typeof f> = {};
    if (f.nome.trim().length < 2) e.nome = "Digite o nome da empresa.";
    if (![11, 14].includes(f.documento.replace(/[^0-9a-z]/gi, "").length)) e.documento = "O CPF tem 11 dígitos e o CNPJ, 14.";
    if (!f.cidade.trim()) e.cidade = "Digite a cidade.";
    setErros(e); setErro("");
    if (Object.keys(e).length) return;
    setOcupado(true);
    const { error } = await supabaseBrowser().rpc("app_create_company", { p_nome: f.nome, p_documento: f.documento, p_cidade: f.cidade, p_uf: f.uf, p_segmento: null });
    if (error) {
      setOcupado(false);
      if (/CPF ou CNPJ/.test(error.message)) return setErros({ documento: "Este CPF ou CNPJ não é válido. Confira os números." });
      return setErro(mensagem(error));
    }
    router.replace("/app/personalizar/ramo"); router.refresh();
  }
  const c = (k: keyof typeof f) => ({ value: f[k], erro: erros[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setErros({ ...erros, [k]: undefined }); } });
  return (
    <form onSubmit={enviar} noValidate className="flex flex-1 flex-col pt-[60px]">
      <Conteudo>
        <Titulo apoio="Esses dados vão para o contrato.">Sobre a sua empresa</Titulo>
        <div className="space-y-4">
          <Campo rotulo="Nome da empresa" autoComplete="organization" maxLength={120} {...c("nome")} />
          <Campo rotulo="CPF ou CNPJ" autoComplete="off" maxLength={18} {...c("documento")} />
          <div className="flex gap-3">
            <Campo rotulo="Cidade" className="flex-1" autoComplete="address-level2" maxLength={80} {...c("cidade")} />
            <div className="w-24 space-y-2">
              <label htmlFor="uf" className="block text-sm font-medium">Estado</label>
              <select id="uf" value={f.uf} onChange={(e) => setF({ ...f, uf: e.target.value })} className="h-[52px] w-full rounded-[14px] border border-line-strong bg-surface px-3">
                {UFS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </div>
          </div>
        </div>
        <p className="flex gap-3 rounded-[14px] bg-surface p-3.5 text-sm text-muted"><ShieldCheck className="size-5 shrink-0" aria-hidden />O mês grátis é dos planos com fidelidade e vale uma vez por CPF ou CNPJ.</p>
        <Erro>{erro}</Erro>
      </Conteudo>
      <Rodape><Botao type="submit" carregando={ocupado}>Continuar</Botao></Rodape>
    </form>
  );
}
