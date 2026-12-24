"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import PesananForm from "@/components/PesananForm";
import SaringTanggal from "@/components/SaringTanggal";
import { db } from "@/lib/api";
import { formatRp, pesanError, todayIso } from "@/lib/format";

type Pb = {
  id: string;
  nomor_pb: string;
  tanggal: string;
  total: number;
  persetujuan: "belum" | "diajukan" | "disetujui";
  cara_bayar?: "tunai" | "transfer" | "tempo" | null;
  bayar_status?: "belum" | "diajukan" | "lunas" | null;
  masuk_status?: "belum" | "diajukan" | null;
  alasan_kembali?: string | null;
  kembali_status?: "belum" | "diajukan" | null;
  alasan_minta_kembali?: string | null;
  supplier: { nama: string } | null;
};

type CatatanPb = {
  proses: boolean;
  tolak: boolean;
  alasan: string;
  perluUbah: boolean;
  siapAjukan: boolean;
};

function labelPersetujuan(nilai: Pb["persetujuan"]) {
  if (nilai === "diajukan") return "Menunggu acc";
  if (nilai === "disetujui") return "Disetujui";
  return "Belum diajukan";
}

function bedaStok(program: number | null, fisik: number | null) {
  if (program == null || fisik == null) return false;
  return Math.round(Number(program) * 100) !== Math.round(Number(fisik) * 100);
}

