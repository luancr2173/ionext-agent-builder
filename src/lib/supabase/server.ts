import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { env } from "../env";

/** Cliente com a sessão do usuário (respeita RLS) */
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl(), env.supabaseAnon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* chamado de Server Component: o middleware renova a sessão */
        }
      },
    },
  });
}

/** Cliente de serviço — só no backend, para o pipeline e a tool de busca */
export function supabaseAdmin() {
  return createClient(env.supabaseUrl(), env.supabaseService(), { auth: { persistSession: false } });
}

export async function requireUser() {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new HttpError(401, "Faça login para continuar");
  // Os clientes do app têm login no mesmo projeto: o Builder é só da equipe (o banco também bloqueia)
  const { data: staff } = await sb.rpc("app_is_staff");
  if (staff !== true) throw new HttpError(403, "Acesso só para a equipe da IONEXT");
  return { sb, user: data.user };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
