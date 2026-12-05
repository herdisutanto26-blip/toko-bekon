"use client";

import { useEffect, useMemo, useState } from "react";
import { muatKartuStok, type BarisKartuStok } from "@/lib/kartu-stok";
import { pesanError } from "@/lib/format";

type Barang = {
  id: string;
  nama: string;
  kode_sku: string | null;
  stok: number;
  satuan?: string;
};

type Props = {
  barang: Barang;
  bolehCatat?: boolean;
  onTutup: () => void;
  onMasuk?: () => void;
  onKeluar?: () => void;
};

function formatJumlah(n: number) {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

type ArahFilter = "semua" | "masuk" | "keluar";

export default function KartuStok({ barang, bolehCatat = false, onTutup, onMasuk, onKeluar }: Props) {
  const [baris, setBaris] = useState<BarisKartuStok[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [arah, setArah] = useState<ArahFilter>("semua");

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    muatKartuStok(barang.id, Number(barang.stok))
      .then((data) => {
        if (!batal) setBaris(data);
      })
      .catch((err: unknown) => {
        if (!batal) setError(err instanceof Error ? pesanError(err.message) : "Gagal memuat kartu stok");
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => { batal = true; };
  }, [barang.id, barang.stok]);

  const mutasiSemua = useMemo(() => baris.filter((row) => row.jenis !== "awal"), [baris]);

  const ringkas = useMemo(() => {
    const hitung = { jual: 0, beli: 0, retur: 0, penyesuaian: 0 };
    for (const row of mutasiSemua) {
      if (row.jenis === "jual") hitung.jual += 1;
      else if (row.jenis === "beli") hitung.beli += 1;
      else if (row.jenis === "retur_jual" || row.jenis === "retur_beli") hitung.retur += 1;
      else if (row.jenis === "masuk" || row.jenis === "keluar") hitung.penyesuaian += 1;
    }
    return hitung;
  }, [mutasiSemua]);

  const { tampil, sisaAkhir } = useMemo(() => {
    const cocokArah = (row: BarisKartuStok) => {
      if (arah === "masuk") return row.masuk > 0;
      if (arah === "keluar") return row.keluar > 0;
      return true;
    };
    if (!dari && !sampai && arah === "semua") {
      return {
        tampil: baris,
        sisaAkhir: baris.length > 0 ? baris[baris.length - 1].sisa : Number(barang.stok),
      };
    }

    const sebelum = mutasiSemua.filter((row) => dari && row.tanggal < dari);
    let sisa = baris[0]?.sisa ?? 0;
    for (const row of sebelum) sisa = Math.round((sisa + row.masuk - row.keluar) * 1e6) / 1e6;

    const dalamPeriode = mutasiSemua.filter((row) => {
      if (dari && row.tanggal < dari) return false;
      if (sampai && row.tanggal > sampai) return false;
      return true;
    });
    const awalTanggal = dalamPeriode.find(cocokArah)?.tanggal ?? dalamPeriode[0]?.tanggal ?? dari ?? baris[0]?.tanggal ?? "";
    const hasil: BarisKartuStok[] = [{
      kunci: "awal-saring",
      tanggal: awalTanggal,
      urut: "",
      jenis: "awal",
      nomor: "",
      keterangan: dari || sampai
        ? "Saldo awal periode"
        : sisa < 0
          ? "Rekonsiliasi (mutasi tercatat lebih besar dari stok sekarang)"
          : "Saldo awal (stok sebelum / di luar mutasi tercatat)",
      masuk: sisa > 0 ? sisa : 0,
      keluar: sisa < 0 ? Math.round((-sisa) * 1e6) / 1e6 : 0,
      sisa,
    }];
    for (const row of dalamPeriode) {
      sisa = Math.round((sisa + row.masuk - row.keluar) * 1e6) / 1e6;
      if (cocokArah(row)) hasil.push({ ...row, sisa });
    }
    // Filter Masuk/Keluar: tampilkan juga baris saldo awal bila qty-nya cocok arah.
    const tampilAwal = cocokArah(hasil[0]) || arah === "semua" ? hasil : hasil.slice(1);
    return { tampil: tampilAwal, sisaAkhir: sisa };
  }, [baris, mutasiSemua, dari, sampai, arah, barang.stok]);

  const totalMasuk = tampil.reduce((s, row) => s + row.masuk, 0);
  const totalKeluar = tampil.reduce((s, row) => s + row.keluar, 0);
  const kartuKosong = tampil.length === 0 || tampil.every((row) => row.masuk === 0 && row.keluar === 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div>
            <h2 className="font-semibold text-gray-900">Kartu stok</h2>
            <p className="mt-1 text-sm text-gray-800">{barang.nama}</p>
            <p className="text-xs text-gray-500">
              {barang.kode_sku ?? "Tanpa SKU"}
              {barang.satuan ? ` · ${barang.satuan}` : ""}
              {" · "}stok sekarang {formatJumlah(Number(barang.stok))}
            </p>
          </div>
          <button type="button" onClick={onTutup} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">×</button>
        </div>

        <div className="space-y-3 border-b border-gray-100 px-5 py-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-gray-600">
              Dari
              <input type="date" value={dari} onChange={(e) => setDari(e.target.value)} className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            </label>
            <label className="text-sm text-gray-600">
              Sampai
              <input type="date" value={sampai} onChange={(e) => setSampai(e.target.value)} className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            </label>
            {(dari || sampai) && (
              <button type="button" onClick={() => { setDari(""); setSampai(""); }} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700">
                Semua tanggal
              </button>
            )}
            {bolehCatat && (
              <div className="ml-auto flex gap-2">
                {onMasuk && (
                  <button type="button" onClick={onMasuk} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white">
                    Item masuk
                  </button>
                )}
                {onKeluar && (
                  <button type="button" onClick={onKeluar} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900">
                    Item keluar
                  </button>
                )}
              </div>
            )}
          </div>
          {!memuat && !error && mutasiSemua.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
              <span className="rounded-md bg-gray-100 px-2 py-1">Penjualan {ringkas.jual.toLocaleString("id-ID")}</span>
              <span className="rounded-md bg-green-50 px-2 py-1 text-green-800">Pembelian {ringkas.beli.toLocaleString("id-ID")}</span>
              <span className="rounded-md bg-gray-100 px-2 py-1">Retur {ringkas.retur.toLocaleString("id-ID")}</span>
              <span className="rounded-md bg-gray-100 px-2 py-1">Penyesuaian {ringkas.penyesuaian.toLocaleString("id-ID")}</span>
              <div className="ml-auto flex gap-1">
                {([
                  ["semua", "Semua"],
                  ["masuk", "Masuk saja"],
                  ["keluar", "Keluar saja"],
                ] as const).map(([nilai, label]) => (
                  <button
                    key={nilai}
                    type="button"
                    onClick={() => setArah(nilai)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      arah === nilai ? "bg-merek-biru-tua text-white" : "border border-gray-300 bg-white text-gray-700"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs text-gray-500">
            Mutasi dari penjualan, pembelian, retur, dan penyesuaian yang sudah ada di Toko Bekon.
            Berlaku untuk semua bahan. Nota beli iPOS sudah diimpor (tanpa mengubah stok). Chip Pembelian = jumlah baris beli. Saldo awal/rekonsiliasi menutup selisih ke stok sekarang. Pakai filter <span className="font-medium text-gray-700">Masuk saja</span> untuk pembelian dan penyesuaian masuk.
          </p>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {memuat ? (
            <p className="text-sm text-gray-500">Memuat kartu stok...</p>
          ) : kartuKosong ? (
            <p className="text-sm text-gray-500">
              {mutasiSemua.length === 0
                ? "Belum ada mutasi untuk barang ini."
                : arah === "masuk"
                  ? "Tidak ada mutasi masuk pada filter ini."
                  : arah === "keluar"
                    ? "Tidak ada mutasi keluar pada filter ini."
                    : "Tidak ada mutasi pada rentang tanggal ini."}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full min-w-[40rem] text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Tanggal</th>
                    <th className="px-3 py-2">Keterangan</th>
                    <th className="px-3 py-2 text-right">Masuk</th>
                    <th className="px-3 py-2 text-right">Keluar</th>
                    <th className="px-3 py-2 text-right">Sisa</th>
                  </tr>
                </thead>
                <tbody>
                  {tampil.map((row) => (
                    <tr key={row.kunci} className={`border-t border-gray-100 ${row.jenis === "awal" ? "bg-amber-50/60" : ""}`}>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-700">{row.tanggal}</td>
                      <td className="px-3 py-2 text-gray-900">
                        <span className="font-medium">{row.keterangan}</span>
                        {row.nomor && <span className="mt-0.5 block text-xs text-gray-500">{row.nomor}</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-green-700">{row.masuk ? formatJumlah(row.masuk) : ""}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-red-700">{row.keluar ? formatJumlah(row.keluar) : ""}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium text-gray-900">{formatJumlah(row.sisa)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-gray-200 bg-gray-50 font-medium text-gray-900">
                    <td className="px-3 py-2" colSpan={2}>Total (termasuk saldo awal)</td>
                    <td className="px-3 py-2 text-right tabular-nums text-green-700">{formatJumlah(totalMasuk)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-red-700">{formatJumlah(totalKeluar)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatJumlah(sisaAkhir)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
