import "server-only";
import type { requireUser } from "./supabase/server";

export async function upsertClient(sb: Awaited<ReturnType<typeof requireUser>>["sb"], ownerId: string, name: string, segment: string) {
  const { data: existing } = await sb.from("clients").select("id").eq("owner_id", ownerId).eq("name", name).maybeSingle();
  if (existing) return existing.id as string;
  const { data, error } = await sb.from("clients").insert({ owner_id: ownerId, name, segment }).select("id").single();
  if (error) throw error;
  return data.id as string;
}
