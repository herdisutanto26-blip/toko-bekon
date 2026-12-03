"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import PesananForm from "@/components/PesananForm";
import SaringTanggal from "@/components/SaringTanggal";
import { db } from "@/lib/api";
import { formatRp, pesanError } from "@/lib/format";

type Pb = {
  id: string;
  nomor_pb: string;
  tanggal: string;
  total: number;
  persetujuan: "belum" | "diajukan" | "disetujui";
  supplier: { nama: string } | null;
};

function labelPersetujuan(nilai: Pb["persetujuan"]) {
  if (nilai === "diajukan") return "Menunggu acc";
  if (nilai === "disetujui") return "Disetujui";
  return "Belum diajukan";
}

function Dialog({
  judul,
  onTutup,
  children,
}: {
  judul: string;
  onTutup: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <h2 className="font-semibold text-gray-900">{judul}</h2>
          <button type="button" onClick={onTutup} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">×</button>
        </div>
        <div className="overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

export default function PesananPembelianPage() {
  const [cari, setCari] = useState("");
  const [rows, setRows] = useState<Pb[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [sukses, setSukses] = useState("");
  const [tambah, setTambah] = useState(false);
  const [ubahId, setUbahId] = useState<string | null>(null);
  const [segar, setSegar] = useState(0);
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [ditolak, setDitolak] = useState<Record<string, string>>({});

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    let q = db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,tanggal,total,persetujuan,supplier(nama)")
      .eq("status", "menunggu");
    if (dari) q = q.gte("tanggal", dari);
    if (sampai) q = q.lte("tanggal", sampai);
    q.order("tanggal", { ascending: false })
      .order("id")
      .limit(dari || sampai ? 500 : 200)
      .then(async ({ data, error: err }) => {
        if (batal) return;
        if (err) {
          setError(pesanError(err.message));
          setMemuat(false);
          return;
        }
        const daftar = (data ?? []) as unknown as Pb[];
        setRows(daftar);
        setError("");
        const ids = daftar.map((row) => row.id);
        const peta: Record<string, string> = {};
        if (ids.length > 0) {
          let minta = await db()
            .from("permintaan_stok")
            .select("pesanan_id,status,alasan_tolak,created_at")
            .in("pesanan_id", ids)
            .order("created_at", { ascending: false });
          if (minta.error && /alasan_tolak/i.test(minta.error.message)) {
            const ulang = await db()
              .from("permintaan_stok")
              .select("pesanan_id,status,created_at")
              .in("pesanan_id", ids)
              .order("created_at", { ascending: false });
            minta = ulang as unknown as typeof minta;
          }
          if (!batal && !minta.error) {
            const selesai = new Set<string>();
            for (const item of (minta.data ?? []) as { pesanan_id: string; status: string; alasan_tolak?: string | null }[]) {
              if (selesai.has(item.pesanan_id)) continue;
              selesai.add(item.pesanan_id);
              if (item.status === "ditolak") peta[item.pesanan_id] = (item.alasan_tolak ?? "").trim();
            }
          }
        }
        if (!batal) {
          setDitolak(peta);
          setMemuat(false);
        }
      });
    return () => { batal = true; };
  }, [dari, sampai, segar]);

  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? rows.filter((row) => row.nomor_pb.toLowerCase().includes(kata) || (row.supplier?.nama ?? "").toLowerCase().includes(kata))
    : rows;

  function selesai(hasil: { nomor: string; pembelianId?: string; persetujuan?: "belum" | "diajukan" | "disetujui"; dihapus?: boolean; mintaStok?: boolean }) {
    setTambah(false);
    setUbahId(null);
    const pesan = hasil.dihapus
      ? `${hasil.nomor} dihapus.`
      : hasil.mintaStok
      ? `${hasil.nomor} menunggu persetujuan perubahan stok di menu Persediaan.`
      : hasil.pembelianId
      ? `${hasil.nomor} masuk ke pembelian.`
      : hasil.persetujuan === "diajukan"
        ? `${hasil.nomor} diajukan ke kepala toko.`
        : hasil.persetujuan === "disetujui"
          ? `${hasil.nomor} disetujui. Cetak sudah bisa dipakai.`
          : hasil.persetujuan === "belum"
            ? `${hasil.nomor} dikembalikan. Stok fisik bisa diperbaiki.`
            : `Tersimpan: ${hasil.nomor}`;
    setSukses(pesan);
    setSegar((n) => n + 1);
  }

  return (
    <div>
      <style>{`@media print { @page { size: A4; margin: 12mm; } }`}</style>
      <div className="no-print">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-800">Pesanan Pembelian</h1>
        <button
          type="button"
          onClick={() => { setSukses(""); setUbahId(null); setTambah(true); }}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Tambah
        </button>
      </div>
      <p className="mb-4 max-w-2xl text-sm text-gray-500">
        Pesanan ke supplier. Isi stok fisik, ajukan ke kepala toko, lalu cetak setelah disetujui. Stok bertambah setelah masuk pembelian.
      </p>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {sukses && (
        <p className="mb-3 text-sm text-green-700">
          {sukses}{" "}
          {sukses.includes("pembelian") && <Link href="/pembelian" className="underline">Lihat pembelian</Link>}
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <input
          type="text"
          placeholder="Cari nomor PB atau supplier..."
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          className="w-72 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <SaringTanggal dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
        <button
          type="button"
          onClick={() => window.print()}
          disabled={memuat || tampil.length === 0}
          title="Membuka dialog cetak. Pilih Simpan sebagai PDF untuk menyimpan file."
          className="ml-auto rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Cetak / PDF
        </button>
      </div>
      {memuat ? (
        <p className="text-sm text-gray-500">Memuat data...</p>
      ) : error ? null : tampil.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-400">
          {kata || dari || sampai ? "Tidak ada pesanan pada saringan ini" : "Belum ada pesanan pembelian yang menunggu"}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                {["Nomor PB", "Tanggal", "Supplier", "Persetujuan", "Total"].map((h) => (
                  <th key={h} className="px-4 py-3 text-left font-medium text-gray-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tampil.map((row) => (
                <tr
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => { setSukses(""); setTambah(false); setUbahId(row.id); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { setSukses(""); setTambah(false); setUbahId(row.id); } }}
                  className="cursor-pointer hover:bg-gray-50"
                >
                  <td className="px-4 py-3 font-medium text-orange-700">{row.nomor_pb}</td>
                  <td className="px-4 py-3">{row.tanggal}</td>
                  <td className="px-4 py-3">{row.supplier?.nama ?? "—"}</td>
                  <td className={`px-4 py-3 ${row.id in ditolak ? "text-red-700" : row.persetujuan === "diajukan" ? "font-medium text-amber-800" : row.persetujuan === "disetujui" ? "text-green-700" : "text-gray-500"}`}>
                    {row.id in ditolak ? (
                      <div>
                        <p className="font-medium">Stok ditolak</p>
                        {ditolak[row.id] && <p className="mt-0.5 text-xs">{ditolak[row.id]}</p>}
                      </div>
                    ) : labelPersetujuan(row.persetujuan)}
                  </td>
                  <td className="px-4 py-3">{formatRp(Number(row.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tambah && (
        <Dialog judul="Pesanan pembelian baru" onTutup={() => setTambah(false)}>
          <PesananForm beli onBatal={() => setTambah(false)} onTersimpan={selesai} />
        </Dialog>
      )}
      {ubahId && (
        <Dialog judul="Ubah pesanan pembelian" onTutup={() => setUbahId(null)}>
          <PesananForm key={ubahId} beli pesananId={ubahId} onBatal={() => setUbahId(null)} onTersimpan={selesai} />
        </Dialog>
      )}
      </div>
      {!memuat && !tambah && !ubahId && tampil.length > 0 && (
        <RekapDaftar rows={tampil} dari={dari} sampai={sampai} cari={kata} ditolak={ditolak} />
      )}
    </div>
  );
}

function teksPeriode(dari: string, sampai: string) {
  if (dari && sampai) return `${dari} s.d. ${sampai}`;
  if (dari) return `mulai ${dari}`;
  if (sampai) return `sampai ${sampai}`;
  return "semua tanggal";
}

function RekapDaftar({
  rows,
  dari,
  sampai,
  cari,
  ditolak,
}: {
  rows: Pb[];
  dari: string;
  sampai: string;
  cari: string;
  ditolak: Record<string, string>;
}) {
  const total = rows.reduce((sum, row) => sum + Number(row.total), 0);
  return (
    <article className="rekap-cetak text-gray-900">
      <header className="mb-4 border-b border-gray-400 pb-3">
        <p className="text-sm font-semibold">Toko Bekon</p>
        <h1 className="text-xl font-bold">Pesanan Pembelian</h1>
        <p className="mt-1 text-sm">Periode: {teksPeriode(dari, sampai)}</p>
        {cari && <p className="text-sm">Pencarian: {cari}</p>}
        <p className="text-sm">{rows.length} pesanan menunggu · {formatRp(total)}</p>
      </header>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-gray-400 text-left">
            <th className="py-1 pr-3 font-medium">Nomor</th>
            <th className="py-1 pr-3 font-medium">Tanggal</th>
            <th className="py-1 pr-3 font-medium">Supplier</th>
            <th className="py-1 pr-3 font-medium">Persetujuan</th>
            <th className="py-1 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-gray-200">
              <td className="py-1 pr-3">{row.nomor_pb}</td>
              <td className="py-1 pr-3">{row.tanggal}</td>
              <td className="py-1 pr-3">{row.supplier?.nama ?? "—"}</td>
              <td className="py-1 pr-3">
                {row.id in ditolak ? `Stok ditolak${ditolak[row.id] ? ` — ${ditolak[row.id]}` : ""}` : labelPersetujuan(row.persetujuan)}
              </td>
              <td className="py-1 text-right">{formatRp(Number(row.total))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
