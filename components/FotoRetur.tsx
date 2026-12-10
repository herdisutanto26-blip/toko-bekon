"use client";

import { useCallback, useEffect, useState } from "react";
import { db, rpc } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { kompresFoto, urlFoto, type FotoLampiran } from "@/lib/foto";

type Foto = FotoLampiran & { tampil: string };

function siap(item: FotoLampiran): Foto {
  return { ...item, tampil: urlFoto(item.isi) };
}

/** Foto barang retur penjualan (1–3 foto, maks 100 KB). Disimpan langsung tiap berubah. */
export default function FotoRetur({ returId, onBerubah }: { returId: string; onBerubah?: (jumlah: number) => void }) {
  const { user } = useAuth();
  const [foto, setFoto] = useState<Foto[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const muat = useCallback(async () => {
    setMemuat(true);
    const { data, error: err } = await db()
      .from("lampiran_retur_penjualan")
      .select("nama,isi")
      .eq("retur_id", returId)
      .order("created_at");
    if (err) setError(err.message);
    setFoto(((data ?? []) as { nama: string | null; isi: string }[]).map((row) => siap({ nama: row.nama ?? "foto.jpg", isi: row.isi })));
    setMemuat(false);
  }, [returId]);

  useEffect(() => {
    const awal = window.setTimeout(() => { void muat(); }, 0);
    return () => window.clearTimeout(awal);
  }, [muat]);

  async function simpan(daftar: Foto[]) {
    await rpc("simpan_foto_retur_penjualan", {
      retur_id: returId,
      foto: daftar.map((item) => ({ nama: item.nama, isi: item.isi })),
      oleh: user?.nama ?? "",
    });
    setFoto(daftar);
    onBerubah?.(daftar.length);
    window.dispatchEvent(new Event("toko-segarkan-foto-retur"));
  }

  async function unggah(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError("");
    const sisa = 3 - foto.length;
    if (sisa <= 0) {
      setError("Foto barang retur maksimal 3");
      return;
    }
    setSaving(true);
    try {
      const baru: Foto[] = [];
      for (const file of Array.from(files).slice(0, sisa)) baru.push(siap(await kompresFoto(file)));
      await simpan([...foto, ...baru].slice(0, 3));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal disimpan");
    } finally {
      setSaving(false);
    }
  }

  async function hapus(index: number) {
    if (foto.length <= 1) {
      setError("Minimal 1 foto. Tambahkan foto pengganti dulu, baru hapus yang lama.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await simpan(foto.filter((_, i) => i !== index));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal dihapus");
    } finally {
      setSaving(false);
    }
  }

  const penuh = foto.length >= 3;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ${saving || penuh || user?.latihan ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50"}`}>
          {saving ? "Menyimpan foto..." : "Pilih foto barang"}
          <input
            type="file"
            accept="image/*"
            multiple
            disabled={saving || penuh || user?.latihan}
            onChange={(e) => { void unggah(e.target.files); e.target.value = ""; }}
            className="sr-only"
          />
        </label>
        <span className="text-xs text-gray-600">1–3 foto, otomatis diperkecil ke 100 KB.</span>
      </div>
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {memuat ? (
        <p className="mt-2 text-xs text-gray-500">Memuat foto...</p>
      ) : foto.length === 0 ? (
        <p className="mt-2 text-xs font-medium text-red-700">Belum ada foto barang retur.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {foto.map((item, i) => (
            <div key={`${item.nama}-${i}`} className="relative">
              <a href={item.tampil} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.tampil} alt={item.nama} className="h-20 w-20 rounded-lg border border-gray-200 object-cover" />
              </a>
              <button
                type="button"
                onClick={() => { void hapus(i); }}
                disabled={saving || user?.latihan}
                className="absolute -right-1.5 -top-1.5 h-6 w-6 rounded-full bg-white text-sm leading-none text-gray-700 shadow disabled:opacity-50"
                aria-label="Hapus foto"
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
