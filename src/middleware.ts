import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function middleware(req: NextRequest) {
  const res = NextResponse.next({ request: req });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return res;

  const sb = createServerClient(url, anon, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const { data } = await sb.auth.getUser();
  const path = req.nextUrl.pathname;
  const noApp = path === "/app" || path.startsWith("/app/"); // app do cliente: login próprio
  const appPublico = noApp && !/^\/app\/(empresa|personalizar|resumo|contratar|pagamento|nova-senha)(\/|$)/.test(path);
  const isPublic = path.startsWith("/login") || path.startsWith("/api/") || appPublico;
  if (!data.user && !isPublic) {
    const to = req.nextUrl.clone();
    if (noApp) {
      to.pathname = "/app/entrar";
      to.search = "";
      return NextResponse.redirect(to);
    }
    to.pathname = "/login";
    to.searchParams.set("next", path);
    return NextResponse.redirect(to);
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webmanifest)$).*)"],
};
