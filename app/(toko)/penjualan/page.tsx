"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import BarangForm from "@/components/BarangForm";
import { PilihBuku, type Buku } from "@/components/PilihBuku";
import SaringTanggal from "@/components/SaringTanggal";
import { db, hashPin } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRp, labelProyek, pesanError, sisaTagihan } from "@/lib/format";
import { belumSampai, kelasSerah, labelSerah, type CaraSerah, type StatusSerah } from "@/lib/serah";
import { supabase } from "@/lib/supabase";

type Row = {
  id: string;
  nomor_nota: string;
  tanggal: string;
  grand_total: number;
  dibayar: number;
  status_bayar: string;
  bekon_po_id: string | null;
  jatuh_tempo: string | null;
  kode_proyek: string | null;
  nama_proyek: string | null;
  nama_pemilik: string | null;
  cara_serah?: CaraSerah;
  status_serah?: StatusSerah;
  pelanggan: { nama: string } | null;
  retur_penjualan: { total: number }[];
};

type SaringanSerah = "semua" | "belum" | "diterima";
type AksiSerah = "sudah" | "batal";

const KOLOM = "id,nomor_nota,tanggal,jatuh_tempo,grand_total,dibayar,status_bayar,bekon_po_id,kode_proyek,nama_proyek,nama_pemilik,pelanggan(nama),retur_penjualan(total)";
const KOLOM_SERAH = `${KOLOM},cara_serah,status_serah`;

function kolomSerahBelumAda(pesan: string) {
  return /cara_serah|status_serah|schema cache|PGRST204/i.test(pesan);
}

