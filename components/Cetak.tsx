"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Merek } from "@/components/Merek";
import { db } from "@/lib/api";
import { formatRp } from "@/lib/format";

const petunjuk = "Membuka dialog cetak. Pilih Simpan sebagai PDF untuk menyimpan file.";
const gayaLembar = `@media print { @page { size: A4; margin: 14mm; } body > .flex.h-dvh { display: none !important; } .lembar-cetak { display: block !important; width: 100% !important; max-width: 100% !important; } .lembar-cetak table { width: 100% !important; table-layout: fixed !important; } body[data-cetak="harga"] .lembar-tanpa-harga, body[data-cetak="tanpa-harga"] .lembar-harga { display: none !important; } }`;

type Profil = { alamat: string | null; telepon: string | null };

export function TombolCetak({
  disabled,
  className = "rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40",
}: {
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button type="button" onClick={() => window.print()} disabled={disabled} title={petunjuk} className={className}>
      Cetak / PDF
    </button>
  );
}

export function teksPeriode(dari: string, sampai: string) {
  if (dari && sampai) return `${dari} s.d. ${sampai}`;
  if (dari) return `mulai ${dari}`;
  if (sampai) return `sampai ${sampai}`;
  return "semua tanggal";
}

export function RekapDaftar({
  judul,
  dari,
  sampai,
  cari,
  ringkas,
  kolom,
  baris,
  kanan = [],
}: {
  judul: string;
  dari: string;
  sampai: string;
  cari?: string;
  ringkas: string;
  kolom: string[];
  baris: { key: string; sel: string[] }[];
  kanan?: number[];
}) {
  const rata = new Set(kanan);
  return (
    <article className="rekap-cetak text-gray-900">
      <style>{`@media print { @page { size: A4; margin: 12mm; } }`}</style>
      <header className="mb-4 border-b border-gray-400 pb-3">
        <p className="text-sm font-semibold">Toko Bekon</p>
        <h1 className="text-xl font-bold">{judul}</h1>
        <p className="mt-1 text-sm">Periode: {teksPeriode(dari, sampai)}</p>
        {cari ? <p className="text-sm">Pencarian: {cari}</p> : null}
        <p className="text-sm">{ringkas}</p>
      </header>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-y border-gray-400 text-left">
            {kolom.map((nama, i) => (
              <th key={nama} className={`py-1 pr-3 font-medium ${rata.has(i) ? "text-right" : ""}`}>{nama}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {baris.map((row) => (
            <tr key={row.key} className="border-b border-gray-200">
              {row.sel.map((sel, i) => (
                <td key={`${row.key}-${i}`} className={`py-1 pr-3 ${rata.has(i) ? "text-right" : ""}`}>{sel}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

function tanggalTampil(iso: string) {
  const [tahun, bulan, hari] = iso.split("-");
  if (!tahun || !bulan || !hari) return iso;
  return `${hari}/${bulan}/${tahun}`;
}

export type BarisLembar = {
  key: string;
  nama: string;
  qty: string;
  harga: string;
  jumlah: string;
  stokProgram?: string;
  stokFisik?: string;
};

export function LembarCetak({
  judul,
  nomor,
  tanggal,
  pihakLabel,
  pihak,
  alamat,
  telepon,
  baris,
  tambahan,
  total,
  catatan,
  kaki,
  tanpaHarga = false,
  kelas = "lembar-nota",
  pengirim,
  penerima,
}: {
  judul: string;
  nomor: string;
  tanggal: string;
  pihakLabel: string;
  pihak: string;
  alamat?: string;
  telepon?: string;
  baris: BarisLembar[];
  tambahan?: { label: string; nilai: string }[];
  total: number;
  catatan?: string;
  kaki?: string;
  tanpaHarga?: boolean;
  kelas?: string;
  pengirim?: string | null;
  penerima?: string;
}) {
  const adaStok = !tanpaHarga && baris.some((b) => b.stokProgram || b.stokFisik);
  const [profil, setProfil] = useState<Profil | null>(null);
  useEffect(() => {
    db().from("profil").select("alamat,telepon").eq("id", 1).maybeSingle().then(({ data }) => {
      setProfil((data as Profil | null) ?? null);
    });
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <article className={`rekap-cetak lembar-cetak bg-white text-gray-900 ${kelas}`}>
      <style>{gayaLembar}</style>
      <header className="mb-5 border-b border-gray-400 pb-4">
        <Merek logo="h-12 w-auto" nama="text-2xl" />
        {profil?.alamat?.trim() && <p className="mt-2 whitespace-pre-line text-sm">{profil.alamat.trim()}</p>}
        {profil?.telepon?.trim() && <p className="text-sm">WA/Telp: {profil.telepon.trim()}</p>}
        <h1 className="mt-3 text-xl font-bold">{judul}</h1>
        <p className="text-sm">{nomor || "Belum disimpan"} · {tanggalTampil(tanggal)}</p>
      </header>
      <p className="text-sm font-semibold">{pihakLabel}</p>
      <p className="text-base font-semibold">{pihak || "—"}</p>
      {alamat?.trim() && <p className="whitespace-pre-line text-sm">{alamat.trim()}</p>}
      {telepon?.trim() && <p className="text-sm">Telp: {telepon.trim()}</p>}
      <table className="mb-4 mt-4 w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-y border-gray-400 text-left">
            <th className={`${tanpaHarga ? "w-[70%]" : adaStok ? "w-[30%]" : "w-[46%]"} py-1.5 pr-2 font-medium`}>Barang</th>
            <th className={`${tanpaHarga ? "w-[30%]" : "w-[12%]"} py-1.5 pr-2 text-right font-medium`}>Qty</th>
            {adaStok && <th className="w-[14%] py-1.5 pr-2 text-right font-medium">Stok program</th>}
            {adaStok && <th className="w-[14%] py-1.5 pr-2 text-right font-medium">Stok fisik</th>}
            {!tanpaHarga && <th className="w-[15%] py-1.5 pr-2 text-right font-medium">Harga</th>}
            {!tanpaHarga && <th className="w-[15%] py-1.5 text-right font-medium">Jumlah</th>}
          </tr>
        </thead>
        <tbody>
          {baris.map((b) => (
            <tr key={b.key} className="border-b border-gray-200">
              <td className="py-1.5 pr-2 break-words">{b.nama}</td>
              <td className="py-1.5 pr-2 text-right">{b.qty}</td>
              {adaStok && <td className="py-1.5 pr-2 text-right">{b.stokProgram}</td>}
              {adaStok && <td className="py-1.5 pr-2 text-right">{b.stokFisik}</td>}
              {!tanpaHarga && <td className="py-1.5 pr-2 text-right">{b.harga}</td>}
              {!tanpaHarga && <td className="py-1.5 text-right">{b.jumlah}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!tanpaHarga && tambahan?.map((barisTambahan) => (
        <p key={barisTambahan.label} className="text-right text-sm">{barisTambahan.label} {barisTambahan.nilai}</p>
      ))}
      {!tanpaHarga && <p className="text-right text-base font-bold">Total {formatRp(total)}</p>}
      {catatan?.trim() && <p className="mt-4 text-sm">Catatan: {catatan.trim()}</p>}
      {tanpaHarga && (pengirim != null || penerima) && (
        <div className={`mt-12 grid text-sm ${pengirim == null ? "grid-cols-1" : "grid-cols-2"}`}>
          {pengirim != null && (
            <div>
              <p>Pengirim</p>
              <p className="mt-2 font-semibold">{pengirim}</p>
            </div>
          )}
          <div className={pengirim == null ? "ml-auto w-40 text-center" : "text-right"}>
            <p>Penerima</p>
            {penerima?.trim() && <p className="mt-2 font-semibold">{penerima.trim()}</p>}
          </div>
        </div>
      )}
      {kaki && <p className="mt-8 text-sm text-gray-700">{kaki}</p>}
    </article>,
    document.body
  ) as ReactNode;
}
