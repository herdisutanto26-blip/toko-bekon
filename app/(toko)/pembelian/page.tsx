"use client";

import { useEffect, useState } from "react";
import BarangForm from "@/components/BarangForm";
import { Daftar } from "../penjualan/page";
import { db } from "@/lib/api";
import { pesanError, sisaTagihan } from "@/lib/format";

type Row = {
  id: string;
  nomor_po: string;
  tanggal: string;
  total: number;
  dibayar: number;
  status_bayar: string;
  supplier: { nama: string } | null;
  retur_pembelian: { total: number }[];
};

const KOLOM = "id,nomor_po,tanggal,total,dibayar,status_bayar,supplier(nama),retur_pembelian(total)";

function teksAman(kata: string) {
  return kata.trim().toLowerCase().replace(/[%_,().*\\"]/g, " ").replace(/\s+/g, " ").trim();
}

async function ambilPembelian(kata: string) {
  const cari = teksAman(kata);
  if (!cari) {
    const { data, error } = await db().from("pembelian").select(KOLOM).order("tanggal", { ascending: false }).order("id").limit(40);
    if (error) throw new Error(pesanError(error.message));
    const rows = (data ?? []) as unknown as Row[];
    return { rows, jumlah: rows.length };
  }
  const { data: pihak, error: errPihak } = await db().from("supplier").select("id").ilike("nama", `%${cari}%`).limit(80);
  if (errPihak) throw new Error(pesanError(errPihak.message));
  const ids = ((pihak ?? []) as { id: string }[]).map((p) => p.id);
  const bagian = [`nomor_po.ilike."%${cari}%"`];
  if (ids.length) bagian.push(`supplier_id.in.(${ids.join(",")})`);
  const { data, error, count } = await db()
    .from("pembelian")
    .select(KOLOM, { count: "exact" })
    .or(bagian.join(","))
    .order("tanggal", { ascending: false })
    .order("id")
    .limit(200);
  if (error) throw new Error(pesanError(error.message));
  const rows = (data ?? []) as unknown as Row[];
  return { rows, jumlah: count ?? rows.length };
}

export default function PembelianPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [jumlah, setJumlah] = useState(0);
  const [cari, setCari] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let batal = false;
    const timer = setTimeout(() => {
      setMemuat(true);
      ambilPembelian(cari)
        .then((hasil) => {
          if (batal) return;
          setRows(hasil.rows);
          setJumlah(hasil.jumlah);
          setError("");
        })
        .catch((err: Error) => {
          if (!batal) setError(err.message);
        })
        .finally(() => {
          if (!batal) setMemuat(false);
        });
    }, cari.trim() ? 300 : 0);
    return () => {
      batal = true;
      clearTimeout(timer);
    };
  }, [cari]);

  const kata = cari.trim().toLowerCase();
  const daftar = rows.map((r) => ({
          id: r.id,
          href: `/pembelian/${r.id}`,
          nomor: r.nomor_po,
          tanggal: r.tanggal,
          pihak: r.supplier?.nama ?? "-",
          total: r.total,
          sisa: sisaTagihan(r.total, r.dibayar, (r.retur_pembelian ?? []).reduce((s, x) => s + Number(x.total), 0)),
          status: r.status_bayar,
        }));

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-800 mb-6">Pembelian</h1>
      <BarangForm mode="beli" />
      <input
        type="text"
        placeholder="Cari supplier..."
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        className="border border-gray-300 rounded-lg px-3 py-2 text-sm w-72 mb-4 focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {memuat ? (
        <p className="text-sm text-gray-500 mb-4">Memuat data...</p>
      ) : (
        <>
          {kata && <p className="text-xs text-gray-400 mb-2">{jumlah} nota{jumlah > 200 ? ", menampilkan 200 pertama" : ""}</p>}
          <Daftar kosong={kata ? "Tidak ada supplier yang cocok" : "Belum ada pembelian"} rows={daftar} />
        </>
      )}
    </div>
  );
}