function teksAman(kata: string) {
  return kata.trim().toLowerCase().replace(/[%_,().*\\"]/g, " ").replace(/\s+/g, " ").trim();
}

const BUKU_JUAL: { id: Buku; label: string }[] = [
  { id: "kasir", label: "Kasir" },
  { id: "umum", label: "Back Office" },
  { id: "bekon", label: "Bekon" },
];

function dasarPenjualan(buku: Buku, dari: string, sampai: string, serah: SaringanSerah, denganSerah: boolean) {
  let q = db().from("penjualan").select(denganSerah ? KOLOM_SERAH : KOLOM);
  if (buku === "bekon") q = q.not("bekon_po_id", "is", null);
  else if (buku === "kasir") q = q.is("bekon_po_id", null).or('nomor_nota.like."%/KSR/%",nomor_nota.like.KSR-%');
  else q = q.is("bekon_po_id", null).not("nomor_nota", "like", "%/KSR/%").not("nomor_nota", "like", "KSR-%");
  if (denganSerah && serah === "belum") q = q.eq("status_serah", "belum");
  else if (denganSerah && serah === "diterima") q = q.in("status_serah", ["diterima", "dikirim"]);
  if (dari) q = q.gte("tanggal", dari);
  if (sampai) q = q.lte("tanggal", sampai);
  return q.order("tanggal", { ascending: false }).order("id");
}

async function hitungBelum(buku: Buku) {
  let q = db().from("penjualan").select("id", { count: "exact", head: true }).eq("status_serah", "belum");
  if (buku === "bekon") q = q.not("bekon_po_id", "is", null);
  else if (buku === "kasir") q = q.is("bekon_po_id", null).or('nomor_nota.like."%/KSR/%",nomor_nota.like.KSR-%');
  else q = q.is("bekon_po_id", null).not("nomor_nota", "like", "%/KSR/%").not("nomor_nota", "like", "KSR-%");
  const { count, error } = await q;
  if (error) {
    if (kolomSerahBelumAda(error.message)) return null;
    throw new Error(pesanError(error.message));
  }
  return count ?? 0;
}

function returNota(row: Row) {
  return (row.retur_penjualan ?? []).reduce((s, item) => s + Number(item.total), 0);
}

function sisaNota(row: Row) {
  return sisaTagihan(row.grand_total, row.dibayar, returNota(row));
}

function tanggalPanjang(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
}

function teksPeriode(dari: string, sampai: string) {
  if (dari && sampai && dari === sampai) return tanggalPanjang(dari);
  if (dari && sampai) return `${tanggalPanjang(dari)} – ${tanggalPanjang(sampai)}`;
  if (dari) return `Mulai ${tanggalPanjang(dari)}`;
  if (sampai) return `Sampai ${tanggalPanjang(sampai)}`;
  return "Nota terbaru yang sedang tampil";
}

function judulBerkas(buku: Buku, dari: string, sampai: string, serah: SaringanSerah) {
  const bukuLabel = buku === "bekon" ? "Bekon" : buku === "kasir" ? "Kasir" : "Back Office";
  const antrian = serah === "belum" ? " belum diambil-kirim" : serah === "diterima" ? " sudah" : "";
  const rentang = dari || sampai ? `${dari || "..."} sampai ${sampai || "..."}` : "terbaru";
  return `Rekap Penjualan ${bukuLabel}${antrian} ${rentang}`;
}

type GrupBekon = { kunci: string; judul: string; grup: Row[]; total: number; sisa: number };

function kelompokBekon(rows: Row[]): GrupBekon[] {
  const urutan: string[] = [];
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const kunci = row.kode_proyek?.trim() || "Tanpa proyek";
    const ada = map.get(kunci);
    if (ada) ada.push(row);
    else {
      urutan.push(kunci);
      map.set(kunci, [row]);
    }
  }
  return urutan.map((kunci) => {
    const grup = map.get(kunci) ?? [];
    const pemilik = grup.find((row) => row.nama_pemilik)?.nama_pemilik;
    return {
      kunci,
      judul: labelProyek(kunci === "Tanpa proyek" ? "" : kunci, pemilik) || "Tanpa proyek",
      grup,
      total: grup.reduce((s, row) => s + Number(row.grand_total), 0),
      sisa: grup.reduce((s, row) => s + sisaNota(row), 0),
    };
  });
}

function potong<T>(daftar: T[], ukuran: number) {
  const hasil: T[][] = [];
  for (let i = 0; i < daftar.length; i += ukuran) hasil.push(daftar.slice(i, i + ukuran));
  return hasil;
}

async function ambilPenjualan(buku: Buku, kata: string, dari: string, sampai: string, serah: SaringanSerah, denganSerah: boolean) {
  const cari = teksAman(kata);
  const saring = Boolean(dari || sampai || serah !== "semua");
  const batas = cari || saring ? 1200 : buku === "bekon" ? 200 : 40;
  if (!cari) {
    const { data, error } = await dasarPenjualan(buku, dari, sampai, serah, denganSerah).limit(batas);
    if (error) {
      if (kolomSerahBelumAda(error.message)) throw new Error(error.message);
      throw new Error(pesanError(error.message));
    }
    const rows = (data ?? []) as unknown as Row[];
    return { rows, jumlah: rows.length };
  }

  const { data: pihak, error: errPihak } = await db().from("pelanggan").select("id").ilike("nama", `%${cari}%`).limit(500);
  if (errPihak) throw new Error(pesanError(errPihak.message));
  const ids = ((pihak ?? []) as { id: string }[]).map((p) => p.id);
  const pola = `"%${cari}%"`;
  const teks = ["nomor_nota", "kode_proyek", "nama_pemilik"].map((kolom) => `${kolom}.ilike.${pola}`);
  if ("umum".includes(cari)) teks.push("pelanggan_id.is.null");
  const permintaan = [
    dasarPenjualan(buku, dari, sampai, serah, denganSerah).or(teks.join(",")).limit(batas),
    ...potong(ids, 80).map((bagian) => dasarPenjualan(buku, dari, sampai, serah, denganSerah).in("pelanggan_id", bagian).limit(batas)),
  ];
  const hasil = await Promise.all(permintaan);
  const gabung = new Map<string, Row>();
  let penuh = false;
  for (const bagian of hasil) {
    if (bagian.error) {
      if (kolomSerahBelumAda(bagian.error.message)) throw new Error(bagian.error.message);
      throw new Error(pesanError(bagian.error.message));
    }
    const daftar = (bagian.data ?? []) as unknown as Row[];
    if (daftar.length >= batas) penuh = true;
    for (const row of daftar) gabung.set(row.id, row);
  }
  const rows = [...gabung.values()]
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || a.id.localeCompare(b.id))
    .slice(0, batas);
  return { rows, jumlah: penuh ? batas + 1 : rows.length };
}

