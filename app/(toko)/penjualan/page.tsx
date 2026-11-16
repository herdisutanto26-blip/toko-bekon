"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import BarangForm from "@/components/BarangForm";
import { db } from "@/lib/api";
import { formatRp, pesanError, sisaTagihan } from "@/lib/format";

type Buku = "umum" | "bekon";

type Row = {
  id: string;
  nomor_nota: string;
  tanggal: string;
  grand_total: number;
  dibayar: number;
  status_bayar: string;
  kode_proyek: string | null;
  nama_pemilik: string | null;
  pelanggan: { nama: string } | null;
  retur_penjualan: { total: number }[];
};

const KOLOM = "id,nomor_nota,tanggal,grand_total,dibayar,status_bayar,kode_proyek,nama_pemilik,pelanggan(nama),retur_penjualan(total)";

function teksAman(kata: string) {
  return kata.trim().toLowerCase().replace(/[%_,().*\\"]/g, " ").replace(/\s+/g, " ").trim();
}

function sisa(row: Row) {
  return sisaTagihan(row.grand_total, row.dibayar, (row.retur_penjualan ?? []).reduce((s, x) => s + Number(x.total), 0));
}

function labelProyek(kode: string, pemilik?: string | null) {
  const proyek = kode.trim();
  const nama = (pemilik ?? "").trim();
  if (proyek && nama) return `${proyek} · ${nama}`;
  return proyek || nama || "Tanpa proyek";
}

async function ambilPenjualan(buku: Buku, kata: string) {
  const cari = teksAman(kata);
  const batas = cari ? 200 : buku === "bekon" ? 200 : 40;
  let syarat = "";
  if (cari) {
    const pola = `"%${cari}%"`;
    const { data: pihak, error: errPihak } = await db().from("pelanggan").select("id").ilike("nama", `%${cari}%`).limit(80);
    if (errPihak) throw new Error(pesanError(errPihak.message));
    const ids = ((pihak ?? []) as { id: string }[]).map((p) => p.id);
    const bagian = ["nomor_nota", "kode_proyek", "nama_proyek", "nama_pemilik"].map((kolom) => `${kolom}.ilike.${pola}`);
    if (ids.length) bagian.push(`pelanggan_id.in.(${ids.join(",")})`);
    if ("umum".includes(cari)) bagian.push("pelanggan_id.is.null");
    syarat = bagian.join(",");
  }

  let q = db()
    .from("penjualan")
    .select(KOLOM, cari ? { count: "exact" } : undefined)
    .order("tanggal", { ascending: false })
    .order("id");
  q = buku === "bekon" ? q.not("bekon_po_id", "is", null) : q.is("bekon_po_id", null);
  if (syarat) q = q.or(syarat);
  const { data, error, count } = await q.limit(batas);
  if (error) throw new Error(pesanError(error.message));
  const rows = (data ?? []) as unknown as Row[];
  return { rows, jumlah: cari ? count ?? rows.length : rows.length };
}

export default function PenjualanPage() {
  const [buku, setBuku] = useState<Buku>("umum");
  const [rows, setRows] = useState<Row[]>([]);
  const [jumlah, setJumlah] = useState(0);
  const [cari, setCari] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("buku") === "bekon") setBuku("bekon");
  }, []);

  useEffect(() => {
    let batal = false;
    const timer = setTimeout(() => {
      setMemuat(true);
      ambilPenjualan(buku, cari)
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
  }, [buku, cari]);

  const kata = cari.trim().toLowerCase();
  const daftar = rows.map((r) => ({
    id: r.id,
    href: `/penjualan/${r.id}`,
    nomor: r.nomor_nota,
    tanggal: r.tanggal,
    pihak: r.pelanggan?.nama ?? "Umum",
    total: r.grand_total,
    sisa: sisa(r),
    status: r.status_bayar,
  }));

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-800 mb-4">Penjualan</h1>
      <PilihBuku
        nilai={buku}
        onPilih={(nilai) => {
          setCari("");
          setBuku(nilai);
        }}
      />
      {buku === "umum" ? <BarangForm mode="jual" /> : (
        <p className="mb-4 text-sm text-gray-500">
          Nota Bekon dibuat dari pesanan yang ditarik di menu Dari Bekon, lalu dikelompokkan per proyek.
        </p>
      )}
      <input
        type="text"
        placeholder={buku === "bekon" ? "Cari nota atau proyek..." : "Cari pelanggan..."}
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
          {buku === "bekon" ? (
            <DaftarBekon rows={rows} />
          ) : (
            <Daftar kosong={kata ? "Tidak ada pelanggan yang cocok" : "Belum ada nota penjualan umum"} rows={daftar} />
          )}
        </>
      )}
    </div>
  );
}

