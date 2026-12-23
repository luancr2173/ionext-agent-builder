import { redirect } from "next/navigation";
import { FormEmpresa } from "@/components/cliente/form-empresa";
import { lerConta, proximaRota } from "@/lib/cliente/servidor";

export default async function Empresa() {
  const conta = await lerConta();
  if (!conta) redirect("/app/entrar");
  if (conta.empresa) redirect(proximaRota(conta));
  return <FormEmpresa />;
}