export default function PenjualanPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [jumlah, setJumlah] = useState(0);
  const [buku, setBuku] = useState<Buku>("kasir");
  const [cari, setCari] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [tambah, setTambah] = useState(false);
  const [ubahId, setUbahId] = useState<string | null>(null);
  const [pesan, setPesan] = useState("");
  const [info, setInfo] = useState("");
  const [batalId, setBatalId] = useState("");
  const [pinTarget, setPinTarget] = useState<Row | null>(null);
  const [pinMode, setPinMode] = useState<"batal" | "pesanan">("batal");
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [segar, setSegar] = useState(0);
  const bolehBatal = user?.peran === "admin";
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [serah, setSerah] = useState<SaringanSerah>("semua");
  const [siapSerah, setSiapSerah] = useState(true);
  const [jumlahBelum, setJumlahBelum] = useState<number | null>(null);
  const [serahId, setSerahId] = useState("");
  const [otomatisBekon, setOtomatisBekon] = useState(true);

  function muat() {
    setSegar((n) => n + 1);
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("buku") === "bekon") setBuku("bekon");
    const awal = q.get("serah");
    if (awal === "belum" || awal === "diterima") setSerah(awal);
  }, []);

  useEffect(() => {
    const lama = document.title;
    const siapkan = () => {
      document.title = judulBerkas(buku, dari, sampai, serah);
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
  }, [buku, dari, sampai, serah]);

  useEffect(() => {
    let batal = false;
    const timer = setTimeout(() => {
      setMemuat(true);
      const muatDaftar = async () => {
        if (buku === "bekon") {
          const { error: errSinkron } = await supabase.rpc("sinkron_serah_toko_bekon");
          if (!batal) {
            const belumAda = Boolean(errSinkron && /sinkron_serah_toko_bekon|schema cache|PGRST202|Could not find the function/i.test(errSinkron.message));
            setOtomatisBekon(!belumAda);
          }
        }
        return ambilPenjualan(buku, cari, dari, sampai, serah, true);
      };
      muatDaftar()
        .then(async (hasil) => {
          if (batal) return;
          const belum = await hitungBelum(buku).catch(() => null);
          if (batal) return;
          setRows(hasil.rows);
          setJumlah(hasil.jumlah);
          setJumlahBelum(belum);
          setSiapSerah(true);
          setError("");
        })
        .catch(async (err: Error) => {
          if (batal) return;
          if (!kolomSerahBelumAda(err.message)) {
            setError(err.message);
            return;
          }
          try {
            const hasil = await ambilPenjualan(buku, cari, dari, sampai, "semua", false);
            if (batal) return;
            setRows(hasil.rows);
            setJumlah(hasil.jumlah);
            setJumlahBelum(null);
            setSiapSerah(false);
            setError("");
          } catch (ulang) {
            if (!batal) setError(ulang instanceof Error ? ulang.message : err.message);
          }
        })
        .finally(() => {
          if (!batal) setMemuat(false);
        });
    }, cari.trim() ? 300 : 0);
    return () => {
      batal = true;
      clearTimeout(timer);
    };
  }, [buku, cari, dari, sampai, serah, segar]);

  function mintaPin(row: Row, mode: "batal" | "pesanan") {
    if (!bolehBatal || user?.latihan) return;
    setPin("");
    setPinError("");
    setPinMode(mode);
    setPinTarget(row);
  }

  async function batalkan() {
    if (!pinTarget || !user || user.latihan || batalId) return;
    if (!pin.trim()) {
      setPinError("PIN wajib diisi");
      return;
    }
    setBatalId(pinTarget.id);
    setPinError("");
    setError("");
    setInfo("");
    try {
      const pinHash = await hashPin(pin.trim());
      const cek = await db().from("pengguna").select("pin_hapus_hash").eq("id", user.id).eq("peran", "admin").maybeSingle();
      if (cek.error) throw new Error(cek.error.message);
      const tersimpan = (cek.data as { pin_hapus_hash?: string | null } | null)?.pin_hapus_hash;
      if (!tersimpan) throw new Error("PIN hapus belum diatur. Atur di menu Akses & Akun.");
      if (tersimpan !== pinHash) throw new Error("PIN salah");
      const { data, error: err } = await supabase.rpc("batal_nota_bekon", {
        p_penjualan_id: pinTarget.id,
        p_pengguna_id: user.id,
        p_pin_hash: pinHash,
        p_tujuan: pinMode,
      });
      if (err) throw new Error(err.message);
      const nomor = data || pinTarget.nomor_nota;
      setInfo(pinMode === "pesanan"
        ? `${nomor} dikembalikan ke pesanan. Buka Pesanan Penjualan, buku Bekon. Isinya mengikuti revisi terbaru di Bekon Pro. Kalau revisinya belum disetujui, pesanan muncul setelah disetujui.`
        : `${nomor} dibatalkan. Stok dan piutang nota itu sudah dikembalikan.`);
      setUbahId(null);
      setPin("");
      setPinTarget(null);
    } catch (err) {
      setPinError(pesanError(err instanceof Error ? err.message : "Gagal membatalkan"));
    } finally {
      setBatalId("");
    }
  }

  const bolehTandaiSerah = user?.peran === "kasir" && !user.latihan;

  async function tandaiSerah(id: string, aksi: AksiSerah) {
    if (!user || !bolehTandaiSerah || serahId) return;
    setSerahId(id);
    setError("");
    const sudah = aksi === "sudah";
    try {
      const { error: err } = await db().from("penjualan").update({
        status_serah: sudah ? "diterima" : "belum",
        serah_pada: sudah ? new Date().toISOString() : null,
        serah_oleh: sudah ? (user.nama ?? null) : null,
      }).eq("id", id);
      if (err) throw new Error(err.message);
      muat();
    } catch (err) {
      setError(pesanError(err instanceof Error ? err.message : "Gagal menandai penyerahan"));
    } finally {
      setSerahId("");
    }
  }

  const kata = cari.trim().toLowerCase();
  const daftar = rows.map((r) => ({
          id: r.id,
          href: `/penjualan/${r.id}`,
          nomor: r.nomor_nota,
          tanggal: r.tanggal,
          pihak: r.pelanggan?.nama ?? "Umum",
          total: r.grand_total,
          sisa: sisaTagihan(r.grand_total, r.dibayar, (r.retur_penjualan ?? []).reduce((s, x) => s + Number(x.total), 0)),
          status: r.status_bayar,
          cara: r.cara_serah ?? null,
          statusSerah: r.status_serah ?? null,
        }));

  return (
    <div>
      <style>{`@media print { @page { size: A4; margin: 12mm; } }`}</style>
      <div className="no-print">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-800">Penjualan</h1>
        {buku !== "bekon" && (
          <button
            type="button"
            onClick={() => { setPesan(""); setTambah(true); }}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            Tambah
          </button>
        )}
      </div>
      <PilihBuku
        pilihan={BUKU_JUAL}
        nilai={buku}
        onPilih={(nilai) => { setBuku(nilai); setCari(""); setDari(""); setSampai(""); setTambah(false); setUbahId(null); }}
      />
      {buku !== "bekon" && !bolehTandaiSerah && (
        <p className="mb-4 text-sm text-gray-500">
          Tanda sudah diambil atau dikirim hanya bisa ditekan kasir, karena kasir yang mengecek barang keluar.
        </p>
      )}
      {buku === "bekon" && (
        <p className="mb-4 text-sm text-gray-500">
          Mundur ke pesanan bila Bekon Pro masih merevisi jumlah atau tambahan. Batalkan bila pesanan di Bekon Pro sudah dihapus atau tidak jadi. Keduanya mengembalikan stok dan menghapus piutang nota, dan wajib PIN hapus.
          Belum diambil/kirim berarti gudang Bekon Pro belum menekan konfirmasi terima barang. Sudah berarti konfirmasi itu sudah ada. Tanda ini mengikuti Bekon Pro, tidak diisi dari sini. Nota kasir dan back office ditandai kasir dari daftar ini.
        </p>
      )}
      {!otomatisBekon && buku === "bekon" && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Status Bekon belum mengikuti Bekon Pro. Jalankan berkas supabase/serah-bekon-otomatis.sql di SQL Editor, lalu muat ulang halaman ini.
        </p>
      )}
      {!siapSerah && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Status penyerahan belum aktif. Jalankan berkas supabase/serah-barang.sql di SQL Editor Supabase proyek Bekon Pro, lalu muat ulang halaman ini.
        </p>
      )}
      {pesan && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">Tersimpan: {pesan}</p>}
      {info && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{info}</p>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <input
          type="text"
          placeholder={buku === "bekon" ? "Cari nota atau proyek..." : "Cari pelanggan..."}
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          className="w-72 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <SaringTanggal dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
        {siapSerah && (
          <div className="flex flex-wrap gap-2">
            {([
              ["semua", "Semua"],
              ["belum", `Belum diambil/kirim${jumlahBelum != null ? ` (${jumlahBelum})` : ""}`],
              ["diterima", "Sudah"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSerah(id)}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${serah === id ? "bg-orange-600 text-white" : "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          disabled={memuat || rows.length === 0}
          title="Membuka dialog cetak. Pilih Simpan sebagai PDF untuk menyimpan file."
          className="ml-auto rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Cetak / PDF
        </button>
      </div>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {memuat ? (
        <p className="text-sm text-gray-500 mb-4">Memuat data...</p>
      ) : (
        <>
          {(kata || dari || sampai) && <p className="text-xs text-gray-400 mb-2">{jumlah} nota{jumlah >= 1200 ? ", menampilkan 1.200 pertama" : ""}</p>}
          {buku === "bekon" ? (
            <DaftarBekon
              rows={rows}
              kosong={serah === "belum" ? "Tidak ada nota yang belum dikonfirmasi terima di Bekon Pro" : kata || dari || sampai ? "Tidak ada nota pada saringan ini" : undefined}
              onPilih={(id) => { setPesan(""); setInfo(""); setTambah(false); setUbahId(id); }}
              onMundur={bolehBatal ? (row) => mintaPin(row, "pesanan") : undefined}
              onBatal={bolehBatal ? (row) => mintaPin(row, "batal") : undefined}
              batalId={batalId}
              batalNonaktif={Boolean(user?.latihan)}
              tampilSerah={siapSerah}
            />
          ) : (
            <Daftar
              kosong={serah === "belum" ? "Tidak ada nota yang barangnya masih di toko" : kata || dari || sampai ? "Tidak ada nota pada saringan ini" : buku === "kasir" ? "Belum ada nota kasir" : "Belum ada nota back office"}
              rows={daftar}
              onPilih={(id) => { setPesan(""); setTambah(false); setUbahId(id); }}
              tampilSerah={siapSerah}
              onSerah={siapSerah && bolehTandaiSerah ? (id, aksi) => { void tandaiSerah(id, aksi); } : undefined}
              serahId={serahId}
            />
          )}
        </>
      )}
      {tambah && buku !== "bekon" && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <h2 className="font-semibold text-gray-900">{buku === "kasir" ? "Penjualan kasir" : "Penjualan back office"}</h2>
              <button type="button" onClick={() => setTambah(false)} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="overflow-y-auto px-5 py-5">
              <BarangForm
                mode="jual"
                tanpaKartu
                saluran={buku === "kasir" ? "kasir" : "backoffice"}
                onBatal={() => setTambah(false)}
                onTersimpan={(hasil) => {
                  setTambah(false);
                  setPesan(hasil.nomor);
                  muat();
                  if (hasil.cetak) {
                    const q = new URLSearchParams({ cetak: "1" });
                    if (hasil.uang != null) q.set("uang", String(Math.round(hasil.uang)));
                    router.push(`/penjualan/${hasil.id}?${q.toString()}`);
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
      {pinTarget && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="font-semibold text-gray-900">{pinMode === "pesanan" ? "Mundur ke pesanan" : "Batalkan"} {pinTarget.nomor_nota}</h2>
            <p className="mt-2 text-sm text-gray-600">
              {pinMode === "pesanan"
                ? "Nota dihapus, stok dan piutang kembali. Pesanan muncul lagi di Pesanan Penjualan dengan jumlah dan barang terbaru dari Bekon Pro. Setelah dicek, masukkan lagi ke penjualan."
                : "Stok dikembalikan dan piutang nota ini dihapus. Pakai ini bila pesanan di Bekon Pro sudah dihapus atau tidak jadi."}
            </p>
            <p className="mt-3 text-xs text-gray-500">PIN hapus, bukan kata sandi masuk. Atur di Akses & Akun.</p>
            {pinError && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{pinError}</p>}
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void batalkan(); } }}
              autoFocus
              autoComplete="off"
              placeholder="PIN hapus"
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { if (!batalId) { setPinTarget(null); setPin(""); setPinError(""); } }} disabled={Boolean(batalId)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                Batal
              </button>
              <button type="button" onClick={() => { void batalkan(); }} disabled={Boolean(batalId) || !pin.trim() || user?.latihan} className={`rounded-lg px-3 py-2 text-sm font-medium text-white disabled:opacity-50 ${pinMode === "pesanan" ? "bg-orange-600" : "bg-red-600"}`}>
                {batalId ? "Memproses..." : pinMode === "pesanan" ? "Mundur ke pesanan" : "Batalkan nota"}
              </button>
            </div>
          </div>
        </div>
      )}
      {ubahId && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <h2 className="font-semibold text-gray-900">Ubah nota</h2>
              <button type="button" onClick={() => setUbahId(null)} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="overflow-y-auto px-5 py-5">
              <BarangForm
                key={ubahId}
                mode="jual"
                tanpaKartu
                saluran={rows.some((row) => row.id === ubahId && (row.nomor_nota.includes("/KSR/") || row.nomor_nota.startsWith("KSR-"))) ? "kasir" : "backoffice"}
                notaId={ubahId}
                onHilang={() => {
                  setUbahId(null);
                  setInfo("Nota ini sudah tidak ada. Kalau tadi dibatalkan atau dimundurkan, stok dan piutangnya sudah dikembalikan. Daftar dimuat ulang.");
                  muat();
                }}
                onBatal={() => setUbahId(null)}
                onTersimpan={(hasil) => {
                  setUbahId(null);
                  setPesan(hasil.nomor);
                  muat();
                  if (hasil.cetak) {
                    const q = new URLSearchParams({ cetak: "1" });
                    if (hasil.uang != null) q.set("uang", String(Math.round(hasil.uang)));
                    router.push(`/penjualan/${hasil.id}?${q.toString()}`);
                  }
                }}
              />
            </div>
          </div>
        </div>
      )}
      </div>
      {!memuat && rows.length > 0 && (
        <RekapCetak
          buku={buku}
          rows={rows}
          daftar={daftar}
          dari={dari}
          sampai={sampai}
          cari={kata}
          terpotong={jumlah >= 1200}
          serah={serah}
          tampilSerah={siapSerah}
        />
      )}
    </div>
  );
}

export function Daftar({
  rows,
  kosong,
  onPilih,
  tampilSerah,
  onSerah,
  serahId,
}: {
  kosong: string;
  rows: { id: string; href: string; nomor: string; tanggal: string; pihak: string; total: number; sisa: number; status: string; cara?: CaraSerah; statusSerah?: StatusSerah }[];
  onPilih?: (id: string) => void;
  tampilSerah?: boolean;
  onSerah?: (id: string, aksi: AksiSerah) => void;
  serahId?: string;
}) {
  if (rows.length === 0) {
    return <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">{kosong}</div>;
  }
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-b border-gray-200">
          <tr>
            {["Nomor", "Tanggal", "Pihak", "Total", "Sisa", "Status", ...(tampilSerah ? ["Serah"] : [])].map((h) => (
              <th key={h} className="text-left px-4 py-3 font-medium text-gray-600">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r) => (
            <tr key={r.id} onClick={onPilih ? () => onPilih(r.id) : undefined} className={onPilih ? "cursor-pointer hover:bg-gray-50" : undefined}>
              <td className="px-4 py-3">
                {onPilih ? (
                  <span className="font-medium text-orange-700">{r.nomor}</span>
                ) : (
                  <Link href={r.href} className="font-medium text-orange-700">{r.nomor}</Link>
                )}
              </td>
              <td className="px-4 py-3">{r.tanggal}</td>
              <td className="px-4 py-3">{r.pihak}</td>
              <td className="px-4 py-3">{formatRp(r.total)}</td>
              <td className="px-4 py-3">{formatRp(r.sisa)}</td>
              <td className="px-4 py-3 capitalize">{r.status.replace("_", " ")}</td>
              {tampilSerah && (
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <div className="flex flex-wrap items-center gap-2">
                    <LencanaSerah status={r.statusSerah ?? null} />
                    {onSerah && (
                      <TombolSerah
                        status={r.statusSerah ?? null}
                        sibuk={serahId === r.id}
                        onAksi={(aksi) => onSerah(r.id, aksi)}
                      />
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DaftarBekon({
  rows,
  onPilih,
  onMundur,
  onBatal,
  batalId,
  batalNonaktif,
  kosong,
  tampilSerah,
  onSerah,
  serahId,
}: {
  rows: Row[];
  onPilih: (id: string) => void;
  onMundur?: (row: Row) => void;
  onBatal?: (row: Row) => void;
  batalId?: string;
  batalNonaktif?: boolean;
  kosong?: string;
  tampilSerah?: boolean;
  onSerah?: (id: string, aksi: AksiSerah) => void;
  serahId?: string;
}) {
  if (rows.length === 0) {
    return <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">{kosong ?? "Belum ada nota penjualan Bekon"}</div>;
  }
  return (
    <div className="space-y-6">
      {kelompokBekon(rows).map(({ kunci, judul, grup, total, sisa }) => {
        const antrian = grup.filter((row) => belumSampai(row.status_serah ?? null)).length;
        return (
        <section key={kunci}>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold text-gray-900">{judul}</h2>
            <p className="text-sm text-gray-500">{grup.length} nota{antrian > 0 ? ` · ${antrian} masih di toko` : ""} · {formatRp(total)} · sisa {formatRp(sisa)}</p>
          </div>
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {grup.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-4 py-3 first:border-t-0 hover:bg-gray-50">
                <button type="button" onClick={() => onPilih(row.id)} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left text-sm">
                  <span>
                    <span className="font-medium text-merek-biru-tua">{row.nomor_nota}</span>
                    <span className="ml-2 text-gray-500">{row.tanggal}{row.jatuh_tempo ? ` · tempo ${row.jatuh_tempo}` : ""}</span>
                  </span>
                  <span className="text-gray-800">{formatRp(row.grand_total)} · sisa {formatRp(sisaNota(row))}</span>
                </button>
                {tampilSerah && (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <LencanaSerah status={row.status_serah ?? null} />
                    {onSerah && (
                      <TombolSerah
                        status={row.status_serah ?? null}
                        sibuk={serahId === row.id}
                        onAksi={(aksi) => onSerah(row.id, aksi)}
                      />
                    )}
                  </span>
                )}
                {(onMundur || onBatal) && (
                  <span className="flex shrink-0 gap-1.5">
                    {onMundur && (
                      <button
                        type="button"
                        disabled={batalNonaktif || batalId === row.id}
                        onClick={() => onMundur(row)}
                        className="rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-xs font-medium text-orange-950 hover:bg-orange-100 disabled:opacity-50"
                      >
                        Mundur ke pesanan
                      </button>
                    )}
                    {onBatal && (
                      <button
                        type="button"
                        disabled={batalNonaktif || batalId === row.id}
                        onClick={() => onBatal(row)}
                        className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-white disabled:opacity-50"
                      >
                        Batalkan
                      </button>
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
        );
      })}
    </div>
  );
}

function RekapCetak({
  buku,
  rows,
  daftar,
  dari,
  sampai,
  cari,
  terpotong,
  serah,
  tampilSerah,
}: {
  buku: Buku;
  rows: Row[];
  daftar: { id: string; nomor: string; tanggal: string; pihak: string; total: number; sisa: number; status: string; cara?: CaraSerah; statusSerah?: StatusSerah }[];
  dari: string;
  sampai: string;
  cari: string;
  terpotong: boolean;
  serah: SaringanSerah;
  tampilSerah: boolean;
}) {
  const judulDasar = buku === "bekon" ? "Rekap Penjualan Bekon" : buku === "kasir" ? "Rekap Penjualan Kasir" : "Rekap Penjualan Back Office";
  const judul = serah === "belum" ? `${judulDasar} — belum diambil/kirim` : serah === "diterima" ? `${judulDasar} — sudah` : judulDasar;
  const total = buku === "bekon"
    ? rows.reduce((s, row) => s + Number(row.grand_total), 0)
    : daftar.reduce((s, row) => s + row.total, 0);
  const sisa = buku === "bekon"
    ? rows.reduce((s, row) => s + sisaNota(row), 0)
    : daftar.reduce((s, row) => s + row.sisa, 0);
  const jumlahNota = buku === "bekon" ? rows.length : daftar.length;
  return (
    <article className="rekap-cetak text-gray-900">
      <header className="mb-4 border-b border-gray-400 pb-3">
        <p className="text-sm font-semibold">Toko Bekon</p>
        <h1 className="text-xl font-bold">{judul}</h1>
        <p className="mt-1 text-sm">Periode: {teksPeriode(dari, sampai)}</p>
        {cari && <p className="text-sm">Pencarian: {cari}</p>}
        <p className="text-sm">{jumlahNota} nota · {formatRp(total)} · sisa {formatRp(sisa)}</p>
        {terpotong && <p className="text-sm">Daftar dipotong pada {rows.length} nota pertama.</p>}
      </header>
      {buku === "bekon" ? (
        <div className="space-y-4">
          {kelompokBekon(rows).map(({ kunci, judul: nama, grup, total: jumlahGrup, sisa: sisaGrup }) => (
            <section key={kunci} className="rekap-grup">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">{nama}</h2>
                <p className="text-sm">{grup.length} nota · {formatRp(jumlahGrup)} · sisa {formatRp(sisaGrup)}</p>
              </div>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-y border-gray-400 text-left">
                    <th className="py-1 pr-3 font-medium">Nomor</th>
                    <th className="py-1 pr-3 font-medium">Tanggal</th>
                    <th className="py-1 pr-3 font-medium">Jatuh tempo</th>
                    <th className="py-1 pr-3 text-right font-medium">Total</th>
                    <th className="py-1 pr-3 text-right font-medium">Sisa</th>
                    {tampilSerah && <th className="py-1 font-medium">Serah</th>}
                  </tr>
                </thead>
                <tbody>
                  {grup.map((row) => (
                    <tr key={row.id} className="border-b border-gray-200">
                      <td className="py-1 pr-3">{row.nomor_nota}</td>
                      <td className="py-1 pr-3">{row.tanggal}</td>
                      <td className="py-1 pr-3">{row.jatuh_tempo ?? "-"}</td>
                      <td className="py-1 pr-3 text-right">{formatRp(row.grand_total)}</td>
                      <td className="py-1 pr-3 text-right">{formatRp(sisaNota(row))}</td>
                      {tampilSerah && <td className="py-1">{labelSerah(row.cara_serah ?? null, row.status_serah ?? null)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-gray-400 text-left">
              <th className="py-1 pr-3 font-medium">Nomor</th>
              <th className="py-1 pr-3 font-medium">Tanggal</th>
              <th className="py-1 pr-3 font-medium">Pihak</th>
              <th className="py-1 pr-3 text-right font-medium">Total</th>
              <th className="py-1 pr-3 text-right font-medium">Sisa</th>
              <th className="py-1 pr-3 font-medium">Status</th>
              {tampilSerah && <th className="py-1 font-medium">Serah</th>}
            </tr>
          </thead>
          <tbody>
            {daftar.map((row) => (
              <tr key={row.id} className="border-b border-gray-200">
                <td className="py-1 pr-3">{row.nomor}</td>
                <td className="py-1 pr-3">{row.tanggal}</td>
                <td className="py-1 pr-3">{row.pihak}</td>
                <td className="py-1 pr-3 text-right">{formatRp(row.total)}</td>
                <td className="py-1 pr-3 text-right">{formatRp(row.sisa)}</td>
                <td className="py-1 pr-3 capitalize">{row.status.replace("_", " ")}</td>
                {tampilSerah && <td className="py-1">{labelSerah(row.cara ?? null, row.statusSerah ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}

function LencanaSerah({ status }: { status: StatusSerah }) {
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${kelasSerah(status)}`}>
      {labelSerah(null, status)}
    </span>
  );
}

function TombolSerah({
  status,
  sibuk,
  onAksi,
}: {
  status: StatusSerah;
  sibuk: boolean;
  onAksi: (aksi: AksiSerah) => void;
}) {
  const sudah = status === "diterima" || status === "dikirim";
  const kelas = sudah
    ? "rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-white disabled:opacity-50"
    : "rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-950 hover:bg-sky-100 disabled:opacity-50";
  return (
    <button type="button" disabled={sibuk} onClick={() => onAksi(sudah ? "batal" : "sudah")} className={kelas}>
      {sudah ? "Batalkan" : "Sudah"}
    </button>
  );
}
