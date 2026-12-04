"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type Stok = { id: string; nomor: string; oleh: string; barang: string };
type Pesanan = { id: string; nomor: string; supplier: string; oleh: string };

function satu<T>(nilai: T | T[] | null | undefined): T | null {
  if (!nilai) return null;
  return Array.isArray(nilai) ? nilai[0] ?? null : nilai;
}

export function PengingatKeputusan() {
  const { user } = useAuth();
  const [stok, setStok] = useState<Stok[]>([]);
  const [pesanan, setPesanan] = useState<Pesanan[]>([]);
  const [buka, setBuka] = useState(false);
  const [ditutup, setDitutup] = useState("");

  const muat = useCallback(async () => {
    if (!user || user.peran !== "admin" || user.latihan) return;
    let minta = await db()
      .from("permintaan_stok")
      .select("id,diajukan_oleh,pesanan_pembelian(nomor_pb),permintaan_stok_item(nama,status)")
      .eq("status", "menunggu")
      .order("created_at");
    if (minta.error && /status/i.test(minta.error.message)) {
      const ulang = await db()
        .from("permintaan_stok")
        .select("id,diajukan_oleh,pesanan_pembelian(nomor_pb),permintaan_stok_item(nama)")
        .eq("status", "menunggu")
        .order("created_at");
      minta = ulang as unknown as typeof minta;
    }
    const pb = await db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,diajukan_oleh,supplier(nama)")
      .eq("status", "menunggu")
      .eq("persetujuan", "diajukan")
      .order("tanggal", { ascending: false });
    const daftarStok = minta.error
      ? []
      : ((minta.data ?? []) as {
          id: string;
          diajukan_oleh: string | null;
          pesanan_pembelian: { nomor_pb: string } | { nomor_pb: string }[] | null;
          permintaan_stok_item: { nama: string | null; status?: string | null }[] | { nama: string | null; status?: string | null } | null;
        }[]).map((item) => {
          const baris = item.permintaan_stok_item;
          const daftar = (Array.isArray(baris) ? baris : baris ? [baris] : [])
            .filter((row) => !row.status || row.status === "menunggu");
          const nama = daftar
            .map((row) => row.nama)
            .filter(Boolean)
            .slice(0, 2)
            .join(", ");
          return {
            id: item.id,
            nomor: satu(item.pesanan_pembelian)?.nomor_pb ?? "Pesanan",
            oleh: item.diajukan_oleh ?? "",
            barang: nama,
          };
        });
    const daftarPb = pb.error
      ? []
      : ((pb.data ?? []) as {
          id: string;
          nomor_pb: string;
          diajukan_oleh: string | null;
          supplier: { nama: string } | { nama: string }[] | null;
        }[]).map((item) => ({
          id: item.id,
          nomor: item.nomor_pb,
          supplier: satu(item.supplier)?.nama ?? "",
          oleh: item.diajukan_oleh ?? "",
        }));
    setStok(daftarStok);
    setPesanan(daftarPb);
    const kunci = [...daftarStok.map((item) => `s:${item.id}`), ...daftarPb.map((item) => `p:${item.id}`)].sort().join("|");
    if (kunci && kunci !== ditutup) setBuka(true);
  }, [user, ditutup]);

  useEffect(() => {
    if (!user || user.peran !== "admin" || user.latihan) return;
    const awal = window.setTimeout(() => { void muat(); }, 0);
    const ulang = window.setInterval(() => { void muat(); }, 45000);
    return () => {
      window.clearTimeout(awal);
      window.clearInterval(ulang);
    };
  }, [user, muat]);

  if (!user || user.peran !== "admin" || user.latihan) return null;
  const jumlah = stok.length + pesanan.length;
  if (jumlah === 0) return null;

  function tutup() {
    setDitutup([...stok.map((item) => `s:${item.id}`), ...pesanan.map((item) => `p:${item.id}`)].sort().join("|"));
    setBuka(false);
  }

  return (
    <>
      <div className="no-print border-b border-amber-200 bg-amber-50 px-4 py-2 md:px-6">
        <button type="button" onClick={() => setBuka(true)} className="text-sm font-medium text-amber-950">
          {jumlah} keputusan menunggu. Buka pengingat.
        </button>
      </div>
      {buka && (
        <div className="no-print fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="mt-16 w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Keputusan menunggu</h2>
                <p className="mt-1 text-sm text-gray-500">Muncul di semua menu supaya kepala toko tidak melewatkan permintaan.</p>
              </div>
              <button type="button" onClick={tutup} className="text-sm text-gray-500">Tutup</button>
            </div>
            {stok.length > 0 && (
              <div className="mb-4">
                <p className="text-sm font-medium text-gray-900">Perubahan stok ({stok.length})</p>
                <div className="mt-2 space-y-2">
                  {stok.map((item) => (
                    <Link key={item.id} href="/persediaan" onClick={tutup} className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                      <span>
                        <span className="font-medium text-gray-900">{item.nomor}{item.oleh ? ` · ${item.oleh}` : ""}</span>
                        {item.barang && <span className="mt-0.5 block text-xs text-gray-600">{item.barang}</span>}
                      </span>
                      <span className="shrink-0 text-orange-700">Putuskan</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
            {pesanan.length > 0 && (
              <div>
                <p className="text-sm font-medium text-gray-900">Persetujuan pemesanan ({pesanan.length})</p>
                <div className="mt-2 space-y-2">
                  {pesanan.map((item) => (
                    <Link
                      key={item.id}
                      href={`/pesanan-pembelian?buka=${item.id}`}
                      onClick={() => {
                        tutup();
                        window.dispatchEvent(new CustomEvent("toko-buka-pesanan", { detail: item.id }));
                      }}
                      className="flex items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm"
                    >
                      <span>
                        <span className="font-medium text-gray-900">{item.nomor}{item.supplier ? ` · ${item.supplier}` : ""}</span>
                        {item.oleh && <span className="mt-0.5 block text-xs text-gray-600">Diajukan {item.oleh}</span>}
                      </span>
                      <span className="shrink-0 text-orange-700">Putuskan</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
