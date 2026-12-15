"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import FotoRetur from "@/components/FotoRetur";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRp } from "@/lib/format";

type Retur = {
  id: string;
  nomor_retur: string;
  tanggal: string;
  total: number;
  nomor_nota: string;
  kode_proyek: string | null;
  nama_proyek: string | null;
};

const PERAN = ["kasir", "admin"];

/**
 * Retur penjualan Bekon (dari retur bahan Bekon Pro) wajib berfoto barang.
 * Selama belum dilampirkan: pita merah selalu tampil, jendela pengingat terbuka lagi
 * di setiap pindah menu dan tiap 2 menit.
 */
export function PengingatFotoRetur() {
  const { user } = useAuth();
  const pathname = usePathname();
  const [daftar, setDaftar] = useState<Retur[]>([]);
  const [buka, setBuka] = useState(false);
  const aktif = !!user && PERAN.includes(user.peran) && !user.latihan;

  const muat = useCallback(async () => {
    if (!aktif) return;
    const { data, error } = await db()
      .from("retur_bekon_tanpa_foto")
      .select("id,nomor_retur,tanggal,total,nomor_nota,kode_proyek,nama_proyek")
      .order("tanggal")
      .order("nomor_retur");
    if (error) return;
    const baris = (data ?? []) as Retur[];
    setDaftar(baris);
    if (baris.length > 0) setBuka(true);
  }, [aktif]);

  useEffect(() => {
    if (!aktif) return;
    const awal = window.setTimeout(() => { void muat(); }, 0);
    const ulang = window.setInterval(() => { void muat(); }, 120000);
    const segarkan = () => { void muat(); };
    window.addEventListener("toko-segarkan-foto-retur", segarkan);
    return () => {
      window.clearTimeout(awal);
      window.clearInterval(ulang);
      window.removeEventListener("toko-segarkan-foto-retur", segarkan);
    };
  }, [aktif, muat, pathname]);

  if (!aktif || daftar.length === 0) return null;

  return (
    <>
      <div className="no-print border-b border-red-200 bg-red-50 px-4 py-2 md:px-6">
        <button type="button" onClick={() => setBuka(true)} className="text-left text-sm font-medium text-red-800">
          {daftar.length} retur penjualan Bekon belum ada foto barangnya. Lampirkan sekarang.
        </button>
      </div>
      {buka && (
        <div className="no-print fixed inset-0 z-[61] flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="mt-16 w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Foto barang retur wajib</h2>
                <p className="mt-1 text-sm text-gray-500">
                  Retur barang pelanggan Bekon (otomatis dari Bekon Pro atau dicatat di toko). Foto barang yang dikembalikan (1–3 foto). Pengingat ini muncul terus sampai fotonya dilampirkan.
                </p>
              </div>
              <button type="button" onClick={() => setBuka(false)} className="shrink-0 text-sm text-gray-500">Nanti</button>
            </div>
            <div className="space-y-3">
              {daftar.map((item) => (
                <div key={item.id} className="rounded-lg border border-red-200 bg-red-50/50 px-3 py-3 text-sm">
                  <p className="font-medium text-gray-900">
                    {item.nomor_retur} · {formatRp(Number(item.total))}
                  </p>
                  <p className="mb-2 mt-0.5 text-xs text-gray-600">
                    {item.tanggal} · Nota {item.nomor_nota}
                    {item.kode_proyek || item.nama_proyek ? ` · ${[item.kode_proyek, item.nama_proyek].filter(Boolean).join(" ")}` : ""}
                  </p>
                  <FotoRetur returId={item.id} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