function statusBaris(row: Pb, catatan: Record<string, CatatanPb>) {
  const c = catatan[row.id];
  if (c?.proses) return { judul: labelPersetujuan(row.persetujuan), detail: "Perubahan stok masih diproses", kelas: "text-amber-800" };
  if (c?.tolak && row.persetujuan === "belum") return { judul: "Stok ditolak", detail: c.alasan, kelas: "text-red-700" };
  if (row.persetujuan === "belum" && (row.alasan_kembali ?? "").trim()) {
    return { judul: "Dikembalikan", detail: (row.alasan_kembali ?? "").trim(), kelas: "text-red-700" };
  }
  if (c?.perluUbah && row.persetujuan === "belum") return { judul: "Belum diajukan", detail: "Masih ada stok yang perlu diubah", kelas: "text-amber-800" };
  if (c?.siapAjukan) return { judul: "Belum diajukan", detail: "Stok sudah disetujui. Segera ajukan.", kelas: "text-amber-800" };
  if ((row.persetujuan === "diajukan" || row.persetujuan === "disetujui") && row.kembali_status === "diajukan") {
    return { judul: "Menunggu acc kembali", detail: (row.alasan_minta_kembali ?? "").trim() || "Kepala toko ACC supaya pesanan kembali ke pengisian", kelas: "text-amber-800" };
  }
  if (row.persetujuan === "disetujui" && row.masuk_status === "diajukan") {
    return { judul: "Menunggu acc masuk", detail: "Kepala toko menyetujui dari menu keputusan", kelas: "text-amber-800" };
  }
  if (row.persetujuan === "disetujui" && (row.cara_bayar === "tunai" || row.cara_bayar === "transfer")) {
    return { judul: "Disetujui", detail: "Lampirkan nota, bukti bayar, dan foto penerimaan", kelas: "text-green-700" };
  }
  if (row.persetujuan === "disetujui" && row.cara_bayar === "tempo") return { judul: "Disetujui · hutang", detail: "Lampirkan nota dan foto penerimaan, lalu masuk pembelian", kelas: "text-green-700" };
  if (row.persetujuan === "disetujui") return { judul: "Disetujui", detail: "Cetak tanpa harga untuk supplier", kelas: "text-green-700" };
  if (row.persetujuan === "diajukan") return { judul: "Menunggu acc", detail: "", kelas: "font-medium text-amber-800" };
  return { judul: "Belum diajukan", detail: "", kelas: "text-gray-500" };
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
  const router = useRouter();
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
  const [catatan, setCatatan] = useState<Record<string, CatatanPb>>({});
  const [pengingat, setPengingat] = useState(false);
  const pengingatAwal = useRef(false);

  useEffect(() => {
    const dariUrl = new URLSearchParams(window.location.search).get("buka");
    if (dariUrl) setUbahId(dariUrl);
    function bukaDariPengingat(event: Event) {
      const id = (event as CustomEvent<string>).detail;
      if (id) setUbahId(id);
    }
    function segarkan() { setSegar((n) => n + 1); }
    window.addEventListener("toko-buka-pesanan", bukaDariPengingat);
    window.addEventListener("toko-segarkan-pesanan", segarkan);
    return () => {
      window.removeEventListener("toko-buka-pesanan", bukaDariPengingat);
      window.removeEventListener("toko-segarkan-pesanan", segarkan);
    };
  }, []);

  function tutupPesanan() {
    setUbahId(null);
    if (new URLSearchParams(window.location.search).has("buka")) {
      router.replace("/pesanan-pembelian", { scroll: false });
    }
  }

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    let q = db()
      .from("pesanan_pembelian")
      .select("id,nomor_pb,tanggal,total,persetujuan,cara_bayar,bayar_status,masuk_status,alasan_kembali,kembali_status,alasan_minta_kembali,supplier(nama)")
      .eq("status", "menunggu");
    if (dari) q = q.gte("tanggal", dari);
    if (sampai) q = q.lte("tanggal", sampai);
    q.order("tanggal", { ascending: false })
      .order("id")
      .limit(dari || sampai ? 500 : 200)
      .then(async ({ data, error: err }) => {
        if (batal) return;
        let dataAkhir = data;
        let gagal = err;
        if (gagal && /kembali_status|alasan_minta_kembali/i.test(gagal.message)) {
          let ulang = db()
            .from("pesanan_pembelian")
            .select("id,nomor_pb,tanggal,total,persetujuan,cara_bayar,bayar_status,masuk_status,alasan_kembali,supplier(nama)")
            .eq("status", "menunggu");
          if (dari) ulang = ulang.gte("tanggal", dari);
          if (sampai) ulang = ulang.lte("tanggal", sampai);
          const hasil = await ulang.order("tanggal", { ascending: false }).order("id").limit(dari || sampai ? 500 : 200);
          dataAkhir = hasil.data as typeof data;
          gagal = hasil.error;
        }
        if (gagal && /masuk_status/i.test(gagal.message)) {
          let ulang = db()
            .from("pesanan_pembelian")
            .select("id,nomor_pb,tanggal,total,persetujuan,cara_bayar,bayar_status,alasan_kembali,supplier(nama)")
            .eq("status", "menunggu");
          if (dari) ulang = ulang.gte("tanggal", dari);
          if (sampai) ulang = ulang.lte("tanggal", sampai);
          const hasil = await ulang.order("tanggal", { ascending: false }).order("id").limit(dari || sampai ? 500 : 200);
          dataAkhir = hasil.data as typeof data;
          gagal = hasil.error;
        }
        if (gagal && /alasan_kembali/i.test(gagal.message)) {
          let ulang = db()
            .from("pesanan_pembelian")
            .select("id,nomor_pb,tanggal,total,persetujuan,cara_bayar,bayar_status,supplier(nama)")
            .eq("status", "menunggu");
          if (dari) ulang = ulang.gte("tanggal", dari);
          if (sampai) ulang = ulang.lte("tanggal", sampai);
          const hasil = await ulang.order("tanggal", { ascending: false }).order("id").limit(dari || sampai ? 500 : 200);
          dataAkhir = hasil.data as typeof data;
          gagal = hasil.error;
        }
        if (gagal && /cara_bayar|bayar_status/i.test(gagal.message)) {
          let ulang = db()
            .from("pesanan_pembelian")
            .select("id,nomor_pb,tanggal,total,persetujuan,supplier(nama)")
            .eq("status", "menunggu");
          if (dari) ulang = ulang.gte("tanggal", dari);
          if (sampai) ulang = ulang.lte("tanggal", sampai);
          const hasil = await ulang.order("tanggal", { ascending: false }).order("id").limit(dari || sampai ? 500 : 200);
          dataAkhir = hasil.data as typeof data;
          gagal = hasil.error;
        }
        if (gagal) {
          setError(pesanError(gagal.message));
          setMemuat(false);
          return;
        }
        const daftar = (dataAkhir ?? []) as unknown as Pb[];
        setRows(daftar);
        setError("");
        const ids = daftar.map((row) => row.id);
        const peta: Record<string, CatatanPb> = {};
        const pastikan = (id: string) => {
          if (!peta[id]) peta[id] = { proses: false, tolak: false, alasan: "", perluUbah: false, siapAjukan: false };
          return peta[id];
        };
        if (ids.length > 0) {
          const item = await db()
            .from("pesanan_pembelian_item")
            .select("pesanan_id,stok_program,stok_fisik")
            .in("pesanan_id", ids);
          if (!item.error) {
            for (const baris of (item.data ?? []) as { pesanan_id: string; stok_program: number | null; stok_fisik: number | null }[]) {
              if (bedaStok(baris.stok_program, baris.stok_fisik)) pastikan(baris.pesanan_id).perluUbah = true;
            }
          }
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
          if (!minta.error) {
            const dilihat = new Set<string>();
            for (const permintaan of (minta.data ?? []) as { pesanan_id: string; status: string; alasan_tolak?: string | null }[]) {
              const c = pastikan(permintaan.pesanan_id);
              if (permintaan.status === "menunggu") c.proses = true;
              if (permintaan.status === "disetujui") c.siapAjukan = true;
              if (!dilihat.has(permintaan.pesanan_id)) {
                dilihat.add(permintaan.pesanan_id);
                if (permintaan.status === "ditolak") {
                  c.tolak = true;
                  c.alasan = (permintaan.alasan_tolak ?? "").trim();
                }
              }
            }
          }
          for (const row of daftar) {
            const c = peta[row.id];
            if (!c) continue;
            if (c.proses) c.tolak = false;
            c.siapAjukan = row.persetujuan === "belum" && c.siapAjukan && !c.proses && !c.tolak && !c.perluUbah;
          }
        }
        if (!batal) {
          setCatatan(peta);
          setMemuat(false);
        }
      });
    return () => { batal = true; };
  }, [dari, sampai, segar]);

  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? rows.filter((row) => row.nomor_pb.toLowerCase().includes(kata) || (row.supplier?.nama ?? "").toLowerCase().includes(kata))
    : rows;
  const hariIni = todayIso();
  const siapAjukan = rows.filter((row) => catatan[row.id]?.siapAjukan && row.tanggal <= hariIni);
  const siapCetak = rows.filter((row) => row.persetujuan === "disetujui" && row.kembali_status !== "diajukan" && row.tanggal <= hariIni);
  const mintaKembali = rows.filter((row) => row.kembali_status === "diajukan" && row.tanggal <= hariIni);

  useEffect(() => {
    if (memuat || pengingatAwal.current || tambah || ubahId) return;
    if (siapAjukan.length === 0 && siapCetak.length === 0 && mintaKembali.length === 0) return;
    pengingatAwal.current = true;
    setPengingat(true);
  }, [memuat, tambah, ubahId, siapAjukan.length, siapCetak.length, mintaKembali.length]);

  function selesai(hasil: { nomor: string; pembelianId?: string; persetujuan?: "belum" | "diajukan" | "disetujui"; dihapus?: boolean; mintaStok?: boolean; tetapBuka?: boolean; masukDiajukan?: boolean; mintaKembali?: boolean; batalMintaKembali?: boolean; tolakMintaKembali?: boolean }) {
    if (hasil.tetapBuka) {
      setSegar((n) => n + 1);
      return;
    }
    setTambah(false);
    tutupPesanan();
    const pesan = hasil.dihapus
      ? `${hasil.nomor} dihapus.`
      : hasil.mintaStok
      ? `${hasil.nomor} menunggu persetujuan perubahan stok di menu Persediaan.`
      : hasil.mintaKembali
      ? `${hasil.nomor} menunggu ACC kepala toko. Setelah di-ACC, pesanan kembali ke pengisian.`
      : hasil.masukDiajukan
      ? `${hasil.nomor} menunggu persetujuan kepala toko. Setelah disetujui, pesanan langsung masuk pembelian.`
      : hasil.pembelianId
      ? `${hasil.nomor} masuk ke pembelian.`
      : hasil.persetujuan === "diajukan"
        ? `${hasil.nomor} diajukan ke kepala toko.`
        : hasil.persetujuan === "disetujui"
          ? `${hasil.nomor} disetujui. Cetak sudah bisa dipakai.`
          : hasil.persetujuan === "belum"
            ? `${hasil.nomor} dikembalikan ke pengisian. Ajukan lagi setelah revisi.`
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
        Pesanan ke supplier. Tunai atau transfer masuk pembelian setelah nota, bukti bayar, dan foto penerimaan lengkap. Hutang cukup nota dan foto penerimaan.
      </p>
      {(siapAjukan.length > 0 || siapCetak.length > 0 || mintaKembali.length > 0) && (
        <button type="button" onClick={() => setPengingat(true)} className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
          Pengingat ({siapAjukan.length + siapCetak.length + mintaKembali.length})
        </button>
      )}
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
              {tampil.map((row) => {
                const status = statusBaris(row, catatan);
                return (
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
                  <td className={`px-4 py-3 ${status.kelas}`}>
                    <p className="font-medium">{status.judul}</p>
                    {status.detail && <p className="mt-0.5 text-xs font-normal">{status.detail}</p>}
                  </td>
                  <td className="px-4 py-3">{formatRp(Number(row.total))}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pengingat && !tambah && !ubahId && (siapAjukan.length > 0 || siapCetak.length > 0 || mintaKembali.length > 0) && (
        <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="mt-16 w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Pengingat pesanan</h2>
                <p className="mt-1 text-sm text-gray-500">Pesanan yang tanggalnya belum tiba tidak ditampilkan.</p>
              </div>
              <button type="button" onClick={() => setPengingat(false)} className="text-sm text-gray-500">Tutup</button>
            </div>
            {siapAjukan.length > 0 && (
              <div className="mb-4">
                <p className="text-sm text-gray-700">Perubahan stok sudah disetujui. Cek pesanan ini, lalu segera ajukan ke kepala toko.</p>
                <div className="mt-2 space-y-2">
                  {siapAjukan.map((row) => (
                    <button key={row.id} type="button" onClick={() => { setPengingat(false); setUbahId(row.id); }} className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-sm">
                      <span className="font-medium text-gray-900">{row.nomor_pb} · {row.supplier?.nama ?? "Supplier"}</span>
                      <span className="text-orange-700">Buka</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {mintaKembali.length > 0 && (
              <div className="mb-4">
                <p className="text-sm text-gray-700">Ada permintaan dikembalikan. Kepala toko ACC dari pesanan ini, lalu pesanan kembali ke pengisian.</p>
                <div className="mt-2 space-y-2">
                  {mintaKembali.map((row) => (
                    <button key={row.id} type="button" onClick={() => { setPengingat(false); setUbahId(row.id); }} className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-sm">
                      <span className="font-medium text-gray-900">{row.nomor_pb} · {row.supplier?.nama ?? "Supplier"}</span>
                      <span className="text-orange-700">Buka</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {siapCetak.length > 0 && (
              <div>
                <p className="text-sm text-gray-700">Pengajuan sudah disetujui. Cetak tanpa harga untuk supplier. Setelah nota dan foto lengkap, klik Masuk pembelian. Kepala toko menyetujui dari menu keputusan, lalu nota tercatat otomatis.</p>
                <div className="mt-2 space-y-2">
                  {siapCetak.map((row) => (
                    <button key={row.id} type="button" onClick={() => { setPengingat(false); setUbahId(row.id); }} className="flex w-full items-center justify-between rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-left text-sm">
                      <span className="font-medium text-gray-900">{row.nomor_pb} · {row.supplier?.nama ?? "Supplier"}</span>
                      <span className="text-green-700">Cetak</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {tambah && (
        <Dialog judul="Pesanan pembelian baru" onTutup={() => setTambah(false)}>
          <PesananForm beli onBatal={() => setTambah(false)} onTersimpan={selesai} />
        </Dialog>
      )}
      {ubahId && (
        <Dialog judul="Ubah pesanan pembelian" onTutup={tutupPesanan}>
          <PesananForm key={ubahId} beli pesananId={ubahId} onBatal={tutupPesanan} onTersimpan={selesai} />
        </Dialog>
      )}
      </div>
      {!memuat && !tambah && !ubahId && tampil.length > 0 && (
        <RekapDaftar rows={tampil} dari={dari} sampai={sampai} cari={kata} catatan={catatan} />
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
  catatan,
}: {
  rows: Pb[];
  dari: string;
  sampai: string;
  cari: string;
  catatan: Record<string, CatatanPb>;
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
                {statusBaris(row, catatan).judul}{statusBaris(row, catatan).detail ? ` — ${statusBaris(row, catatan).detail}` : ""}
              </td>
              <td className="py-1 text-right">{formatRp(Number(row.total))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}
