import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { supabaseServer } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: staff } = await sb.rpc("app_is_staff");
  if (staff !== true) redirect("/app"); // cliente do app não vê o Builder
  return <Shell email={data.user.email}>{children}</Shell>;
}
