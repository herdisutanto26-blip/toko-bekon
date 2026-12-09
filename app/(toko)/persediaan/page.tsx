"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import KartuStok from "@/components/KartuStok";
import { db, rpc, semua } from "@/lib/api";
import { muatSusulanBuku, nilaiStokAwal, persediaanBuku } from "@/lib/akuntansi";
import { bolehLihatHargaBeli, useAuth } from "@/lib/auth";
import { formatRp, pesanError, todayIso } from "@/lib/format";
import { LencanaBarang, muatJejakBarang, tandaBarang, TombolSaringTanda, type JejakBarang, type SaringTanda } from "@/lib/tanda-barang";

type Kemasan = { satuan: string; konversi: number | null; harga_jual: number | null };

type SatuanPilihan = { satuan: string; konversi: number };

type Barang = {
  id: string;
  nama: string;
  kode_sku: string | null;
  stok: number;
  harga_beli: number;
  harga_jual: number;
  aktif?: boolean;
  satuan: { nama: string } | { nama: string }[] | null;
  kemasan: Kemasan[] | Kemasan | null;
};

type BarisForm = { kunci: string; produkId: string; cari: string; satuan: string; konversi: string; qty: string };
type Jenis = "masuk" | "keluar";

type ItemNota = {
  produk_id: string;
  qty: number;
  nilai: number;
  produk: { nama: string; kode_sku: string | null } | { nama: string; kode_sku: string | null }[] | null;
};

type MintaItem = {
  id?: string;
  produk_id?: string;
  nama: string | null;
  satuan: string | null;
  stok_program: number;
  stok_fisik: number;
  selisih: number;
  nilai: number;
  keterangan?: string | null;
  status?: "menunggu" | "disetujui" | "ditolak" | null;
  alasan_tolak?: string | null;
};
type MintaFoto = { produk_id?: string | null; nama: string | null; isi: string };
type PermintaanStok = {
  id: string;
  diajukan_oleh: string | null;
  pesanan_pembelian: { nomor_pb: string } | { nomor_pb: string }[] | null;
  permintaan_stok_item: MintaItem[] | MintaItem | null;
  lampiran_pb: MintaFoto[] | MintaFoto | null;
};

function urlFoto(isi: string) {
  const pecah = isi.split(",");
  if (pecah.length < 2 || !isi.startsWith("data:")) return isi;
  try {
    const mime = isi.match(/^data:(.*?);/)?.[1] || "image/jpeg";
    const biner = atob(pecah.slice(1).join(","));
    const byte = new Uint8Array(biner.length);
    for (let i = 0; i < biner.length; i += 1) byte[i] = biner.charCodeAt(i);
    return URL.createObjectURL(new Blob([byte], { type: mime }));
  } catch {
    return isi;
  }
}

function sebagaiDaftar<T>(nilai: T[] | T | null | undefined): T[] {
  if (!nilai) return [];
  return Array.isArray(nilai) ? nilai : [nilai];
}

type Nota = {
  id: string;
  nomor: string;
  tanggal: string;
  jenis: Jenis;
  keterangan: string | null;
  dicatat_oleh: string | null;
  penyesuaian_stok_item: ItemNota[] | ItemNota | null;
};

function namaSatuan(rel: Barang["satuan"]) {
  const row = Array.isArray(rel) ? rel[0] : rel;
  return row?.nama ?? "";
}

function daftarKemasan(rel: Barang["kemasan"]) {
  return Array.isArray(rel) ? rel : rel ? [rel] : [];
}

function daftarSatuan(item: Barang): SatuanPilihan[] {
  const unik = new Map<string, SatuanPilihan>();
  for (const kemasan of daftarKemasan(item.kemasan)) {
    const satuan = kemasan.satuan.trim();
    if (!satuan || unik.has(satuan.toLowerCase())) continue;
    unik.set(satuan.toLowerCase(), {
      satuan,
      konversi: Number(kemasan.konversi) > 0 ? Number(kemasan.konversi) : 1,
    });
  }
  const dasar = namaSatuan(item.satuan).trim();
  if (dasar && !unik.has(dasar.toLowerCase())) {
    unik.set(dasar.toLowerCase(), { satuan: dasar, konversi: 1 });
  }
  return [...unik.values()].sort((a, b) => b.konversi - a.konversi || a.satuan.localeCompare(b.satuan, "id"));
}

function satuanDasar(item: Barang): SatuanPilihan {
  const daftar = daftarSatuan(item);
  return daftar.find((satuan) => Math.abs(satuan.konversi - 1) < 1e-9)
    ?? daftar.find((satuan) => satuan.satuan.toLowerCase() === namaSatuan(item.satuan).trim().toLowerCase())
    ?? daftar[0]
    ?? { satuan: "", konversi: 1 };
}

function konversiAngka(nilai: string | number) {
  const angka = Number(nilai);
  return Number.isFinite(angka) && angka > 0 ? angka : 1;
}

function qtyKeStok(qty: number, konversi: number) {
  return Math.round(qty * konversiAngka(konversi) * 1e6) / 1e6;
}

function stokKeSatuan(stok: number, konversi: number) {
  return Math.round((Number(stok) / konversiAngka(konversi)) * 1000) / 1000;
}

