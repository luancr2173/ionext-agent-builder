"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Input, Label } from "@/components/ui";
import { Logo } from "@/components/shell";
import { supabaseBrowser } from "@/lib/supabase/browser";

function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/agents";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return setError(error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : error.message);
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card animate-in w-full max-w-sm p-7">
      <Logo className="mb-8" />
      <h1 className="text-xl font-semibold tracking-tight">Entrar</h1>
      <p className="mt-1 mb-6 text-sm text-muted">Acesse o painel de engenharia de agentes.</p>
      <div className="space-y-4">
        <div>
          <Label>E-mail</Label>
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <Label>Senha</Label>
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-sm text-err">{error}</p>}
        <Button variant="primary" className="w-full" loading={loading}>
          Entrar
        </Button>
      </div>
      <p className="mt-6 text-xs text-faint">Os acessos são criados no painel do Supabase (Authentication → Users).</p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="grid-glow grid min-h-dvh place-items-center p-6">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
