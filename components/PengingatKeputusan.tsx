"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { db, rpc } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRp, pesanError, todayIso } from "@/lib/format";

type Stok = { id: string; nomor: string; oleh: string; barang: string };
type Pesanan = { id: string; nomor: string; supplier: string; oleh: string };
type Masuk = { id: string; nomor: string; supplier: string; total: number; cara: string; oleh: string };
type Kembali = { id: string; nomor: string; supplier: string; oleh: string; alasan: string };

function labelCara(cara: string) {
  if (cara === "tunai") return "tunai, langsung lunas";
  if (cara === "transfer") return "transfer, langsung lunas";
  if (cara === "tempo") return "hutang";
  return "nota pembelian";
}

function satu<T>(nilai: T | T[] | null | undefined): T | null {
  if (!nilai) return null;
  return Array.isArray(nilai) ? nilai[0] ?? null : nilai;
}

export function PengingatKeputusan() {
  const router = useRouter();
  const { user } = useAuth();
  const [stok, setStok] = useState<Stok[]>([]);
  const [pesanan, setPesanan] = useState<Pesanan[]>([]);
  const [masuk, setMasuk] = useState<Masuk[]>([]);
  const [kembali, setKembali] = useState<Kembali[]>([]);
  const [buka, setBuka] = useState(false);
  const [ditutup, setDitutup] = useState("");
  const [sedang, setSedang] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");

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
    const hariIni = todayIso();
    let pb = await db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,diajukan_oleh,supplier(nama)")
      .eq("status", "menunggu")
      .eq("persetujuan", "diajukan")
      .neq("kembali_status", "diajukan")
      .lte("tanggal", hariIni)
      .order("tanggal", { ascending: false });
    if (pb.error && /kembali_status/i.test(pb.error.message)) {
      pb = await db()
        .from("pesanan_pembelian")
        .select("id,nomor_pb,diajukan_oleh,supplier(nama)")
        .eq("status", "menunggu")
        .eq("persetujuan", "diajukan")
        .lte("tanggal", hariIni)
        .order("tanggal", { ascending: false });
    }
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
    let masukPb = await db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,total,cara_bayar,diajukan_masuk_oleh,supplier(nama)")
      .eq("status", "menunggu")
      .eq("persetujuan", "disetujui")
      .eq("masuk_status", "diajukan")
      .neq("kembali_status", "diajukan")
      .lte("tanggal", hariIni)
      .order("tanggal", { ascending: false });
    if (masukPb.error && /kembali_status/i.test(masukPb.error.message)) {
      masukPb = await db()
        .from("pesanan_pembelian")
        .select("id,nomor_pb,total,cara_bayar,diajukan_masuk_oleh,supplier(nama)")
        .eq("status", "menunggu")
        .eq("persetujuan", "disetujui")
        .eq("masuk_status", "diajukan")
        .lte("tanggal", hariIni)
        .order("tanggal", { ascending: false });
    }
    const daftarMasuk = masukPb.error
      ? []
      : ((masukPb.data ?? []) as {
          id: string;
          nomor_pb: string;
          total: number;
          cara_bayar: string | null;
          diajukan_masuk_oleh: string | null;
          supplier: { nama: string } | { nama: string }[] | null;
        }[]).map((item) => ({
          id: item.id,
          nomor: item.nomor_pb,
          supplier: satu(item.supplier)?.nama ?? "",
          total: Number(item.total) || 0,
          cara: item.cara_bayar ?? "",
          oleh: item.diajukan_masuk_oleh ?? "",
        }));
    const kembaliPb = await db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,alasan_minta_kembali,diminta_kembali_oleh,supplier(nama)")
      .eq("status", "menunggu")
      .eq("kembali_status", "diajukan")
      .lte("tanggal", hariIni)
      .order("tanggal", { ascending: false });
    const daftarKembali = kembaliPb.error
      ? []
      : ((kembaliPb.data ?? []) as {
          id: string;
          nomor_pb: string;
          alasan_minta_kembali: string | null;
          diminta_kembali_oleh: string | null;
          supplier: { nama: string } | { nama: string }[] | null;
        }[]).map((item) => ({
          id: item.id,
          nomor: item.nomor_pb,
          supplier: satu(item.supplier)?.nama ?? "",
          oleh: item.diminta_kembali_oleh ?? "",
          alasan: (item.alasan_minta_kembali ?? "").trim(),
        }));
    setStok(daftarStok);
    setPesanan(daftarPb);
    setMasuk(daftarMasuk);
    setKembali(daftarKembali);
    const kunci = [
      ...daftarStok.map((item) => `s:${item.id}`),
      ...daftarPb.map((item) => `p:${item.id}`),
      ...daftarMasuk.map((item) => `m:${item.id}`),
      ...daftarKembali.map((item) => `k:${item.id}`),
    ].sort().join("|");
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

  async function setujuiMasuk(item: Masuk) {
    if (!user) return;
    if (!window.confirm(`Setujui ${item.nomor} masuk pembelian? Nota tercatat otomatis sebagai ${labelCara(item.cara)}.`)) return;
    setSedang(item.id);
    setError("");
    setInfo("");
    try {
      await rpc("setujui_masuk_pembelian", {
        id: item.id,
        peran: "admin",
        disetujui_oleh: user.nama,
        dicatat_oleh: user.nama,
      });
      setInfo(`${item.nomor} masuk ke pembelian.`);
      window.dispatchEvent(new Event("toko-segarkan-pesanan"));
      await muat();
    } catch (err) {
      setError(pesanError(err instanceof Error ? err.message : "Gagal menyetujui masuk pembelian"));
    } finally {
      setSedang("");
    }
  }

  async function accKembali(item: Kembali) {
    if (!user) return;
    if (!window.confirm(`ACC ${item.nomor}? Pesanan kembali ke pengisian.`)) return;
    setSedang(item.id);
    setError("");
    setInfo("");
    try {
      await rpc("setujui_minta_kembali_pesanan_pembelian", {
        id: item.id,
        peran: "admin",
        alasan: item.alasan,
      });
      setInfo(`${item.nomor} dikembalikan ke pengisian.`);
      window.dispatchEvent(new Event("toko-segarkan-pesanan"));
      await muat();
    } catch (err) {
      setError(pesanError(err instanceof Error ? err.message : "Gagal ACC permintaan kembali"));
    } finally {
      setSedang("");
    }
  }

  async function tolakKembali(item: Kembali) {
    const alasan = window.prompt(`Alasan menolak permintaan ${item.nomor}:`);
    if (alasan == null) return;
    if (!alasan.trim()) {
      setError("Alasan penolakan wajib diisi");
      return;
    }
    setSedang(item.id);
    setError("");
    setInfo("");
    try {
      await rpc("tolak_minta_kembali_pesanan_pembelian", {
        id: item.id,
        peran: "admin",
        alasan: alasan.trim(),
      });
      setInfo(`Permintaan ${item.nomor} ditolak. Pesanan tetap di tahap sekarang.`);
      window.dispatchEvent(new Event("toko-segarkan-pesanan"));
      await muat();
    } catch (err) {
      setError(pesanError(err instanceof Error ? err.message : "Gagal menolak permintaan kembali"));
    } finally {
      setSedang("");
    }
  }

  async function kembalikanMasuk(item: Masuk) {
    if (!window.confirm(`Kembalikan ${item.nomor}? Nota atau foto bisa diperbaiki, lalu diajukan lagi.`)) return;
    setSedang(item.id);
    setError("");
    setInfo("");
    try {
      await rpc("kembalikan_masuk_pembelian", { id: item.id, peran: "admin" });
      setInfo(`${item.nomor} dikembalikan. Masuk pembelian bisa diajukan lagi.`);
      window.dispatchEvent(new Event("toko-segarkan-pesanan"));
      await muat();
    } catch (err) {
      setError(pesanError(err instanceof Error ? err.message : "Gagal mengembalikan"));
    } finally {
      setSedang("");
    }
  }

  if (!user || user.peran !== "admin" || user.latihan) return null;
  const jumlah = stok.length + pesanan.length + masuk.length + kembali.length;
  if (jumlah === 0 && !buka) return null;

  function tutup() {
    setDitutup([
      ...stok.map((item) => `s:${item.id}`),
      ...pesanan.map((item) => `p:${item.id}`),
      ...masuk.map((item) => `m:${item.id}`),
      ...kembali.map((item) => `k:${item.id}`),
    ].sort().join("|"));
    setBuka(false);
  }

  function bukaPesanan(id: string) {
    tutup();
    window.dispatchEvent(new CustomEvent("toko-buka-pesanan", { detail: id }));
    router.push(`/pesanan-pembelian?buka=${id}`);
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
                <p className="mt-1 text-sm text-gray-500">Muncul di semua menu supaya kepala toko tidak melewatkan permintaan. Pesanan pembelian yang tanggalnya belum tiba tidak ditampilkan.</p>
              </div>
              <button type="button" onClick={tutup} className="text-sm text-gray-500">Tutup</button>
            </div>
            {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            {info && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{info}</p>}
            {kembali.length > 0 && (
              <div className="mb-4">
                <p className="text-sm font-medium text-gray-900">Minta dikembalikan ({kembali.length})</p>
                <p className="mt-1 text-xs text-gray-500">ACC supaya pesanan kembali ke pengisian. Pengisi bisa merevisi nama, qty, harga, atau barang.</p>
                <div className="mt-2 space-y-2">
                  {kembali.map((item) => (
                    <div key={item.id} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                      <Link
                        href={`/pesanan-pembelian?buka=${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          bukaPesanan(item.id);
                        }}
                        className="block rounded-md hover:bg-amber-100"
                      >
                        <p className="font-medium text-orange-800 underline">{item.nomor}{item.supplier ? ` · ${item.supplier}` : ""}</p>
                        <p className="mt-0.5 text-xs text-gray-600">
                          {item.oleh ? `Diminta ${item.oleh}` : "Permintaan kembali"}{item.alasan ? ` · ${item.alasan}` : ""}
                        </p>
                      </Link>
                      <div className="mt-2 flex justify-end gap-2">
                        <Link
                          href={`/pesanan-pembelian?buka=${item.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            bukaPesanan(item.id);
                          }}
                          className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-medium text-orange-800"
                        >
                          Cek
                        </Link>
                        <button type="button" onClick={() => { void tolakKembali(item); }} disabled={sedang !== ""} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-50">
                          Tolak
                        </button>
                        <button type="button" onClick={() => { void accKembali(item); }} disabled={sedang !== ""} className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                          {sedang === item.id ? "Memproses..." : "ACC"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {masuk.length > 0 && (
              <div className="mb-4">
                <p className="text-sm font-medium text-gray-900">Masuk pembelian ({masuk.length})</p>
                <p className="mt-1 text-xs text-gray-500">Klik nomornya untuk cek pesanan dulu. Setujui di sini kalau sudah cocok; nota tercatat otomatis.</p>
                <div className="mt-2 space-y-2">
                  {masuk.map((item) => (
                    <div key={item.id} className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm">
                      <Link
                        href={`/pesanan-pembelian?buka=${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          bukaPesanan(item.id);
                        }}
                        className="block rounded-md hover:bg-orange-100"
                      >
                        <p className="font-medium text-orange-800 underline">{item.nomor}{item.supplier ? ` · ${item.supplier}` : ""}</p>
                        <p className="mt-0.5 text-xs text-gray-600">
                          {formatRp(item.total)} · {labelCara(item.cara)}{item.oleh ? ` · diajukan ${item.oleh}` : ""}
                        </p>
                      </Link>
                      <div className="mt-2 flex justify-end gap-2">
                        <Link
                          href={`/pesanan-pembelian?buka=${item.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            bukaPesanan(item.id);
                          }}
                          className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-medium text-orange-800"
                        >
                          Cek
                        </Link>
                        <button type="button" onClick={() => { void kembalikanMasuk(item); }} disabled={sedang !== ""} className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-50">
                          Kembalikan
                        </button>
                        <button type="button" onClick={() => { void setujuiMasuk(item); }} disabled={sedang !== ""} className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                          {sedang === item.id ? "Menyetujui..." : "Setujui"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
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
                      onClick={(e) => {
                        e.preventDefault();
                        bukaPesanan(item.id);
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