function PilihBuku({ nilai, onPilih }: { nilai: Buku; onPilih: (nilai: Buku) => void }) {
  const opsi: { id: Buku; label: string }[] = [
    { id: "umum", label: "Pelanggan umum" },
    { id: "bekon", label: "Bekon" },
  ];
  return (
    <div className="mb-4 flex gap-2">
      {opsi.map((opsiBuku) => {
        const aktif = nilai === opsiBuku.id;
        const warna = opsiBuku.id === "bekon"
          ? aktif ? "bg-sky-900 text-white" : "border border-gray-200 bg-white text-gray-700"
          : aktif ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-700";
        return (
          <button
            key={opsiBuku.id}
            type="button"
            onClick={() => onPilih(opsiBuku.id)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${warna}`}
          >
            {opsiBuku.label}
          </button>
        );
      })}
    </div>
  );
}

function DaftarBekon({ rows }: { rows: Row[] }) {
  if (rows.length === 0) {
    return <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">Belum ada nota penjualan Bekon</div>;
  }
  const urutan: string[] = [];
  const grup = new Map<string, Row[]>();
  for (const row of rows) {
    const kode = row.kode_proyek?.trim() || "Tanpa proyek";
    const ada = grup.get(kode);
    if (ada) ada.push(row);
    else {
      urutan.push(kode);
      grup.set(kode, [row]);
    }
  }
  return (
    <div className="space-y-6">
      {urutan.map((kode) => {
        const daftar = grup.get(kode) ?? [];
        const pemilik = daftar.find((row) => row.nama_pemilik)?.nama_pemilik;
        const total = daftar.reduce((s, row) => s + Number(row.grand_total), 0);
        const sisaGrup = daftar.reduce((s, row) => s + sisa(row), 0);
        return (
          <section key={kode}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 className="font-semibold text-gray-900">{labelProyek(kode === "Tanpa proyek" ? "" : kode, pemilik)}</h2>
              <p className="text-sm text-gray-500">{daftar.length} nota · {formatRp(total)} · sisa {formatRp(sisaGrup)}</p>
            </div>
            <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              {daftar.map((row) => (
                <Link key={row.id} href={`/penjualan/${row.id}`} className="flex items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 text-sm first:border-t-0 hover:bg-gray-50">
                  <span>
                    <span className="font-medium text-sky-900">{row.nomor_nota}</span>
                    <span className="ml-2 text-gray-500">{row.tanggal}</span>
                  </span>
                  <span className="text-gray-800">{formatRp(row.grand_total)} · sisa {formatRp(sisa(row))}</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function Daftar({
  rows,
  kosong,
}: {
  kosong: string;
  rows: { id: string; href: string; nomor: string; tanggal: string; pihak: string; total: number; sisa: number; status: string }[];
}) {
  if (rows.length === 0) {
    return <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">{kosong}</div>;
  }
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b border-gray-200">
          <tr>
            {["Nomor", "Tanggal", "Pihak", "Total", "Sisa", "Status"].map((h) => (
              <th key={h} className="text-left px-4 py-3 font-medium text-gray-600">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3"><Link href={r.href} className="text-orange-700 font-medium">{r.nomor}</Link></td>
              <td className="px-4 py-3">{r.tanggal}</td>
              <td className="px-4 py-3">{r.pihak}</td>
              <td className="px-4 py-3">{formatRp(r.total)}</td>
              <td className="px-4 py-3">{formatRp(r.sisa)}</td>
              <td className="px-4 py-3 capitalize">{r.status.replace("_", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
