"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Bot, Plus, PlugZap, Sun, Moon, LogOut, Menu, X } from "lucide-react";
import { cx } from "./ui";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cx("flex items-center gap-2.5", className)}>
      <div className="relative grid size-7 place-items-center rounded-lg bg-gradient-to-br from-accent to-accent-2 shadow-[0_6px_18px_-6px_var(--accent)]">
        <div className="size-2.5 rounded-[3px] border-2 border-white/90" />
      </div>
      <div className="leading-none">
        <p className="text-[13px] font-semibold tracking-[0.14em]">IONEXT</p>
        <p className="mt-1 text-[11px] text-faint">Agent Builder</p>
      </div>
    </div>
  );
}

const NAV = [
  { href: "/agents", label: "Agentes", icon: Bot, match: (p: string) => p === "/agents" || (/^\/agents\/[^/]+/.test(p) && !p.startsWith("/agents/new")) },
  { href: "/agents/new", label: "Criar agente", icon: Plus, match: (p: string) => p.startsWith("/agents/new") },
  { href: "/integrations", label: "Integrações", icon: PlugZap, match: (p: string) => p.startsWith("/integrations") },
];

export function Shell({ children, email }: { children: ReactNode; email?: string }) {
  const path = usePathname();
  const router = useRouter();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);
  useEffect(() => setOpen(false), [path]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("ionext-theme", next);
    } catch {}
  }

  async function logout() {
    await supabaseBrowser().auth.signOut();
    router.replace("/login");
  }

  const sidebar = (
    <nav className="flex h-full flex-col gap-6 p-4">
      <Link href="/agents" className="px-2 pt-1">
        <Logo />
      </Link>
      <div className="flex flex-col gap-0.5">
        {NAV.map(({ href, label, icon: Icon, match }) => {
          const active = match(path);
          return (
            <Link
              key={href}
              href={href}
              className={cx(
                "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                active ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2/60 hover:text-fg",
              )}
            >
              {active && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" />}
              <Icon className={cx("size-4", active ? "text-accent" : "text-faint group-hover:text-muted")} />
              {label}
            </Link>
          );
        })}
      </div>
      <div className="mt-auto flex flex-col gap-1 border-t hairline pt-4">
        <button onClick={toggleTheme} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          {theme === "dark" ? "Modo claro" : "Modo escuro"}
        </button>
        <button onClick={logout} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted hover:bg-surface-2 hover:text-fg">
          <LogOut className="size-4" />
          <span className="truncate">Sair{email ? ` · ${email}` : ""}</span>
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r hairline bg-elev lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <aside className="animate-in absolute top-0 left-0 h-full w-64 border-r hairline bg-elev" onClick={(e) => e.stopPropagation()}>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b hairline bg-bg/80 px-4 backdrop-blur lg:hidden">
          <Logo />
          <button aria-label="Menu" onClick={() => setOpen((o) => !o)} className="text-muted">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </header>
        <main className="grid-glow min-h-dvh">
          <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 md:py-10">{children}</div>
        </main>
      </div>
    </div>
  );
}
