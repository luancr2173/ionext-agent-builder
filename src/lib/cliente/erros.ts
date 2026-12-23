/** Mensagens do Supabase em português claro. As nossas funções já respondem em português. */
export function mensagem(e: { message?: string; code?: string } | null | undefined): string {
  const m = e?.message ?? "";
  if (/invalid login credentials/i.test(m)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(m)) return "Confirme seu e-mail antes de entrar.";
  if (/already registered/i.test(m)) return "Este e-mail já tem conta. Toque em “Já tenho conta”.";
  if (/password should be|weak/i.test(m)) return "Use uma senha mais forte, com pelo menos 8 caracteres.";
  if (/rate limit|too many|only request this after/i.test(m)) return "Muitas tentativas seguidas. Espere um minuto e tente de novo.";
  if (/signups not allowed/i.test(m)) return "O cadastro está fechado no momento. Fale com a IONEXT.";
  if (/fetch|network|timeout/i.test(m)) return "Sem conexão com o servidor. Confira sua internet e tente de novo.";
  if (/violates check constraint/i.test(m)) return "Algum campo está fora do tamanho permitido. Confira e tente de novo.";
  if (/unable to validate email|invalid.*email/i.test(m)) return "Confira o e-mail digitado.";
  return /[ãõçáéíóú]|CPF|empresa/i.test(m) ? `${m}.`.replace(/\.\.$/, ".") : "Não deu certo agora. Tente de novo em instantes.";
}
