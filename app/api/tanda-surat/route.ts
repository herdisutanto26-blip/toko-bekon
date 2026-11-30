import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import path from "node:path";

export const runtime = "nodejs";

function kunciLayanan() {
  const dariEnv = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (dariEnv) return dariEnv;
  if (process.env.NODE_ENV === "production") return "";
  try {
    const berkas = readFileSync(path.resolve(process.cwd(), "..", "bekon-pro", ".env.local"), "utf8");
    const baris = berkas.split(/\r?\n/).find((l) => l.startsWith("SUPABASE_SERVICE_ROLE_KEY="));
    return baris?.slice("SUPABASE_SERVICE_ROLE_KEY=".length).trim().replace(/^"|"$/g, "") ?? "";
  } catch {
    return "";
  }
}

export async function GET(request: Request) {
  const po = new URL(request.url).searchParams.get("po") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(po)) return Response.json({ penerima: "" }, { status: 400 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const kunci = kunciLayanan();
  if (!url || !kunci) return Response.json({ penerima: "" });

  const sb = createClient(url, kunci);
  const { data: order } = await sb
    .from("material_purchase_orders")
    .select("received_by_name,project_id,supplier_name")
    .eq("id", po)
    .maybeSingle();
  const baris = order as { received_by_name: string | null; project_id: string | null; supplier_name: string | null } | null;
  if (!baris || baris.supplier_name?.trim().toLowerCase() !== "toko bekon") return Response.json({ penerima: "" });

  const langsung = baris.received_by_name?.trim() ?? "";
  if (langsung || !baris.project_id) return Response.json({ penerima: langsung });

  const { data: se } = await sb
    .from("project_site_engineers")
    .select("profile:profiles!profile_id(full_name,is_active)")
    .eq("project_id", baris.project_id);
  const nama = ((se ?? []) as { profile: { full_name: string | null; is_active?: boolean | null } | { full_name: string | null; is_active?: boolean | null }[] | null }[])
    .map((row) => (Array.isArray(row.profile) ? row.profile[0] : row.profile))
    .filter((profil) => profil && profil.is_active !== false)
    .map((profil) => profil?.full_name?.trim() ?? "")
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "id"));
  return Response.json({ penerima: nama.join(", ") });
}
