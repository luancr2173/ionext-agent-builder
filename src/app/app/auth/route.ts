import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** Volta dos links de e-mail (confirmação e troca de senha). Só redireciona para dentro do app. */
export async function GET(req: NextRequest) {
  const ir = req.nextUrl.searchParams.get("ir") === "/app/nova-senha" ? "/app/nova-senha" : "/app";
  const code = req.nextUrl.searchParams.get("code");
  if (code) {
    const { error } = await (await supabaseServer()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(ir, req.url));
    // Link aberto em outro aparelho: o e-mail já foi confirmado, mas a sessão não nasce aqui
    return NextResponse.redirect(new URL(`/app/entrar?aviso=${ir === "/app" ? "confirmado" : "link"}`, req.url));
  }
  return NextResponse.redirect(new URL("/app/entrar?aviso=link", req.url));
}
