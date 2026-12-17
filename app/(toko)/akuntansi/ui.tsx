"use client";

import { useEffect, type ReactNode } from "react";
import { TombolCetak, teksPeriode } from "@/components/Cetak";
import { formatRp } from "@/lib/format";

const gayaLaporan = (orientasi: "portrait" | "landscape") => `@media print {
  @page { size: A4 ${orientasi}; margin: 12mm; }
  .flex.h-dvh { display: block !important; }
  .laporan-cetak .overflow-x-auto { overflow: visible !important; }
  .laporan-cetak .max-w-2xl, .laporan-cetak .max-w-3xl { max-width: none !important; }
  .laporan-cetak thead { display: table-header-group; }
  .laporan-cetak tr { break-inside: avoid; page-break-inside: avoid; }
  .laporan-cetak h2 { break-after: avoid; page-break-after: avoid; }
  .laporan-cetak th, .laporan-cetak td { border-bottom: 1px solid #e5e7eb; }
  .laporan-cetak thead th { border-bottom: 1px solid #111; color: #111; }
  .laporan-cetak .text-gray-400 { color: #374151 !important; }
}`;

function useJudulCetak(judul: string) {
  useEffect(() => {
    const lama = document.title;
    const siapkan = () => {
      document.title = judul;
    };
    const pulih = () => {
      document.title = lama;
    };
    window.addEventListener("beforeprint", siapkan);
    window.addEventListener("afterprint", pulih);
    return () => {
      window.removeEventListener("beforeprint", siapkan);
      window.removeEventListener("afterprint", pulih);
      document.title = lama;
    };
  }, [judul]);
}

export function KepalaLaporan({
  judul,
  berkas,
  dari,
  sampai,
  keterangan,
  orientasi = "portrait",
  nonaktif,
  children,
}: {
  judul: string;
  berkas?: string;
  dari?: string;
  sampai?: string;
  keterangan?: string;
  orientasi?: "portrait" | "landscape";
  nonaktif?: boolean;
  children?: ReactNode;
}) {
  useJudulCetak(berkas || judul);
  return (
    <>
      <style>{gayaLaporan(orientasi)}</style>
      <header className="rekap-cetak mb-4 border-b border-gray-800 pb-3">
        <p className="text-sm font-semibold">Toko Bekon</p>
        <h1 className="text-xl font-bold">{judul}</h1>
        {(dari || sampai) && <p className="mt-1 text-sm">Periode: {teksPeriode(dari ?? "", sampai ?? "")}</p>}
        {keterangan ? <p className="text-sm">{keterangan}</p> : null}
      </header>
      <div className="no-print mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mb-2 text-2xl font-bold text-gray-800">{judul}</h1>
          {children}
        </div>
        <TombolCetak disabled={nonaktif} className="shrink-0 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40" />
      </div>
    </>
  );
}

export function Baris({
  kode,
  label,
  nilai,
  tebal,
  garis,
  kedalaman = 0,
  tanpaNilai,
}: {
  kode?: string;
  label: string;
  nilai?: number;
  tebal?: boolean;
  garis?: boolean;
  kedalaman?: number;
  tanpaNilai?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-4 py-2 ${garis ? "border-t border-gray-200" : ""} ${tebal ? "font-semibold text-gray-900" : "text-gray-700"}`}
      style={{ paddingLeft: kedalaman ? `${kedalaman * 1.1}rem` : undefined }}
    >
      <span>{kode ? `${kode}  ${label}` : label}</span>
      {!tanpaNilai && <span className={`tabular-nums ${(nilai ?? 0) < 0 ? "text-red-700" : ""}`}>{formatRp(nilai ?? 0)}</span>}
    </div>
  );
}

export function Rentang({
  dari,
  sampai,
  onDari,
  onSampai,
}: {
  dari: string;
  sampai: string;
  onDari: (nilai: string) => void;
  onSampai: (nilai: string) => void;
}) {
  return (
    <div className="mb-6 flex gap-3">
      <label className="text-sm text-gray-600">
        Dari
        <input type="date" value={dari} onChange={(e) => onDari(e.target.value)} className="mt-1 block rounded-lg border border-gray-300 px-3 py-2" />
      </label>
      <label className="text-sm text-gray-600">
        Sampai
        <input type="date" value={sampai} onChange={(e) => onSampai(e.target.value)} className="mt-1 block rounded-lg border border-gray-300 px-3 py-2" />
      </label>
    </div>
  );
}

export function Status({ memuat, error }: { memuat: boolean; error: string }) {
  return (
    <>
      {memuat && <p className="mb-4 text-sm text-gray-500">Memuat...</p>}
      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
    </>
  );
}

export function Catatan({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 max-w-3xl text-xs text-gray-400">{children}</p>;
}

export function Uang({ nilai }: { nilai: number }) {
  const warna = nilai < 0 ? "text-red-700" : nilai === 0 ? "text-gray-400" : "text-gray-900";
  return <span className={`tabular-nums ${warna}`}>{formatRp(nilai)}</span>;
}