function formatJumlah(n: number) {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

function hargaJualUnit(item: Barang, unit: SatuanPilihan) {
  const ketemu = daftarKemasan(item.kemasan).find(
    (kemasan) => kemasan.satuan.trim().toLowerCase() === unit.satuan.trim().toLowerCase()
  );
  if (ketemu && ketemu.harga_jual != null && Number.isFinite(Number(ketemu.harga_jual))) {
    return Number(ketemu.harga_jual);
  }
  return (Number(item.harga_jual) || 0) * unit.konversi;
}

function nilaiJualBarang(item: Barang) {
  return Number(item.stok) * hargaJualUnit(item, satuanDasar(item));
}

function labelBarang(item: Barang, satuan: string, banyak: boolean) {
  const dasar = `${item.kode_sku ?? ""} ${item.nama}`.trim();
  return banyak && satuan ? `${dasar} — ${satuan}` : dasar;
}

function namaProduk(rel: ItemNota["produk"]) {
  const row = Array.isArray(rel) ? rel[0] : rel;
  return row?.nama ?? "Barang";
}

function daftarItem(rel: Nota["penyesuaian_stok_item"]) {
  return Array.isArray(rel) ? rel : rel ? [rel] : [];
}

function barisKosong(): BarisForm {
  return { kunci: crypto.randomUUID(), produkId: "", cari: "", satuan: "", konversi: "1", qty: "" };
}

export default function PersediaanPage() {
  const { user } = useAuth();
  const lihatBeli = bolehLihatHargaBeli(user);
  const bolehCatat = !!user && user.peran !== "kasir";
  const [barang, setBarang] = useState<Barang[]>([]);
  const [susulan, setSusulan] = useState(0);
  const [nota, setNota] = useState<Nota[]>([]);
  const [cari, setCari] = useState("");
  const [saring, setSaring] = useState<SaringTanda | null>(null);
  const [jejak, setJejak] = useState<JejakBarang | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [jenis, setJenis] = useState<Jenis | null>(null);
  const [ubahId, setUbahId] = useState("");
  const [nomorUbah, setNomorUbah] = useState("");
  const [tanggal, setTanggal] = useState(todayIso());
  const [keterangan, setKeterangan] = useState("");
  const [baris, setBaris] = useState<BarisForm[]>([barisKosong()]);
  const [menyimpan, setMenyimpan] = useState(false);
  const [pilihan, setPilihan] = useState<Barang | null>(null);
  const [kartu, setKartu] = useState<Barang | null>(null);
  const [arah, setArah] = useState<Jenis>("masuk");
  const [satuanPopup, setSatuanPopup] = useState("");
  const [qtyPopup, setQtyPopup] = useState("");
  const [tanggalPopup, setTanggalPopup] = useState(todayIso());
  const [ketPopup, setKetPopup] = useState("");
  const [permintaan, setPermintaan] = useState<PermintaanStok[]>([]);
  const [popupStok, setPopupStok] = useState(false);
  const [lihatFoto, setLihatFoto] = useState<string | null>(null);
  const [alasanTolak, setAlasanTolak] = useState<Record<string, string>>({});
  const [bukaTolak, setBukaTolak] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const popupStokAwal = useRef(false);
  const kepala = user?.peran === "admin";

  async function muat() {
    setMemuat(true);
    setError("");
    const [produk, nonaktif] = await Promise.all([
      semua<Barang>((dari, sampai) =>
        db()
          .from("produk")
          .select("id,nama,kode_sku,stok,harga_beli,harga_jual,satuan(nama),kemasan:produk_kemasan(satuan,konversi,harga_jual)")
          .eq("aktif", true)
          .order("nama")
          .range(dari, sampai)
      ),
      semua<Barang>((dari, sampai) =>
        db()
          .from("produk")
          .select("id,nama,kode_sku,stok,harga_beli,harga_jual,satuan(nama),kemasan:produk_kemasan(satuan,konversi,harga_jual)")
          .eq("aktif", false)
          .order("nama")
          .range(dari, sampai)
      ).catch(() => [] as Barang[]),
    ]);
    const hidup = produk.map((item) => ({ ...item, aktif: true }));
    const referensi = nonaktif.map((item) => ({ ...item, aktif: false }));
    setBarang([...hidup, ...referensi].sort((a, b) => a.nama.localeCompare(b.nama, "id")));
    const buku = await muatSusulanBuku();
    setSusulan(buku.persediaan);
    const riwayat = await db()
      .from("penyesuaian_stok")
      .select("id,nomor,tanggal,jenis,keterangan,dicatat_oleh,penyesuaian_stok_item(produk_id,qty,nilai,produk(nama,kode_sku))")
      .order("tanggal", { ascending: false })
      .order("nomor", { ascending: false })
      .limit(30);
    setMemuat(false);
    if (riwayat.error) {
      setNota([]);
      setError(pesanError(riwayat.error.message));
      return;
    }
    setNota((riwayat.data ?? []) as Nota[]);
    let minta = await db()
      .from("permintaan_stok")
      .select("id,diajukan_oleh,pesanan_pembelian(nomor_pb),permintaan_stok_item(id,produk_id,nama,satuan,stok_program,stok_fisik,selisih,nilai,keterangan,status,alasan_tolak),lampiran_pb(produk_id,nama,isi)")
      .eq("status", "menunggu")
      .order("created_at");
    if (minta.error && /keterangan/i.test(minta.error.message)) {
      const ulang = await db()
        .from("permintaan_stok")
        .select("id,diajukan_oleh,pesanan_pembelian(nomor_pb),permintaan_stok_item(produk_id,nama,satuan,stok_program,stok_fisik,selisih,nilai),lampiran_pb(produk_id,nama,isi)")
        .eq("status", "menunggu")
        .order("created_at");
      minta = ulang as unknown as typeof minta;
    }
    if (minta.error && /status|alasan_tolak/i.test(minta.error.message)) {
      setError("Persetujuan per bahan belum dipasang. Jalankan file supabase/pb-stok-per-bahan.sql di SQL Editor proyek bekon-pro.");
    }
    if (!minta.error) {
      const daftar = ((minta.data ?? []) as PermintaanStok[]).map((item) => ({
        ...item,
        lampiran_pb: sebagaiDaftar(item.lampiran_pb).map((foto) => ({ ...foto, isi: urlFoto(foto.isi) })),
      }));
      setPermintaan(daftar);
      if (daftar.length > 0 && !popupStokAwal.current) {
        popupStokAwal.current = true;
        setPopupStok(true);
      }
    }
  }

  useEffect(() => {
    if (jenis) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [jenis, ubahId]);

  useEffect(() => {
    muat().catch((err: unknown) => {
      setMemuat(false);
      setError(err instanceof Error ? err.message : "Gagal memuat persediaan");
    });
    muatJejakBarang().then(setJejak).catch(() => {});
  }, []);

  const tampil = useMemo(() => {
    const kata = cari.trim().toLowerCase();
    return barang.filter((item) => {
      const tanda = tandaBarang(item, jejak);
      if (saring === "stok0" && !tanda.referensi) return false;
      if (saring === "stokAda" && !tanda.belumKeluar) return false;
      if (!kata) return true;
      const satuan = daftarSatuan(item).map((unit) => unit.satuan).join(" ");
      return item.nama.toLowerCase().includes(kata)
        || (item.kode_sku ?? "").toLowerCase().includes(kata)
        || satuan.toLowerCase().includes(kata);
    });
  }, [barang, cari, saring, jejak]);

  const jumlahSaring = useMemo(() => {
    if (!saring || !jejak) return null;
    return barang.filter((item) => {
      const tanda = tandaBarang(item, jejak);
      return saring === "stok0" ? tanda.referensi : tanda.belumKeluar;
    }).length;
  }, [barang, jejak, saring]);

  const hidup = barang.filter((item) => item.aktif !== false);
  const nilaiStok = hidup.reduce((s, item) => s + Number(item.stok) * Number(item.harga_beli), 0);
  const nilai = persediaanBuku + (nilaiStok - nilaiStokAwal) + susulan;
  const totalJual = hidup.reduce((s, item) => s + nilaiJualBarang(item), 0);

  async function setujuiStok(id: string, nama: string) {
    if (!kepala) return;
    if (!window.confirm(`Setujui perubahan stok untuk ${nama}? Stok gudang bahan ini langsung mengikuti cek fisik. Bahan lain tidak ikut.`)) return;
    setMenyimpan(true);
    setError("");
    try {
      await rpc("setujui_ubah_stok", { item_id: id, peran: "admin", disetujui_oleh: user?.nama ?? "" });
      setInfo(`${nama} disetujui. Stok bahan ini sudah mengikuti cek fisik.`);
      await muat();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal menyetujui perubahan stok");
    } finally {
      setMenyimpan(false);
    }
  }

  async function tolakStok(id: string, nama: string) {
    if (!kepala) return;
    const alasan = (alasanTolak[id] ?? "").trim();
    if (!alasan) {
      setError("Alasan penolakan wajib diisi");
      return;
    }
    if (!window.confirm(`Tolak perubahan stok untuk ${nama}?\nAlasan: ${alasan}\nStok bahan ini tidak berubah.`)) return;
    setMenyimpan(true);
    setError("");
    try {
      await rpc("tolak_ubah_stok", { item_id: id, peran: "admin", disetujui_oleh: user?.nama ?? "", alasan });
      setAlasanTolak((semua) => ({ ...semua, [id]: "" }));
      setBukaTolak(null);
      setInfo(`${nama} ditolak. Stok bahan ini tidak berubah.`);
      await muat();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal menolak perubahan stok");
    } finally {
      setMenyimpan(false);
    }
  }

  function tampilFoto(isi: string) {
    setLihatFoto(isi);
  }

  function bukaBarang(item: Barang, satuan?: string) {
    if (!bolehCatat) return;
    setPilihan(item);
    setArah("masuk");
    setSatuanPopup(satuan || satuanDasar(item).satuan);
    setQtyPopup("");
    setTanggalPopup(todayIso());
    setKetPopup("");
    setError("");
    setInfo("");
  }

  async function simpanPopup() {
    if (!bolehCatat || !pilihan) return;
    const unit = daftarSatuan(pilihan).find((satuan) => satuan.satuan === satuanPopup) ?? satuanDasar(pilihan);
    const qtySatuan = Number(qtyPopup);
    if (!Number.isFinite(qtySatuan) || qtySatuan <= 0) {
      setError("Jumlah harus lebih dari nol");
      return;
    }
    const qty = qtyKeStok(qtySatuan, unit.konversi);
    if (arah === "keluar" && Number(pilihan.stok) + 0.000001 < qty) {
      setError(`Stok ${pilihan.nama} ${unit.satuan} tinggal ${formatJumlah(stokKeSatuan(Number(pilihan.stok), unit.konversi))}`);
      return;
    }
    setMenyimpan(true);
    setError("");
    try {
      const nomor = await rpc("catat_penyesuaian_stok", {
        jenis: arah,
        tanggal: tanggalPopup,
        keterangan: ketPopup.trim(),
        dicatat_oleh: user?.nama ?? "",
        baris: [{ produk_id: pilihan.id, qty }],
      });
      const nama = pilihan.nama;
      setPilihan(null);
      setInfo(`${nomor} tersimpan untuk ${nama}. Stok barang itu sudah mengikuti penyesuaian.`);
      await muat();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan penyesuaian");
    } finally {
      setMenyimpan(false);
    }
  }

  const unitPopup = pilihan
    ? daftarSatuan(pilihan).find((satuan) => satuan.satuan === satuanPopup) ?? satuanDasar(pilihan)
    : { satuan: "", konversi: 1 };
  const satuanPilihan = pilihan ? daftarSatuan(pilihan) : [];
  const qtyAngka = Number(qtyPopup);
  const stokSekarang = pilihan ? Number(pilihan.stok) : 0;
  const qtyStok = Number.isFinite(qtyAngka) && qtyAngka > 0 ? qtyKeStok(qtyAngka, unitPopup.konversi) : 0;
  const stokSesudah = pilihan ? stokSekarang + (arah === "masuk" ? qtyStok : -qtyStok) : stokSekarang;
  const stokSekarangSatuan = stokKeSatuan(stokSekarang, unitPopup.konversi);
  const stokSesudahSatuan = stokKeSatuan(stokSesudah, unitPopup.konversi);

  function buka(mode: Jenis) {
    if (!bolehCatat) return;
    setJenis(mode);
    setUbahId("");
    setNomorUbah("");
    setTanggal(todayIso());
    setKeterangan("");
    setBaris([barisKosong()]);
    setError("");
    setInfo("");
  }

  function bukaUbah(item: Nota) {
    if (!bolehCatat) return;
    const rinci = daftarItem(item.penyesuaian_stok_item);
    setJenis(item.jenis);
    setUbahId(item.id);
    setNomorUbah(item.nomor);
    setTanggal(item.tanggal);
    setKeterangan(item.keterangan ?? "");
    setBaris(rinci.length > 0 ? rinci.map((baris) => {
      const produk = Array.isArray(baris.produk) ? baris.produk[0] : baris.produk;
      const item = barang.find((row) => row.id === baris.produk_id);
      const units = item ? daftarSatuan(item) : [];
      const unit = item ? satuanDasar(item) : { satuan: "", konversi: 1 };
      return {
        kunci: crypto.randomUUID(),
        produkId: baris.produk_id,
        cari: item
          ? labelBarang(item, unit.satuan, units.length > 1)
          : `${produk?.kode_sku ?? ""} ${produk?.nama ?? ""}`.trim(),
        satuan: unit.satuan,
        konversi: String(unit.konversi),
        qty: String(stokKeSatuan(Number(baris.qty), unit.konversi)),
      };
    }) : [barisKosong()]);
    setError("");
    setInfo("");
  }

  function pilihBarang(kunci: string, produkId: string, satuan?: string) {
    const item = barang.find((row) => row.id === produkId);
    const units = item ? daftarSatuan(item) : [];
    const unit = units.find((pilihanUnit) => pilihanUnit.satuan === satuan) ?? (item ? satuanDasar(item) : { satuan: "", konversi: 1 });
    setBaris((sekarang) => sekarang.map((row) => row.kunci === kunci
      ? {
          ...row,
          produkId,
          cari: item ? labelBarang(item, unit.satuan, units.length > 1) : row.cari,
          satuan: unit.satuan,
          konversi: String(unit.konversi),
        }
      : row));
  }

  async function simpan() {
    if (!bolehCatat || !jenis) return;
    const isi = baris
      .map((row) => ({ produk_id: row.produkId, qty: qtyKeStok(Number(row.qty), konversiAngka(row.konversi)) }))
      .filter((row) => row.produk_id);
    if (isi.length === 0) {
      setError("Pilih minimal satu barang");
      return;
    }
    if (isi.some((row) => !Number.isFinite(row.qty) || row.qty <= 0)) {
      setError("Jumlah tiap barang harus lebih dari nol");
      return;
    }
    if (jenis === "keluar") {
      const kurang = isi.find((row) => {
        const item = barang.find((produk) => produk.id === row.produk_id);
        return item && Number(item.stok) + 0.000001 < row.qty;
      });
      if (kurang) {
        const item = barang.find((produk) => produk.id === kurang.produk_id);
        setError(`Stok ${item?.nama ?? "barang"} tidak cukup`);
        return;
      }
    }
    const unik = new Set(isi.map((row) => row.produk_id));
    if (unik.size !== isi.length) {
      setError("Satu barang cukup ditulis sekali");
      return;
    }
    setMenyimpan(true);
    setError("");
    try {
      const nomor = ubahId
        ? await rpc("ubah_penyesuaian_stok", {
          id: ubahId,
          tanggal,
          keterangan: keterangan.trim(),
          dicatat_oleh: user?.nama ?? "",
          baris: isi,
        })
        : await rpc("catat_penyesuaian_stok", {
          jenis,
          tanggal,
          keterangan: keterangan.trim(),
          dicatat_oleh: user?.nama ?? "",
          baris: isi,
        });
      setInfo(ubahId
        ? `${nomor} diperbarui. Stok${lihatBeli ? " dan nilai persediaan" : ""} mengikuti perubahan itu.`
        : lihatBeli
          ? `${nomor} tersimpan. Nilai persediaan di neraca mengikuti stok yang baru.`
          : `${nomor} tersimpan. Stok mengikuti perubahan itu.`);
      setJenis(null);
      setUbahId("");
      await muat();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan penyesuaian");
    } finally {
      setMenyimpan(false);
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">Persediaan</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-600">
            {bolehCatat
              ? `Stok gudang dan histori mutasi. Klik nama barang untuk membuka kartu stok. Klik satuan untuk menyesuaikan stok dengan satuan itu. Item masuk menambah stok, item keluar mengurangi stok.${lihatBeli ? " Nilai persediaan di halaman ini sama dengan baris Persediaan di Neraca." : ""}`
              : "Stok gudang dan histori mutasi. Klik nama barang untuk membuka kartu stok. Barang yang punya lebih dari satu satuan menampilkan semuanya."}
          </p>
        </div>
        {bolehCatat && (
          <div className="flex gap-2">
            <button type="button" onClick={() => buka("masuk")} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-700">
              Item masuk
            </button>
            <button type="button" onClick={() => buka("keluar")} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50">
              Item keluar
            </button>
          </div>
        )}
      </div>

      <p className="mb-4 text-sm font-semibold text-gray-900">
        {lihatBeli ? `Nilai persediaan ${formatRp(nilai)}` : `Nilai jual ${formatRp(totalJual)}`}
      </p>
      {permintaan.length > 0 && (
        <button type="button" onClick={() => setPopupStok(true)} className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
          Permintaan perubahan stok ({permintaan.length})
        </button>
      )}
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {info && <p className="mb-4 text-sm text-green-700">{info}</p>}
      {popupStok && permintaan.length > 0 && (
        <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="mt-10 w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Permintaan perubahan stok</h2>
                <p className="mt-1 text-sm text-gray-500">Setiap bahan diputus sendiri. Yang disetujui langsung mengubah stok gudang, tanpa menunggu bahan lain.</p>
              </div>
              <button type="button" onClick={() => setPopupStok(false)} className="text-sm text-gray-500">Tutup</button>
            </div>
            <div className="space-y-4">
              {permintaan.map((item) => {
                const pb = sebagaiDaftar(item.pesanan_pembelian)[0]?.nomor_pb ?? "Pesanan";
                const barisMinta = sebagaiDaftar(item.permintaan_stok_item);
                const fotoMinta = sebagaiDaftar(item.lampiran_pb);
                return (
                  <div key={item.id} className="rounded-lg border border-gray-200 p-3">
                    <p className="font-medium text-gray-900">{pb}{item.diajukan_oleh ? ` · ${item.diajukan_oleh}` : ""}</p>
                    <div className="mt-2 space-y-2 text-sm text-gray-700">
                      {barisMinta.map((baris, urut) => {
                        const fotoBaris = fotoMinta.filter((foto) => !baris.produk_id || foto.produk_id === baris.produk_id);
                        const statusBaris = baris.status ?? "menunggu";
                        const kunci = baris.id ?? `${item.id}-${urut}`;
                        const nama = baris.nama ?? "Bahan";
                        return (
                          <div key={kunci} className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                            <p>
                              {nama} · program {formatJumlah(Number(baris.stok_program))} · fisik {formatJumlah(Number(baris.stok_fisik))} {baris.satuan ?? ""}
                              {" · "}selisih {formatJumlah(Number(baris.selisih))}
                              {lihatBeli ? ` · nilai ${formatRp(Number(baris.nilai))}` : ""}
                            </p>
                            {baris.keterangan && <p className="text-gray-600">Keterangan: {baris.keterangan}</p>}
                            {fotoBaris.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-2">
                                {fotoBaris.map((foto, fotoUrut) => (
                                  <button key={`${kunci}-foto-${fotoUrut}`} type="button" onClick={() => tampilFoto(foto.isi)} className="overflow-hidden rounded-lg border border-gray-200" title="Lihat foto">
                                    <img src={foto.isi} alt={foto.nama || "Bukti stok"} className="h-28 w-28 object-cover" />
                                  </button>
                                ))}
                              </div>
                            )}
                            {statusBaris === "disetujui" && <p className="mt-2 text-sm font-medium text-green-700">Disetujui. Stok bahan ini sudah mengikuti cek fisik.</p>}
                            {statusBaris === "ditolak" && <p className="mt-2 text-sm font-medium text-red-700">Ditolak{baris.alasan_tolak ? `: ${baris.alasan_tolak}` : ""}</p>}
                            {kepala && statusBaris === "menunggu" && baris.id && (
                              <div className="mt-2 space-y-2">
                                {bukaTolak === baris.id && (
                                  <label className="block text-sm text-gray-700">
                                    Alasan penolakan
                                    <textarea
                                      autoFocus
                                      value={alasanTolak[baris.id] ?? ""}
                                      onChange={(e) => setAlasanTolak((semua) => ({ ...semua, [baris.id ?? ""]: e.target.value }))}
                                      placeholder="Wajib diisi"
                                      rows={2}
                                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                                    />
                                  </label>
                                )}
                                <div className="flex gap-2">
                                  <button type="button" onClick={() => { void setujuiStok(baris.id ?? "", nama); }} disabled={menyimpan || user?.latihan || bukaTolak === baris.id} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                                    Setujui
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (bukaTolak !== baris.id) {
                                        setError("");
                                        setBukaTolak(baris.id ?? null);
                                        return;
                                      }
                                      void tolakStok(baris.id ?? "", nama);
                                    }}
                                    disabled={menyimpan || user?.latihan || (bukaTolak === baris.id && !(alasanTolak[baris.id] ?? "").trim())}
                                    className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-50"
                                  >
                                    Tolak
                                  </button>
                                  {bukaTolak === baris.id && (
                                    <button type="button" onClick={() => setBukaTolak(null)} disabled={menyimpan} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                                      Batal
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {lihatFoto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setLihatFoto(null)}>
          <img src={lihatFoto} alt="Bukti stok" className="max-h-[90vh] max-w-full rounded-lg bg-white object-contain" />
        </div>
      )}

      {bolehCatat && jenis && (
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            simpan();
          }}
          className="mb-6 max-w-3xl rounded-xl border border-gray-200 bg-white p-4"
        >
          <p className="mb-3 font-semibold text-gray-900">
            {ubahId ? `Ubah ${nomorUbah}` : jenis === "masuk" ? "Item masuk (IM)" : "Item keluar (IK)"}
          </p>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-gray-700">
              Tanggal
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
            </label>
            <label className="text-sm text-gray-700">
              Keterangan
              <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Cek fisik gudang" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
            </label>
          </div>
          <div className="space-y-3">
            {baris.map((row) => {
              const item = barang.find((produk) => produk.id === row.produkId);
              const units = item ? daftarSatuan(item) : [];
              const saran = row.cari.trim().length < 2
                ? []
                : barang.filter((produk) => {
                  const kata = row.cari.trim().toLowerCase();
                  const satuan = daftarSatuan(produk).map((unit) => unit.satuan).join(" ");
                  return produk.nama.toLowerCase().includes(kata)
                    || (produk.kode_sku ?? "").toLowerCase().includes(kata)
                    || satuan.toLowerCase().includes(kata);
                }).slice(0, 8);
              const opsi = saran.flatMap((produk) => {
                const pilihanUnit = daftarSatuan(produk);
                const daftar = pilihanUnit.length > 0 ? pilihanUnit : [{ satuan: "", konversi: 1 }];
                return daftar.map((unit) => ({ produk, unit, banyak: pilihanUnit.length > 1 }));
              }).slice(0, 16);
              const jumlah = Number(row.qty);
              const qtyStokBaris = item && Number.isFinite(jumlah) ? qtyKeStok(jumlah, konversiAngka(row.konversi)) : 0;
              const rupiah = qtyStokBaris * (lihatBeli ? Number(item?.harga_beli) : item ? hargaJualUnit(item, satuanDasar(item)) : 0);
              return (
                <div key={row.kunci} className="grid gap-2 sm:grid-cols-[1fr_11rem_8rem_9rem_auto]">
                  <div>
                    <input
                      value={row.cari}
                      onChange={(e) => setBaris((sekarang) => sekarang.map((itemBaris) => itemBaris.kunci === row.kunci ? { ...itemBaris, cari: e.target.value, produkId: "", satuan: "", konversi: "1" } : itemBaris))}
                      placeholder="Cari nama atau SKU"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                    {opsi.length > 0 && !row.produkId && (
                      <div className="mt-1 overflow-hidden rounded-lg border border-gray-200 bg-white">
                        {opsi.map(({ produk, unit, banyak }) => (
                          <button
                            key={`${produk.id}:${unit.satuan}`}
                            type="button"
                            onClick={() => pilihBarang(row.kunci, produk.id, unit.satuan)}
                            className="block w-full px-3 py-2 text-left text-sm hover:bg-orange-50"
                          >
                            <span className="font-medium text-gray-900">{produk.nama}{banyak ? ` — ${unit.satuan}` : ""}</span>
                            <span className="ml-2 text-gray-500">{produk.kode_sku} · stok {formatJumlah(stokKeSatuan(Number(produk.stok), unit.konversi))} {unit.satuan}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {item && units.length > 1 ? (
                    <select
                      value={row.satuan}
                      onChange={(e) => {
                        const unit = units.find((pilihanUnit) => pilihanUnit.satuan === e.target.value) ?? units[0];
                        setBaris((sekarang) => sekarang.map((itemBaris) => itemBaris.kunci === row.kunci
                          ? {
                              ...itemBaris,
                              satuan: unit.satuan,
                              konversi: String(unit.konversi),
                              cari: labelBarang(item, unit.satuan, true),
                            }
                          : itemBaris));
                      }}
                      className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      {units.map((unit) => (
                        <option key={unit.satuan} value={unit.satuan}>
                          {unit.satuan} · {formatJumlah(stokKeSatuan(Number(item.stok), unit.konversi))}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="self-center text-sm text-gray-600">{row.satuan}</p>
                  )}
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={row.qty}
                    onChange={(e) => setBaris((sekarang) => sekarang.map((itemBaris) => itemBaris.kunci === row.kunci ? { ...itemBaris, qty: e.target.value } : itemBaris))}
                    placeholder={row.satuan ? `Qty ${row.satuan}` : "Qty"}
                    className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                  <p className="self-center text-sm text-gray-700">{item ? formatRp(rupiah) : ""}</p>
                  <button
                    type="button"
                    onClick={() => setBaris((sekarang) => sekarang.length === 1 ? [barisKosong()] : sekarang.filter((itemBaris) => itemBaris.kunci !== row.kunci))}
                    className="text-sm text-gray-500 hover:underline"
                  >
                    Hapus
                  </button>
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => setBaris((sekarang) => [...sekarang, barisKosong()])} className="mt-3 text-sm font-medium text-orange-700 hover:underline">
            Tambah barang
          </button>
          <div className="mt-4 flex gap-2">
            <button disabled={menyimpan} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50">
              {menyimpan ? "Menyimpan..." : "Simpan"}
            </button>
            <button type="button" onClick={() => { setJenis(null); setUbahId(""); }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-800">
              Batal
            </button>
          </div>
        </form>
      )}

      <input
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        placeholder="Cari stok: nama atau SKU"
        className="mb-2 w-full max-w-sm rounded-lg border border-gray-300 px-3 py-2 text-sm"
      />
      <TombolSaringTanda nilai={saring} onUbah={setSaring} jumlah={jumlahSaring} />
      {saring && jejak == null && (
        <p className="mb-3 text-sm text-gray-500">Membaca riwayat transaksi semua bahan...</p>
      )}

      {memuat ? (
        <p className="text-sm text-gray-500">Memuat...</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Nama</th>
                <th className="px-4 py-3">Satuan</th>
                <th className="px-4 py-3 text-right">Stok</th>
                {lihatBeli && <th className="px-4 py-3 text-right">Harga beli</th>}
                {lihatBeli && <th className="px-4 py-3 text-right">Nilai beli</th>}
                <th className="px-4 py-3 text-right">Harga jual</th>
                <th className="px-4 py-3 text-right">Nilai jual</th>
              </tr>
            </thead>
            <tbody>
              {(saring ? tampil : tampil.slice(0, 200)).map((item) => {
                const units = daftarSatuan(item);
                const banyak = units.length > 1;
                const tanda = tandaBarang(item, jejak);
                return (
                  <tr key={item.id} className={`border-t border-gray-100 ${tanda.belumKeluar ? "bg-red-50" : tanda.referensi ? "bg-amber-50" : ""}`}>
                    <td className="px-4 py-3 text-gray-700">{item.kode_sku ?? "-"}</td>
                    <td className="px-4 py-3 font-medium text-gray-900">
                      <span className="inline-flex flex-wrap items-center">
                        <button type="button" onClick={() => setKartu(item)} className="text-left text-merek-biru-tua hover:underline">
                          {item.nama}
                        </button>
                        <LencanaBarang
                          referensi={tanda.referensi}
                          belumKeluar={tanda.belumKeluar}
                          onSaring={(jenis) => setSaring((sekarang) => sekarang === jenis ? null : jenis)}
                        />
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {banyak ? (
                        <div className="flex flex-col items-start gap-1">
                          {units.map((unit) => (
                            bolehCatat ? (
                              <button
                                key={unit.satuan}
                                type="button"
                                onClick={() => bukaBarang(item, unit.satuan)}
                                className="h-6 text-left leading-6 text-merek-biru-tua hover:underline"
                              >
                                {unit.satuan}
                              </button>
                            ) : (
                              <span key={unit.satuan} className="h-6 leading-6">{unit.satuan}</span>
                            )
                          ))}
                        </div>
                      ) : (
                        units[0]?.satuan || namaSatuan(item.satuan) || "-"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {banyak ? (
                        <div className="flex flex-col gap-1">
                          {units.map((unit) => (
                            <span key={unit.satuan} className="h-6 leading-6">{formatJumlah(stokKeSatuan(Number(item.stok), unit.konversi))}</span>
                          ))}
                        </div>
                      ) : (
                        Number(item.stok)
                      )}
                    </td>
                    {lihatBeli && (
                      <td className="px-4 py-3 text-right">
                        {banyak ? (
                          <div className="flex flex-col gap-1">
                            {units.map((unit) => (
                              <span key={unit.satuan} className="h-6 leading-6">{formatRp(Number(item.harga_beli) * unit.konversi)}</span>
                            ))}
                          </div>
                        ) : (
                          formatRp(Number(item.harga_beli))
                        )}
                      </td>
                    )}
                    {lihatBeli && (
                      <td className="px-4 py-3 text-right align-middle">{formatRp(Number(item.stok) * Number(item.harga_beli))}</td>
                    )}
                    <td className="px-4 py-3 text-right">
                      {banyak ? (
                        <div className="flex flex-col gap-1">
                          {units.map((unit) => (
                            <span key={unit.satuan} className="h-6 leading-6">{formatRp(hargaJualUnit(item, unit))}</span>
                          ))}
                        </div>
                      ) : (
                        formatRp(hargaJualUnit(item, units[0] ?? satuanDasar(item)))
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-middle">{formatRp(nilaiJualBarang(item))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!memuat && !saring && tampil.length > 200 && (
        <p className="mt-2 text-sm text-gray-500">Menampilkan 200 dari {tampil.length} barang. Persempit pencarian untuk melihat yang lain. Nilai di atas tetap menghitung semua stok.</p>
      )}

      <h2 className="mb-3 mt-8 font-semibold text-gray-800">Riwayat penyesuaian</h2>
      {nota.length === 0 ? (
        <p className="text-sm text-gray-500">Belum ada item masuk atau item keluar.</p>
      ) : (
        <div className="max-w-3xl space-y-3">
          {nota.map((item) => {
            const rinci = daftarItem(item.penyesuaian_stok_item);
            const nilaiBaris = (baris: ItemNota) => {
              if (lihatBeli) return Number(baris.nilai);
              const itemBarang = barang.find((row) => row.id === baris.produk_id);
              return itemBarang ? Number(baris.qty) * hargaJualUnit(itemBarang, satuanDasar(itemBarang)) : 0;
            };
            const total = rinci.reduce((s, baris) => s + nilaiBaris(baris), 0);
            return (
              <section
                key={item.id}
                role={bolehCatat ? "button" : undefined}
                tabIndex={bolehCatat ? 0 : undefined}
                onClick={bolehCatat ? () => bukaUbah(item) : undefined}
                onKeyDown={bolehCatat ? (e) => { if (e.key === "Enter") bukaUbah(item); } : undefined}
                className={`rounded-xl border border-gray-200 bg-white p-4 ${bolehCatat ? "cursor-pointer hover:bg-gray-50" : ""}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-gray-900">{item.nomor}</p>
                  <p className="text-sm text-gray-600">{item.tanggal} · {item.jenis === "masuk" ? "Item masuk" : "Item keluar"}</p>
                </div>
                {item.keterangan && <p className="mt-1 text-sm text-gray-700">{item.keterangan}</p>}
                <ul className="mt-2 space-y-1 text-sm text-gray-800">
                  {rinci.map((baris, index) => {
                    const itemBarang = barang.find((row) => row.id === baris.produk_id);
                    const unit = itemBarang ? satuanDasar(itemBarang) : null;
                    const qtyTampil = unit ? stokKeSatuan(Number(baris.qty), unit.konversi) : Number(baris.qty);
                    return (
                      <li key={`${item.id}-${index}`}>
                        {namaProduk(baris.produk)} · {formatJumlah(qtyTampil)}{unit?.satuan ? ` ${unit.satuan}` : ""} · {formatRp(nilaiBaris(baris))}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-sm font-semibold text-gray-900">{lihatBeli ? (item.jenis === "masuk" ? "Nilai masuk" : "Nilai keluar") : (item.jenis === "masuk" ? "Nilai jual masuk" : "Nilai jual keluar")} {formatRp(total)}</p>
              </section>
            );
          })}
        </div>
      )}
      {kartu && (
        <KartuStok
          barang={{
            id: kartu.id,
            nama: kartu.nama,
            kode_sku: kartu.kode_sku,
            stok: Number(kartu.stok),
            satuan: satuanDasar(kartu).satuan || namaSatuan(kartu.satuan) || undefined,
          }}
          bolehCatat={bolehCatat}
          onTutup={() => setKartu(null)}
          onMasuk={() => {
            const target = kartu;
            setKartu(null);
            bukaBarang(target);
            setArah("masuk");
          }}
          onKeluar={() => {
            const target = kartu;
            setKartu(null);
            bukaBarang(target);
            setArah("keluar");
          }}
        />
      )}
      {bolehCatat && pilihan && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={() => setPilihan(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void simpanPopup();
            }}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg"
          >
            <p className="text-lg font-semibold text-gray-900">{pilihan.nama}</p>
            <p className="mt-1 text-sm text-gray-500">
              {pilihan.kode_sku || "Tanpa SKU"} · {satuanPilihan.length > 0
                ? satuanPilihan.map((unit) => `${formatJumlah(stokKeSatuan(stokSekarang, unit.konversi))} ${unit.satuan}`).join(" · ")
                : `stok ${stokSekarang}`} · {formatRp(lihatBeli ? Number(pilihan.harga_beli) * unitPopup.konversi : hargaJualUnit(pilihan, unitPopup))}/{unitPopup.satuan || "satuan"}
            </p>
            {satuanPilihan.length > 1 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {satuanPilihan.map((unit) => (
                  <button
                    key={unit.satuan}
                    type="button"
                    onClick={() => setSatuanPopup(unit.satuan)}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${unit.satuan === unitPopup.satuan ? "bg-orange-600 text-white" : "border border-gray-300 text-gray-800"}`}
                  >
                    {unit.satuan}
                    <span className="mt-0.5 block text-xs font-normal opacity-80">
                      stok {formatJumlah(stokKeSatuan(stokSekarang, unit.konversi))}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setArah("masuk")}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${arah === "masuk" ? "bg-orange-600 text-white" : "border border-gray-300 text-gray-800"}`}
              >
                Item masuk
              </button>
              <button
                type="button"
                onClick={() => setArah("keluar")}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${arah === "keluar" ? "bg-orange-600 text-white" : "border border-gray-300 text-gray-800"}`}
              >
                Item keluar
              </button>
            </div>
            <label className="mt-4 block text-sm text-gray-700">
              Jumlah {unitPopup.satuan}
              <input
                type="number"
                min="0"
                step="any"
                value={qtyPopup}
                onChange={(e) => setQtyPopup(e.target.value)}
                autoFocus
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
              />
            </label>
            {unitPopup.konversi !== 1 && qtyStok > 0 && (
              <p className="mt-1 text-xs text-gray-500">
                {formatJumlah(qtyAngka)} {unitPopup.satuan} = {formatJumlah(qtyStok)} {satuanDasar(pilihan).satuan} stok
              </p>
            )}
            <div className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
              <p>Stok sekarang {formatJumlah(stokSekarangSatuan)} {unitPopup.satuan}</p>
              <p className={stokSesudah < 0 ? "font-semibold text-red-600" : "font-semibold"}>
                Stok sesudah {arah === "masuk" ? "masuk" : "keluar"} {formatJumlah(Number.isFinite(qtyAngka) ? stokSesudahSatuan : stokSekarangSatuan)} {unitPopup.satuan}
              </p>
              <p>{lihatBeli ? "Nilai perubahan" : "Nilai jual"} {formatRp(qtyStok * (lihatBeli ? Number(pilihan.harga_beli) : hargaJualUnit(pilihan, satuanDasar(pilihan))))}</p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-gray-700">
                Tanggal
                <input type="date" value={tanggalPopup} onChange={(e) => setTanggalPopup(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
              <label className="text-sm text-gray-700">
                Keterangan
                <input value={ketPopup} onChange={(e) => setKetPopup(e.target.value)} placeholder="Cek fisik" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
            </div>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button disabled={menyimpan} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50">
                {menyimpan ? "Menyimpan..." : "Simpan"}
              </button>
              <button type="button" onClick={() => setPilihan(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-800">
                Batal
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
