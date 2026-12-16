"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { db, semua } from "@/lib/api";
import { hutangRinci, muatSusulanBuku, piutangBuku, sisaPiutangAwal } from "@/lib/akuntansi";
import { formatRp, sisaTagihan, todayIso } from "@/lib/format";
import { supabase } from "@/lib/supabase";

export default function DashboardPage() {
  const [jualHari, setJualHari] = useState(0);
  const [menipis, setMenipis] = useState<{ nama: string; stok: number }[]>([]);
  const [jumlahMenipis, setJumlahMenipis] = useState(0);
  const [piutangUmum, setPiutangUmum] = useState(0);
  const [piutangBekon, setPiutangBekon] = useState(0);
  const [hutang, setHutang] = useState(0);
  const [terakhir, setTerakhir] = useState<{ nomor_nota: string; grand_total: number }[]>([]);
  const [belumSerah, setBelumSerah] = useState<number | null>(null);

  useEffect(() => {
    const hari = todayIso();
    db().from("penjualan").select("grand_total").eq("tanggal", hari).then(({ data }) => {
      setJualHari((data ?? []).reduce((s, r) => s + Number(r.grand_total), 0));
    });
    db().from("penjualan").select("nomor_nota,grand_total").order("tanggal", { ascending: false }).order("nomor_nota", { ascending: false }).limit(5).then(({ data }) => {
      setTerakhir((data ?? []) as { nomor_nota: string; grand_total: number }[]);
    });
    void supabase.rpc("sinkron_serah_toko_bekon").then(() => {
      db()
        .from("penjualan")
        .select("id", { count: "exact", head: true })
        .not("bekon_po_id", "is", null)
        .eq("status_serah", "belum")
        .then(({ count, error }) => {
          if (!error) setBelumSerah(count ?? 0);
        });
    });
    semua<{ nama: string; stok: number; stok_minimum: number }>((dari, sampai) =>
      db().from("produk").select("nama,stok,stok_minimum").eq("aktif", true).order("nama").range(dari, sampai)
    ).then((data) => {
      const kurang = data.filter((p) => Number(p.stok) <= Number(p.stok_minimum));
      setJumlahMenipis(kurang.length);
      setMenipis(kurang.slice(0, 8).map((p) => ({ nama: p.nama, stok: Number(p.stok) })));
    });
    semua<{ grand_total: number; dibayar: number; bekon_po_id: string | null; retur_penjualan: { total: number }[] | null }>((dari, sampai) =>
      db().from("penjualan").select("grand_total,dibayar,bekon_po_id,retur_penjualan(total)").neq("status_bayar", "lunas").order("id").range(dari, sampai)
    ).then((baris) => {
      const sisa = (r: (typeof baris)[number]) => sisaTagihan(r.grand_total, r.dibayar, (r.retur_penjualan ?? []).reduce((a, x) => a + Number(x.total), 0));
      const umum = baris.filter((r) => !r.bekon_po_id && sisa(r) > 0).reduce((s, r) => s + sisa(r), 0);
      const bekon = baris.filter((r) => r.bekon_po_id && sisa(r) > 0).reduce((s, r) => s + sisa(r), 0);
      setPiutangUmum(piutangBuku + (umum - sisaPiutangAwal));
      setPiutangBekon(bekon);
    });
    semua<{ total: number; dibayar: number; retur_pembelian: { total: number }[] | null }>((dari, sampai) =>
      db().from("pembelian").select("total,dibayar,retur_pembelian(total)").neq("status_bayar", "lunas").order("id").range(dari, sampai)
    ).then(async (data) => {
      const sisa = data.reduce((s, r) => {
        const nilai = sisaTagihan(r.total, r.dibayar, (r.retur_pembelian ?? []).reduce((a, x) => a + Number(x.total), 0));
        return nilai > 0 ? s + nilai : s;
      }, 0);
      const susulan = await muatSusulanBuku();
      setHutang(sisa - hutangRinci.reduce((s, akun) => s + akun.saldo, 0) - susulan.hutang);
    });
  }, []);

  const kartu = [
    ["Penjualan hari ini", formatRp(jualHari), "text-green-600"],
    ["Stok menipis", `${jumlahMenipis} produk`, "text-red-600"],
    ["Piutang umum", formatRp(piutangUmum), "text-yellow-600"],
    ["Piutang Bekon", formatRp(piutangBekon), "text-merek-biru-tua"],
    ["Hutang dagang", formatRp(hutang), "text-orange-600"],
  ] as const;

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-800 mb-6">Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 mb-8">
        {kartu.map(([label, value, color]) => (
          <div key={label} className="bg-white rounded-xl border border-gray-200 p-5">
            <p className="text-sm text-gray-500 mb-1">{label}</p>
            <p className={`text-xl font-bold ${color}`}>{value}</p>
          </div>
        ))}
        {belumSerah != null && (
          <Link href="/penjualan?buku=bekon&serah=belum" className="bg-white rounded-xl border border-amber-200 p-5 hover:bg-amber-50">
            <p className="text-sm text-gray-500 mb-1">Bekon masih di toko</p>
            <p className="text-xl font-bold text-amber-800">{belumSerah} nota</p>
          </Link>
        )}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-700 mb-3">Transaksi terakhir</h2>
          {terakhir.length === 0 ? (
            <p className="text-sm text-gray-400">Belum ada data</p>
          ) : (
            <ul className="text-sm space-y-2">
              {terakhir.map((t) => (
                <li key={t.nomor_nota} className="flex justify-between">
                  <span>{t.nomor_nota}</span>
                  <span>{formatRp(t.grand_total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-700 mb-3">Produk stok menipis</h2>
          {menipis.length === 0 ? (
            <p className="text-sm text-gray-400">Belum ada data</p>
          ) : (
            <>
              <ul className="text-sm space-y-2">
                {menipis.map((p) => (
                  <li key={p.nama} className="flex justify-between">
                    <span>{p.nama}</span>
                    <span>{p.stok}</span>
                  </li>
                ))}
              </ul>
              {jumlahMenipis > menipis.length && (
                <p className="mt-3 text-xs text-gray-500">Menampilkan {menipis.length} dari {jumlahMenipis} produk.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
