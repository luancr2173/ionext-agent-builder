import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { supabaseServer } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");
  return <Shell email={data.user.email}>{children}</Shell>;
}
