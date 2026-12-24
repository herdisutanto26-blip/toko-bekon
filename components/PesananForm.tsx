"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LembarCetak } from "@/components/Cetak";
import InputUang from "@/components/InputUang";
import KartuStok from "@/components/KartuStok";
import { db, hashPin, rpc, semua } from "@/lib/api";
import {
  formatFrekuensi,
  muatFrekuensiKeluar,
  muatRingkasHargaBeli,
  saranHargaJual,
  type FrekuensiKeluar,
  type RingkasHargaBeli,
} from "@/lib/frekuensi-keluar";
import { kompresFoto, urlFoto, type FotoLampiran } from "@/lib/foto";
import { angkaUang, formatRp, pesanError, todayIso } from "@/lib/format";
import { bolehUbahMaster, useAuth } from "@/lib/auth";
import type { KategoriProduk, Satuan } from "@/lib/types";
import ProdukModal from "@/app/(toko)/produk/ProdukModal";

type Kemasan = { id?: string; satuan: string; harga_jual: number; konversi: number | null };
type ProdukRingkas = {
  id: string;
  nama: string;
  kode_sku: string | null;
  harga_jual: number;
  harga_beli: number;
  stok: number;
  satuan: { nama: string } | null;
  kemasan: Kemasan[] | null;
  kategori: { nama: string } | null;
};
type BarisRevisi = {
  kemasanId: string | null;
  satuan: string;
  konversi: number;
  dasar: boolean;
  hargaLama: number;
  hargaBaru: string;
};
type RevisiJual = {
  produkId: string;
  nama: string;
  satuanStok: string;
  satuanPesanan: string;
  baris: BarisRevisi[];
  saran: number | null;
  lantai: number | null;
  atap: number | null;
};
type Pilihan = {
  id: string;
  nama: string;
  kode_sku: string | null;
  satuan: string;
  konversi: number;
  hargaJual: number;
  hargaBeli: number;
  stok: number;
};
type Baris = { key: string; produk_id: string; satuan: string; konversi: string; qty: string; harga: string; stokProgram: string; stokFisik: string };
type Persetujuan = "belum" | "diajukan" | "disetujui";
type CaraPesanan = "" | "tunai" | "transfer" | "tempo";
type BayarStatus = "belum" | "diajukan" | "lunas";
type FotoBaris = FotoLampiran & { produkId: string; tampil: string };

const REKENING = [
  { kode: "1-1120", nama: "Bank BCA" },
  { kode: "1-1130", nama: "Bank BSI" },
];

function fotoSiap(item: FotoLampiran & { produkId: string }): FotoBaris {
  return { ...item, tampil: urlFoto(item.isi) };
}

function barisKosong(key: string): Baris {
  return { key, produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "", stokProgram: "", stokFisik: "" };
}

function muatProdukRingkas() {
  return semua<ProdukRingkas>((dari, sampai) =>
    db()
      .from("produk")
      .select("id,nama,kode_sku,harga_jual,harga_beli,stok,satuan(nama),kategori:kategori_id(nama),kemasan:produk_kemasan(id,satuan,harga_jual,konversi)")
      .eq("aktif", true)
      .order("nama")
      .range(dari, sampai)
  );
}

function teksAngka(nilai: number) {
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(nilai);
}

/** Markup harga jual terhadap harga beli, mis. +47,1%. */
function teksMargin(rasio: number | null) {
  if (rasio == null || !Number.isFinite(rasio)) return null;
  const teks = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(rasio * 100);
  return `${teks}%`;
}

function kelasMargin(rasio: number | null, min: number, max: number) {
  if (rasio == null || rasio < min) return "text-red-700";
  if (rasio > max) return "text-amber-800";
  return "text-emerald-800";
}

function teksKonversi(satuan: string, konversi: number, satuanStok: string) {
  const stok = satuanStok || "satuan stok";
  const nama = satuan || "satuan";
  const konv = konversi > 0 ? konversi : 1;
  const angka = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 4 });
  if (nama.toLowerCase() === stok.toLowerCase() && Math.abs(konv - 1) < 0.000001) {
    return `1 ${nama} = 1 stok gudang`;
  }
  return `1 ${nama} = ${angka.format(konv)} ${stok} · 1 ${stok} = ${angka.format(1 / konv)} ${nama}`;
}

function hargaIkutKonversi(sumber: BarisRevisi, target: BarisRevisi) {
  const harga = angkaUang(sumber.hargaBaru);
  if (!(harga > 0) || !(sumber.konversi > 0) || !(target.konversi > 0)) return null;
  return Math.round((harga / sumber.konversi) * target.konversi);
}

function kemasanDasar(k: Kemasan, satuanStok: string) {
  const konv = k.konversi == null || Number(k.konversi) === 0 ? 1 : Number(k.konversi);
  return satuanStok !== "" && k.satuan.toLowerCase() === satuanStok.toLowerCase() && Math.abs(konv - 1) < 0.000001;
}

function samaStok(a: number, b: number) {
  return Math.round(a * 100) === Math.round(b * 100);
}

const kolomBeli = "sm:grid-cols-[minmax(0,1fr)_4.75rem_7.25rem_4.75rem_4.75rem_1.75rem]";
type Pihak = {
  id: string;
  nama: string;
  telepon?: string | null;
  alamat?: string | null;
  cp?: string | null;
  keterangan?: string | null;
};

function isiSupplier(nilai?: string | null) {
  return Boolean(nilai && nilai.trim());
}

function supplierLengkap(p: Pihak | null | undefined) {
  if (!p) return false;
  return isiSupplier(p.nama) && isiSupplier(p.cp) && isiSupplier(p.telepon) && isiSupplier(p.alamat);
}

function kurangSupplier(p: Pihak | null | undefined) {
  if (!p) return ["nama", "CP", "telepon", "alamat"];
  const kurang: string[] = [];
  if (!isiSupplier(p.nama)) kurang.push("nama");
  if (!isiSupplier(p.cp)) kurang.push("CP");
  if (!isiSupplier(p.telepon)) kurang.push("telepon");
  if (!isiSupplier(p.alamat)) kurang.push("alamat");
  return kurang;
}

function daftarPilihan(item: ProdukRingkas): Pilihan[] {
  const kemasan = [...(item.kemasan ?? [])].sort((a, b) => {
    const ka = Number(a.konversi) > 0 ? Number(a.konversi) : 0;
    const kb = Number(b.konversi) > 0 ? Number(b.konversi) : 0;
    return kb - ka || a.satuan.localeCompare(b.satuan, "id");
  });
  const sumber = kemasan.length > 0
    ? kemasan.map((k) => {
        const konversi = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
        return { satuan: k.satuan, konversi, hargaJual: Number(k.harga_jual), hargaBeli: Number(item.harga_beli) * konversi };
      })
    : [{ satuan: item.satuan?.nama ?? "", konversi: 1, hargaJual: Number(item.harga_jual), hargaBeli: Number(item.harga_beli) }];
  return sumber.map((k) => ({
    id: item.id,
    nama: item.nama,
    kode_sku: item.kode_sku,
    satuan: k.satuan,
    konversi: k.konversi,
    hargaJual: k.hargaJual,
    hargaBeli: k.hargaBeli,
    stok: item.stok,
  }));
}

function labelPilihan(pilihan: Pilihan) {
  return pilihan.satuan ? `${pilihan.nama} — ${pilihan.satuan}` : pilihan.nama;
}

function CariBarang({
  produk,
  produkId,
  satuan,
  onPilih,
  onTambah,
  kunci = false,
  className = "col-span-6",
}: {
  produk: ProdukRingkas[];
  produkId: string;
  satuan: string;
  onPilih: (pilihan: Pilihan | null) => void;
  onTambah?: (nama: string) => void;
  kunci?: boolean;
  className?: string;
}) {
  const terpilih = useMemo(() => {
    for (const item of produk) {
      if (item.id !== produkId) continue;
      const semuaPilihan = daftarPilihan(item);
      return semuaPilihan.find((p) => p.satuan === satuan) ?? semuaPilihan[0] ?? null;
    }
    return null;
  }, [produk, produkId, satuan]);
  const inputRef = useRef<HTMLInputElement>(null);
  const [teks, setTeks] = useState("");
  const [buka, setBuka] = useState(false);
  const [aktif, setAktif] = useState(0);
  const [kotak, setKotak] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const kata = teks.trim().toLowerCase();
  const hasil = useMemo(() => {
    if (kata.length < 1) return [];
    const baris: Pilihan[] = [];
    for (const item of produk) {
      const nama = `${item.nama} ${item.kode_sku ?? ""}`.toLowerCase();
      const unit = daftarPilihan(item);
      if (nama.includes(kata)) baris.push(...unit);
      else baris.push(...unit.filter((p) => p.satuan.toLowerCase().includes(kata)));
      if (baris.length >= 24) break;
    }
    return baris.slice(0, 24);
  }, [produk, kata]);
  const namaSudahAda = kata.length > 0 && produk.some((item) => item.nama.trim().toLowerCase() === kata);
  const bolehTambah = Boolean(onTambah) && !kunci && kata.length >= 2 && !namaSudahAda;

  function pilih(pilihan: Pilihan) {
    onPilih(pilihan);
    setTeks(labelPilihan(pilihan));
    setBuka(false);
  }

  function tambahBaru() {
    if (!onTambah || !bolehTambah) return;
    const nama = teks.trim();
    setBuka(false);
    onTambah(nama);
  }

  useLayoutEffect(() => {
    if (!buka) return;
    function ukur() {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const ruangBawah = window.innerHeight - r.bottom;
      const bukaKeAtas = ruangBawah < 220 && r.top > ruangBawah;
      setKotak(bukaKeAtas
        ? { bottom: window.innerHeight - r.top + 4, left: r.left, width: r.width }
        : { top: r.bottom + 4, left: r.left, width: r.width });
    }
    ukur();
    window.addEventListener("scroll", ukur, true);
    window.addEventListener("resize", ukur);
    return () => {
      window.removeEventListener("scroll", ukur, true);
      window.removeEventListener("resize", ukur);
    };
  }, [buka, teks, hasil.length]);

  const menu = buka && kotak ? createPortal(
    <div
      style={{ top: kotak.top, bottom: kotak.bottom, left: kotak.left, width: kotak.width }}
      className="fixed z-[70] flex max-h-72 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg"
    >
      <div className="overflow-auto">
        {kata.length < 1 ? (
          <p className="px-3 py-2 text-xs text-gray-500">Ketik untuk menyaring barang.</p>
        ) : hasil.length === 0 ? (
          <p className="px-3 py-2 text-xs text-gray-500">Tidak ada barang dengan kata itu.</p>
        ) : (
          hasil.map((pilihan, i) => (
            <button
              key={`${pilihan.id}:${pilihan.satuan}`}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAktif(i)}
              onClick={() => pilih(pilihan)}
              className={`block w-full px-3 py-2 text-left text-sm ${i === aktif ? "bg-orange-50" : "hover:bg-gray-50"}`}
            >
              {labelPilihan(pilihan)}
            </button>
          ))
        )}
      </div>
      {bolehTambah && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={tambahBaru}
          className="shrink-0 border-t border-orange-100 bg-orange-50 px-3 py-2 text-left text-sm font-medium text-orange-800 hover:bg-orange-100"
        >
          + Tambah bahan baru: {teks.trim()}
        </button>
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className={className}>
      <input
        ref={inputRef}
        value={buka || !terpilih ? teks : labelPilihan(terpilih)}
        readOnly={kunci}
        onChange={(e) => {
          if (kunci) return;
          setTeks(e.target.value);
          setBuka(true);
          setAktif(0);
          if (produkId) onPilih(null);
        }}
        onFocus={(e) => {
          if (kunci) return;
          setTeks(terpilih ? labelPilihan(terpilih) : teks);
          setBuka(true);
          e.currentTarget.select();
        }}
        onBlur={() => window.setTimeout(() => setBuka(false), 120)}
        onKeyDown={(e) => {
          if (kunci) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setBuka(true);
            setAktif((i) => Math.min(i + 1, Math.max(hasil.length - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAktif((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && buka && hasil[aktif]) {
            e.preventDefault();
            pilih(hasil[aktif]);
          } else if (e.key === "Enter" && buka && bolehTambah && hasil.length === 0) {
            e.preventDefault();
            tambahBaru();
          } else if (e.key === "Escape") setBuka(false);
        }}
        placeholder="Ketik nama atau SKU barang"
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
      />
      {menu}
    </div>
  );
}

function CariNama({
  daftar,
  nilai,
  onPilih,
  onTambah,
  kunci = false,
}: {
  daftar: Pihak[];
  nilai: string;
  onPilih: (id: string) => void;
  onTambah?: (namaAwal?: string) => void;
  kunci?: boolean;
}) {
  const terpilih = daftar.find((p) => p.id === nilai) ?? null;
  const inputRef = useRef<HTMLInputElement>(null);
  const [teks, setTeks] = useState("");
  const [buka, setBuka] = useState(false);
  const [aktif, setAktif] = useState(0);
  const [kotak, setKotak] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const kata = teks.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hasil = useMemo(() => {
    const bagian = teks.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (bagian.length === 0) return [];
    return daftar
      .filter((p) => {
        const nama = p.nama.toLowerCase();
        return bagian.every((kataBagian) => nama.includes(kataBagian));
      })
      .slice(0, 20);
  }, [daftar, teks]);
  const jumlah = hasil.length;

  function pilih(id: string, nama: string) {
    onPilih(id);
    setTeks(nama);
    setBuka(false);
  }

  useLayoutEffect(() => {
    if (!buka) return;
    function ukur() {
      const el = inputRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const ruangBawah = window.innerHeight - r.bottom;
      const bukaKeAtas = ruangBawah < 220 && r.top > ruangBawah;
      setKotak(bukaKeAtas
        ? { bottom: window.innerHeight - r.top + 4, left: r.left, width: r.width }
        : { top: r.bottom + 4, left: r.left, width: r.width });
    }
    ukur();
    window.addEventListener("scroll", ukur, true);
    window.addEventListener("resize", ukur);
    return () => {
      window.removeEventListener("scroll", ukur, true);
      window.removeEventListener("resize", ukur);
    };
  }, [buka, teks, hasil.length]);

  const menu = buka && kotak ? createPortal(
    <div
      style={{ top: kotak.top, bottom: kotak.bottom, left: kotak.left, width: kotak.width }}
      className="fixed z-[70] max-h-60 overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg"
    >
      {kata.length < 1 ? (
        <p className="px-3 py-2 text-xs text-gray-500">Ketik untuk menyaring nama.</p>
      ) : hasil.length === 0 ? (
        <div className="px-3 py-2">
          <p className="text-xs text-gray-500">Tidak ada nama dengan kata itu.</p>
          {onTambah && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setBuka(false); onTambah(teks.trim()); }}
              className="mt-1 block w-full rounded-lg bg-orange-50 px-2 py-1.5 text-left text-sm font-medium text-orange-800 hover:bg-orange-100"
            >
              + Tambah supplier “{teks.trim()}”
            </button>
          )}
        </div>
      ) : (
        hasil.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setAktif(i)}
            onClick={() => pilih(p.id, p.nama)}
            className={`block w-full px-3 py-2 text-left text-sm ${i === aktif ? "bg-orange-50" : "hover:bg-gray-50"}`}
          >
            {p.nama}
          </button>
        ))
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative mt-1">
      <input
        ref={inputRef}
        value={buka || !terpilih ? teks : terpilih.nama}
        readOnly={kunci}
        onChange={(e) => {
          if (kunci) return;
          setTeks(e.target.value);
          setBuka(true);
          setAktif(0);
          if (nilai) onPilih("");
        }}
        onFocus={(e) => {
          if (kunci) return;
          setTeks(terpilih ? terpilih.nama : teks);
          setBuka(true);
          e.currentTarget.select();
        }}
        onBlur={() => window.setTimeout(() => setBuka(false), 120)}
        onKeyDown={(e) => {
          if (kunci) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setBuka(true);
            setAktif((i) => Math.min(i + 1, Math.max(jumlah - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAktif((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && buka && hasil[aktif]) {
            e.preventDefault();
            pilih(hasil[aktif].id, hasil[aktif].nama);
          } else if (e.key === "Escape") setBuka(false);
        }}
        placeholder="Ketik nama supplier"
        className="w-full border border-gray-300 rounded-lg px-3 py-2"
      />
      {menu}
    </div>
  );
}

export default function PesananForm({
  pesananId,
  beli = false,
  onBatal,
  onTersimpan,
}: {
  pesananId?: string;
  beli?: boolean;
  onBatal: () => void;
  onTersimpan: (hasil: { nomor: string; penjualanId?: string; pembelianId?: string; persetujuan?: Persetujuan; dihapus?: boolean; mintaStok?: boolean; tetapBuka?: boolean; masukDiajukan?: boolean; mintaKembali?: boolean; batalMintaKembali?: boolean; tolakMintaKembali?: boolean }) => void;
}) {
  const { user } = useAuth();
  const [produk, setProduk] = useState<ProdukRingkas[]>([]);
  const [kategoriProduk, setKategoriProduk] = useState<KategoriProduk[]>([]);
  const [satuanProduk, setSatuanProduk] = useState<Satuan[]>([]);
  const [tambahBahan, setTambahBahan] = useState<{ key: string; nama: string } | null>(null);
  const [pihak, setPihak] = useState<Pihak[]>([]);
  const [pihakId, setPihakId] = useState("");
  const [tanggal, setTanggal] = useState(todayIso());
  const [catatan, setCatatan] = useState("");
  const [baris, setBaris] = useState<Baris[]>([barisKosong("1")]);
  const [idLokal, setIdLokal] = useState(pesananId);
  const [persetujuan, setPersetujuan] = useState<Persetujuan>("belum");
  const [diajukanOleh, setDiajukanOleh] = useState("");
  const [disetujuiOleh, setDisetujuiOleh] = useState("");
  const [nomor, setNomor] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [tambahSupplier, setTambahSupplier] = useState(false);
  const [editSupplierId, setEditSupplierId] = useState<string | null>(null);
  const [namaSupplier, setNamaSupplier] = useState("");
  const [cpSupplier, setCpSupplier] = useState("");
  const [teleponSupplier, setTeleponSupplier] = useState("");
  const [alamatSupplier, setAlamatSupplier] = useState("");
  const [ketSupplier, setKetSupplier] = useState("");
  const [errorSupplier, setErrorSupplier] = useState("");
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [siap, setSiap] = useState(!pesananId);
  const [menuCetak, setMenuCetak] = useState(false);
  const [mintaPin, setMintaPin] = useState(false);
  const [pin, setPin] = useState("");
  const [foto, setFoto] = useState<FotoBaris[]>([]);
  const [fotoTerima, setFotoTerima] = useState<FotoBaris[]>([]);
  const [nota, setNota] = useState<FotoBaris[]>([]);
  const [buktiBayar, setBuktiBayar] = useState<FotoBaris[]>([]);
  const [cara, setCara] = useState<CaraPesanan>("");
  const [rekening, setRekening] = useState("1-1120");
  const [tempo, setTempo] = useState("");
  const [bayarStatus, setBayarStatus] = useState<BayarStatus>("belum");
  const [masukStatus, setMasukStatus] = useState<"belum" | "diajukan">("belum");
  const [lihatFoto, setLihatFoto] = useState<string | null>(null);
  const [menungguProduk, setMenungguProduk] = useState<string[]>([]);
  const [tolakProduk, setTolakProduk] = useState<Record<string, string>>({});
  const [info, setInfo] = useState("");
  const [ketStok, setKetStok] = useState<Record<string, string>>({});
  const [alasanKembali, setAlasanKembali] = useState("");
  const [kembaliStatus, setKembaliStatus] = useState<"belum" | "diajukan">("belum");
  const [alasanMintaKembali, setAlasanMintaKembali] = useState("");
  const [dimintaKembaliOleh, setDimintaKembaliOleh] = useState("");
  const [alasanTolakKembali, setAlasanTolakKembali] = useState("");
  const [mintaAlasanKembali, setMintaAlasanKembali] = useState(false);
  const [jenisAlasanKembali, setJenisAlasanKembali] = useState<"kembalikan" | "minta" | "tolak">("kembalikan");
  const [teksAlasanKembali, setTeksAlasanKembali] = useState("");
  const [errorAlasanKembali, setErrorAlasanKembali] = useState("");
  const [frekuensi, setFrekuensi] = useState<Record<string, FrekuensiKeluar>>({});
  const [hargaBeli, setHargaBeli] = useState<Record<string, RingkasHargaBeli>>({});
  const [memuatFrekuensi, setMemuatFrekuensi] = useState(false);
  const [kartuProdukId, setKartuProdukId] = useState<string | null>(null);
  const [revisiJual, setRevisiJual] = useState<RevisiJual | null>(null);
  const [menyimpanJual, setMenyimpanJual] = useState(false);
  const [errorRevisiJual, setErrorRevisiJual] = useState("");
  const [centangPindah, setCentangPindah] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const selesai = () => { delete document.body.dataset.cetak; };
    window.addEventListener("afterprint", selesai);
    return () => {
      window.removeEventListener("afterprint", selesai);
      delete document.body.dataset.cetak;
    };
  }, []);

  useEffect(() => {
    void muatProdukRingkas().then(setProduk);
    void db().from("kategori_produk").select("id,nama,keterangan,created_at").order("nama").then(({ data }) => {
      setKategoriProduk((data ?? []) as KategoriProduk[]);
    });
    void db().from("satuan").select("id,nama").order("nama").then(({ data }) => {
      setSatuanProduk((data ?? []) as Satuan[]);
    });
    void (async () => {
      if (!beli) {
        setPihak(await semua<Pihak>((dari, sampai) =>
          db().from("pelanggan").select("id,nama,telepon,alamat").eq("aktif", true).order("nama").range(dari, sampai)
        ));
        return;
      }
      try {
        setPihak(await semua<Pihak>((dari, sampai) =>
          db().from("supplier").select("id,nama,telepon,alamat,cp,keterangan").eq("aktif", true).order("nama").range(dari, sampai)
        ));
      } catch (err) {
        const pesan = err instanceof Error ? err.message : "";
        if (/cp|keterangan/i.test(pesan)) {
          setPihak(await semua<Pihak>((dari, sampai) =>
            db().from("supplier").select("id,nama,telepon,alamat").eq("aktif", true).order("nama").range(dari, sampai)
          ));
        } else {
          setError(pesanError(pesan || "Gagal memuat supplier"));
        }
      }
    })();
  }, [beli]);

  useEffect(() => {
    if (!pesananId) return;
    let batal = false;
    setSiap(false);
    const kolomBeli = "nomor_pb,tanggal,supplier_id,catatan,persetujuan,diajukan_oleh,disetujui_oleh,cara_bayar,jatuh_tempo,akun_kas,bayar_status,masuk_status,diajukan_masuk_oleh,alasan_kembali,kembali_status,alasan_minta_kembali,diminta_kembali_oleh,alasan_tolak_kembali,pesanan_pembelian_item(produk_id,qty,satuan,konversi,harga_satuan,stok_program,stok_fisik)";
    const kolomBeliTanpaKembali = "nomor_pb,tanggal,supplier_id,catatan,persetujuan,diajukan_oleh,disetujui_oleh,cara_bayar,jatuh_tempo,akun_kas,bayar_status,masuk_status,diajukan_masuk_oleh,alasan_kembali,pesanan_pembelian_item(produk_id,qty,satuan,konversi,harga_satuan,stok_program,stok_fisik)";
    const kolomBeliTanpaMasuk = "nomor_pb,tanggal,supplier_id,catatan,persetujuan,diajukan_oleh,disetujui_oleh,cara_bayar,jatuh_tempo,akun_kas,bayar_status,alasan_kembali,pesanan_pembelian_item(produk_id,qty,satuan,konversi,harga_satuan,stok_program,stok_fisik)";
    const kolomBeliTanpaAlasan = "nomor_pb,tanggal,supplier_id,catatan,persetujuan,diajukan_oleh,disetujui_oleh,cara_bayar,jatuh_tempo,akun_kas,bayar_status,pesanan_pembelian_item(produk_id,qty,satuan,konversi,harga_satuan,stok_program,stok_fisik)";
    const kolomBeliLama = "nomor_pb,tanggal,supplier_id,catatan,persetujuan,diajukan_oleh,disetujui_oleh,pesanan_pembelian_item(produk_id,qty,satuan,konversi,harga_satuan,stok_program,stok_fisik)";
    const kolomJual = "nomor_so,tanggal,pelanggan_id,catatan,pesanan_penjualan_item(produk_id,qty,satuan,konversi,harga_satuan)";
    void (async () => {
      let hasil = await db()
        .from(beli ? "pesanan_pembelian" : "pesanan_penjualan")
        .select(beli ? kolomBeli : kolomJual)
        .eq("id", pesananId)
        .maybeSingle();
      if (beli && hasil.error && /kembali_status|alasan_minta_kembali|diminta_kembali_oleh|alasan_tolak_kembali/i.test(hasil.error.message)) {
        hasil = await db().from("pesanan_pembelian").select(kolomBeliTanpaKembali).eq("id", pesananId).maybeSingle();
      }
      if (beli && hasil.error && /masuk_status|diajukan_masuk_oleh/i.test(hasil.error.message)) {
        hasil = await db().from("pesanan_pembelian").select(kolomBeliTanpaMasuk).eq("id", pesananId).maybeSingle();
      }
      if (beli && hasil.error && /alasan_kembali/i.test(hasil.error.message)) {
        hasil = await db().from("pesanan_pembelian").select(kolomBeliTanpaAlasan).eq("id", pesananId).maybeSingle();
      }
      if (beli && hasil.error && /cara_bayar|bayar_status|jatuh_tempo|akun_kas/i.test(hasil.error.message)) {
        setInfo("Metode bayar belum dipasang. Jalankan file supabase/pb-cara-bayar.sql di SQL Editor proyek bekon-pro.");
        hasil = await db().from("pesanan_pembelian").select(kolomBeliLama).eq("id", pesananId).maybeSingle();
      }
      if (batal) return;
      const { data, error: err } = hasil;
      if (err || !data) {
        setError(err ? pesanError(err.message) : "Pesanan tidak ditemukan");
        setSiap(true);
        return;
      }
      const row = data as unknown as {
        nomor_so?: string;
        nomor_pb?: string;
        tanggal: string;
        pelanggan_id?: string | null;
        supplier_id?: string | null;
        catatan: string | null;
        persetujuan?: Persetujuan | null;
        diajukan_oleh?: string | null;
        disetujui_oleh?: string | null;
        cara_bayar?: CaraPesanan | null;
        jatuh_tempo?: string | null;
        akun_kas?: string | null;
        bayar_status?: BayarStatus | null;
        masuk_status?: "belum" | "diajukan" | null;
        alasan_kembali?: string | null;
        kembali_status?: "belum" | "diajukan" | null;
        alasan_minta_kembali?: string | null;
        diminta_kembali_oleh?: string | null;
        alasan_tolak_kembali?: string | null;
        pesanan_penjualan_item?: { produk_id: string; qty: number; satuan: string | null; konversi: number | null; harga_satuan: number }[];
        pesanan_pembelian_item?: { produk_id: string; qty: number; satuan: string | null; konversi: number | null; harga_satuan: number; stok_program?: number | null; stok_fisik?: number | null }[];
      };
      const item = (beli ? row.pesanan_pembelian_item : row.pesanan_penjualan_item) ?? [];
      setNomor((beli ? row.nomor_pb : row.nomor_so) ?? "");
      setTanggal(row.tanggal);
      setPihakId((beli ? row.supplier_id : row.pelanggan_id) ?? "");
      setCatatan(row.catatan ?? "");
      setPersetujuan(beli && row.persetujuan ? row.persetujuan : "belum");
      setDiajukanOleh(row.diajukan_oleh ?? "");
      setDisetujuiOleh(row.disetujui_oleh ?? "");
      if (beli) {
        const caraTersimpan = row.cara_bayar === "tunai" || row.cara_bayar === "transfer" || row.cara_bayar === "tempo" ? row.cara_bayar : "";
        setCara(caraTersimpan);
        setTempo(row.jatuh_tempo ?? "");
        setRekening(row.akun_kas === "1-1130" ? "1-1130" : "1-1120");
        setBayarStatus(row.bayar_status === "diajukan" || row.bayar_status === "lunas" ? row.bayar_status : "belum");
        setMasukStatus(row.masuk_status === "diajukan" ? "diajukan" : "belum");
        setAlasanKembali((row.alasan_kembali ?? "").trim());
        setKembaliStatus(row.kembali_status === "diajukan" ? "diajukan" : "belum");
        setAlasanMintaKembali((row.alasan_minta_kembali ?? "").trim());
        setDimintaKembaliOleh((row.diminta_kembali_oleh ?? "").trim());
        setAlasanTolakKembali((row.alasan_tolak_kembali ?? "").trim());
      }
        setBaris(item.length > 0 ? item.map((barisItem, i) => ({
          key: `awal-${i}`,
          produk_id: barisItem.produk_id,
          satuan: barisItem.satuan ?? "",
          konversi: String(Number(barisItem.konversi) > 0 ? barisItem.konversi : 1),
          qty: String(barisItem.qty),
          harga: String(angkaUang(barisItem.harga_satuan)),
          stokProgram: "stok_program" in barisItem && barisItem.stok_program != null ? String(barisItem.stok_program) : "",
          stokFisik: "stok_fisik" in barisItem && barisItem.stok_fisik != null ? String(barisItem.stok_fisik) : "",
        })) : [barisKosong("1")]);
        setSiap(true);
        if (!beli) return;
        void (async () => {
          let lampiran = await db().from("lampiran_pb").select("nama,isi,produk_id,jenis").eq("pesanan_id", pesananId);
          if (lampiran.error && /jenis/i.test(lampiran.error.message)) {
            const ulang = await db().from("lampiran_pb").select("nama,isi,produk_id").eq("pesanan_id", pesananId);
            lampiran = ulang as unknown as typeof lampiran;
          }
          if (batal || lampiran.error) return;
          const semuaFoto = (lampiran.data ?? []) as { nama: string | null; isi: string; produk_id: string | null; jenis?: string | null }[];
          const jadi = (item: { nama: string | null; isi: string; produk_id: string | null }, nama: string) => fotoSiap({
            nama: item.nama || nama,
            isi: item.isi,
            produkId: item.produk_id ?? "",
          });
          setFoto(semuaFoto.filter((item) => item.produk_id && (item.jenis == null || item.jenis === "stok")).map((item) => jadi(item, "foto.jpg")));
          setFotoTerima(semuaFoto.filter((item) => item.produk_id && item.jenis === "terima").map((item) => jadi(item, "terima.jpg")));
          setNota(semuaFoto.filter((item) => item.jenis === "nota").map((item) => jadi(item, "nota.jpg")));
          setBuktiBayar(semuaFoto.filter((item) => item.jenis === "bayar").map((item) => jadi(item, "bayar.jpg")));
        })();
        void (async () => {
          type BarisMinta = { produk_id: string; status?: string | null; alasan_tolak?: string | null };
          type MintaRingkas = {
            status: string;
            alasan_tolak?: string | null;
            permintaan_stok_item?: BarisMinta[] | BarisMinta | null;
          };
          let hasil = await db()
            .from("permintaan_stok")
            .select("status,alasan_tolak,permintaan_stok_item(produk_id,status,alasan_tolak)")
            .eq("pesanan_id", pesananId)
            .in("status", ["menunggu", "ditolak"])
            .order("created_at", { ascending: false });
          if (hasil.error && /status|alasan_tolak/i.test(hasil.error.message)) {
            const ulang = await db()
              .from("permintaan_stok")
              .select("status,alasan_tolak,permintaan_stok_item(produk_id)")
              .eq("pesanan_id", pesananId)
              .in("status", ["menunggu", "ditolak"])
              .order("created_at", { ascending: false });
            hasil = ulang as unknown as typeof hasil;
          }
          if (batal || hasil.error) return;
          const tunggu = new Set<string>();
          const tolak = new Map<string, string>();
          for (const item of (hasil.data ?? []) as MintaRingkas[]) {
            const barisMinta = item.permintaan_stok_item;
            const daftar = !barisMinta ? [] : Array.isArray(barisMinta) ? barisMinta : [barisMinta];
            for (const produk of daftar) {
              const statusBaris = produk.status ?? item.status;
              if (statusBaris === "menunggu") tunggu.add(produk.produk_id);
              else if (statusBaris === "ditolak" && !tolak.has(produk.produk_id)) tolak.set(produk.produk_id, (produk.alasan_tolak ?? item.alasan_tolak ?? "").trim());
            }
          }
          for (const id of tunggu) tolak.delete(id);
          setMenungguProduk([...tunggu]);
          setTolakProduk(Object.fromEntries(tolak));
        })();
    })();
    return () => { batal = true; };
  }, [pesananId, beli]);

  const total = useMemo(
    () => baris.reduce((sum, b) => sum + Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga), 0),
    [baris]
  );

  const kepala = user?.peran === "admin";
  const terkunci = beli && persetujuan !== "belum" && !kepala;
  const lihatFrekuensi = beli && kepala;

  const idProdukFrekuensi = useMemo(() => {
    if (!lihatFrekuensi) return "";
    return [...new Set(baris.map((b) => b.produk_id).filter(Boolean))].sort().join(",");
  }, [lihatFrekuensi, baris]);

  useEffect(() => {
    if (!lihatFrekuensi || !idProdukFrekuensi) {
      setFrekuensi({});
      setHargaBeli({});
      setMemuatFrekuensi(false);
      return;
    }
    let batal = false;
    const ids = idProdukFrekuensi.split(",");
    setMemuatFrekuensi(true);
    Promise.all([muatFrekuensiKeluar(ids), muatRingkasHargaBeli(ids)])
      .then(([freq, harga]) => {
        if (!batal) {
          setFrekuensi(freq);
          setHargaBeli(harga);
        }
      })
      .catch(() => {
        if (!batal) {
          setFrekuensi({});
          setHargaBeli({});
        }
      })
      .finally(() => {
        if (!batal) setMemuatFrekuensi(false);
      });
    return () => { batal = true; };
  }, [lihatFrekuensi, idProdukFrekuensi]);
  const bolehSupplier = beli && !terkunci && !user?.latihan;

  function bukaTambahSupplier(namaAwal = "") {
    setEditSupplierId(null);
    setNamaSupplier(namaAwal);
    setCpSupplier("");
    setTeleponSupplier("");
    setAlamatSupplier("");
    setKetSupplier("");
    setErrorSupplier("");
    setTambahSupplier(true);
  }

  function bukaLengkapiSupplier(asal: Pihak) {
    setEditSupplierId(asal.id);
    setNamaSupplier(asal.nama ?? "");
    setCpSupplier(asal.cp ?? "");
    setTeleponSupplier(asal.telepon ?? "");
    setAlamatSupplier(asal.alamat ?? "");
    setKetSupplier(asal.keterangan ?? "");
    setErrorSupplier("");
    setTambahSupplier(true);
  }

  function pilihSupplier(id: string) {
    setPihakId(id);
    if (!id || !beli) return;
    const ketemu = pihak.find((p) => p.id === id);
    if (ketemu && !supplierLengkap(ketemu)) bukaLengkapiSupplier(ketemu);
  }

  function cekSupplierSiap() {
    if (!beli) return "";
    if (!pihakId) return "Pilih supplier";
    const ketemu = pihak.find((p) => p.id === pihakId);
    if (!ketemu) return "Pilih supplier";
    if (supplierLengkap(ketemu)) return "";
    const kurang = kurangSupplier(ketemu);
    return `Lengkapi data supplier dulu: ${kurang.join(", ")}.`;
  }

  async function simpanSupplierBaru() {
    if (user?.latihan) {
      setErrorSupplier("Mode latihan tidak menyimpan supplier");
      return;
    }
    if (!namaSupplier.trim()) {
      setErrorSupplier("Nama supplier wajib diisi");
      return;
    }
    if (!cpSupplier.trim() || !teleponSupplier.trim() || !alamatSupplier.trim()) {
      setErrorSupplier("CP, telepon, dan alamat wajib diisi supaya data supplier rapi");
      return;
    }
    setSavingSupplier(true);
    setErrorSupplier("");
    const isi = {
      nama: namaSupplier.trim(),
      telepon: teleponSupplier.trim(),
      alamat: alamatSupplier.trim(),
      cp: cpSupplier.trim(),
      keterangan: ketSupplier.trim() || null,
    };
    const jaringan = (pesan: string) => /failed to fetch|networkerror|load failed|fetch failed|ERR_NETWORK/i.test(pesan);
    async function tulis(ulang = false): Promise<{ data: unknown; error: { message: string } | null }> {
      let hasil: { data: unknown; error: { message: string } | null };
      if (editSupplierId) {
        hasil = await db().from("supplier").update(isi).eq("id", editSupplierId).select("id,nama,telepon,alamat,cp,keterangan").single();
        if (hasil.error && /cp|keterangan/i.test(hasil.error.message) && !jaringan(hasil.error.message)) {
          hasil = await db()
            .from("supplier")
            .update({ nama: isi.nama, telepon: isi.telepon, alamat: isi.alamat })
            .eq("id", editSupplierId)
            .select("id,nama,telepon,alamat")
            .single();
        }
      } else {
        hasil = await db().from("supplier").insert(isi).select("id,nama,telepon,alamat,cp,keterangan").single();
        if (hasil.error && /cp|keterangan/i.test(hasil.error.message) && !jaringan(hasil.error.message)) {
          hasil = await db()
            .from("supplier")
            .insert({ nama: isi.nama, telepon: isi.telepon, alamat: isi.alamat })
            .select("id,nama,telepon,alamat")
            .single();
        }
      }
      if (hasil.error && jaringan(hasil.error.message) && !ulang) {
        await new Promise((r) => setTimeout(r, 600));
        return tulis(true);
      }
      return hasil;
    }
    try {
      const hasil = await tulis();
      if (hasil.error) throw new Error(pesanError(hasil.error.message));
      if (!hasil.data) throw new Error("Supplier gagal disimpan");
      const tersimpan = {
        ...(hasil.data as Pihak),
        cp: (hasil.data as Pihak).cp ?? isi.cp,
        keterangan: (hasil.data as Pihak).keterangan ?? isi.keterangan,
        telepon: (hasil.data as Pihak).telepon ?? isi.telepon,
        alamat: (hasil.data as Pihak).alamat ?? isi.alamat,
      };
      setPihak((sekarang) => {
        const tanpa = sekarang.filter((p) => p.id !== tersimpan.id);
        return [...tanpa, tersimpan].sort((a, b) => a.nama.localeCompare(b.nama, "id"));
      });
      setPihakId(tersimpan.id);
      setTambahSupplier(false);
      setEditSupplierId(null);
      setError("");
      setInfo(editSupplierId ? "Data supplier dilengkapi dan tersimpan di daftar supplier." : "Supplier baru tersimpan di daftar supplier.");
    } catch (err) {
      const mentah = err instanceof Error ? err.message : "Supplier gagal disimpan";
      setErrorSupplier(pesanError(mentah));
    } finally {
      setSavingSupplier(false);
    }
  }
  const bolehCetak = !beli || persetujuan === "disetujui";
  const bolehPindah = beli && !terkunci && bayarStatus === "belum" && masukStatus !== "diajukan";
  const isiBarang = baris.filter((b) => b.produk_id && Number(b.qty) > 0);
  const jumlahPindah = baris.filter((b) => centangPindah[b.key] && b.produk_id && Number(b.qty) > 0).length;
  const stokFisikSiap = isiBarang.length > 0 && isiBarang.every((b) => b.stokFisik.trim() !== "" && Number(b.stokFisik.replace(",", ".")) >= 0);
  const adaSelisih = stokFisikSiap && isiBarang.some((b) => {
    const program = nilaiStokProgram(b);
    return program == null || !samaStok(program, Number(b.stokFisik.replace(",", ".")));
  });
  const bayarDulu = beli && (cara === "tunai" || cara === "transfer");
  const perluTerima = beli && persetujuan === "disetujui" && (bayarDulu || cara === "tempo");
  const terimaSiap = isiBarang.every((b) => fotoTerima.some((item) => item.produkId === b.produk_id));
  const syaratMasuk = (() => {
    if (!beli || persetujuan !== "disetujui" || !cara) return "";
    const kurang: string[] = [];
    if (nota.length < 1) kurang.push(cara === "tempo" ? "nota atau faktur" : "nota supplier");
    if (bayarDulu && buktiBayar.length < 1) kurang.push(cara === "tunai" ? "bukti bayar tunai" : "bukti transfer");
    if (perluTerima && !terimaSiap) kurang.push("foto penerimaan tiap barang");
    if (cara === "tempo" && !tempo) kurang.push("jatuh tempo");
    return kurang.length === 0 ? "" : `Lampirkan ${kurang.join(", ")} sebelum masuk pembelian.`;
  })();

  function nilaiStokProgram(b: Baris) {
    if (terkunci && b.stokProgram !== "") return Number(b.stokProgram);
    const item = produk.find((p) => p.id === b.produk_id);
    if (!item) return b.stokProgram === "" ? null : Number(b.stokProgram);
    const konv = Number(b.konversi) > 0 ? Number(b.konversi) : 1;
    return Number(item.stok) / konv;
  }

  function qtyDalamSatuanBaris(qtyDasar: number, b: Baris) {
    const konv = Number(b.konversi) > 0 ? Number(b.konversi) : 1;
    return Math.round((qtyDasar / konv) * 1e6) / 1e6;
  }

  function hargaJualBaris(b: Baris) {
    const item = produk.find((p) => p.id === b.produk_id);
    if (!item) return 0;
    const pilihan = daftarPilihan(item).find((p) => p.satuan === b.satuan)
      ?? daftarPilihan(item)[0];
    return pilihan ? Number(pilihan.hargaJual) || 0 : Number(item.harga_jual) || 0;
  }

  function hargaDasarKeSatuanBaris(hargaDasar: number | null | undefined, b: Baris) {
    if (hargaDasar == null || !Number.isFinite(hargaDasar)) return null;
    const konv = Number(b.konversi) > 0 ? Number(b.konversi) : 1;
    return Math.round(hargaDasar * konv * 100) / 100;
  }

  function ringkasFrekuensi(b: Baris) {
    const data = frekuensi[b.produk_id];
    const harga = hargaBeli[b.produk_id];
    if (memuatFrekuensi && !data && !harga) return null;
    if (!data && !harga) return null;
    const satuan = b.satuan || "unit";
    const q30 = data ? qtyDalamSatuanBaris(data.qty30, b) : 0;
    const q90 = data ? qtyDalamSatuanBaris(data.qty90, b) : 0;
    const perMinggu = Math.round((q30 / 4.2857) * 100) / 100;
    const stokFisik = b.stokFisik.trim() === "" ? null : Number(b.stokFisik.replace(",", "."));
    const stokProgram = nilaiStokProgram(b);
    const stokSekarang =
      stokFisik != null && Number.isFinite(stokFisik)
        ? stokFisik
        : stokProgram != null && Number.isFinite(stokProgram)
          ? stokProgram
          : 0;
    const targetMinggu = 6;
    const mingguSisa = perMinggu > 0 ? Math.round((stokSekarang / perMinggu) * 10) / 10 : null;
    const targetStok = perMinggu * targetMinggu;
    const saranBeli =
      !data || perMinggu <= 0
        ? null
        : Math.max(0, Math.ceil((targetStok - stokSekarang) * 100) / 100);
    const qtyPb = Number(String(b.qty).replace(",", "."));
    const hargaPb = angkaUang(b.harga);
    const beliMin = hargaDasarKeSatuanBaris(harga?.min, b);
    const beliMax = hargaDasarKeSatuanBaris(harga?.max, b);
    const beliTerakhir = hargaDasarKeSatuanBaris(harga?.terakhir, b);
    const jualSekarang = hargaJualBaris(b);
    const item = produk.find((p) => p.id === b.produk_id);
    const saranJual = saranHargaJual({
      hargaPb,
      beliMin,
      beliMax,
      beliTerakhir,
      hargaJualSekarang: jualSekarang,
      namaKategori: item?.kategori?.nama,
      namaProduk: item?.nama,
    });
    const acuanBeli = saranJual.acuan;
    const marginJual =
      acuanBeli != null && acuanBeli > 0 && jualSekarang > 0
        ? (jualSekarang - acuanBeli) / acuanBeli
        : null;
    return {
      data,
      harga,
      satuan,
      q30,
      q90,
      perMinggu,
      stokSekarang,
      mingguSisa,
      targetMinggu,
      saranBeli,
      qtyPb,
      hargaPb,
      beliMin,
      beliMax,
      beliTerakhir,
      jualSekarang,
      marginJual,
      saranJual,
    };
  }

  function bukaRevisiJual(b: Baris) {
    const item = produk.find((p) => p.id === b.produk_id);
    if (!item) return;
    const ringkas = ringkasFrekuensi(b);
    const satuanStok = item.satuan?.nama || "";
    const satuanPesanan = b.satuan || satuanStok || "satuan";
    const hargaPesanan = ringkas?.saranJual.saran ?? ringkas?.jualSekarang ?? hargaJualBaris(b) ?? 0;
    const daftar = [...(item.kemasan ?? [])];
    const adaDasar = daftar.some((k) => kemasanDasar(k, satuanStok));
    if (satuanStok && !adaDasar) {
      daftar.push({ satuan: satuanStok, harga_jual: Number(item.harga_jual), konversi: 1 });
    }
    const baris: BarisRevisi[] = (daftar.length > 0 ? daftar : [{
      satuan: satuanPesanan,
      harga_jual: Number(item.harga_jual),
      konversi: 1,
    }]).map((k) => {
      const konversi = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
      const dasar = kemasanDasar({ ...k, konversi }, satuanStok) || (daftar.length === 0 && konversi === 1);
      const pesanan = k.satuan.toLowerCase() === satuanPesanan.toLowerCase();
      const hargaLama = pesanan
        ? (ringkas?.jualSekarang ?? (Number(k.harga_jual) || Number(item.harga_jual)))
        : (dasar ? (Number(k.harga_jual) || Number(item.harga_jual)) : Number(k.harga_jual));
      return {
        kemasanId: k.id ?? null,
        satuan: k.satuan,
        konversi,
        dasar,
        hargaLama,
        hargaBaru: String(pesanan ? hargaPesanan : hargaLama),
      };
    }).sort((a, b) => {
      const pa = a.satuan.toLowerCase() === satuanPesanan.toLowerCase() ? 0 : 1;
      const pb = b.satuan.toLowerCase() === satuanPesanan.toLowerCase() ? 0 : 1;
      return pa - pb || Number(b.dasar) - Number(a.dasar) || b.konversi - a.konversi;
    });
    setErrorRevisiJual("");
    setRevisiJual({
      produkId: item.id,
      nama: item.nama,
      satuanStok,
      satuanPesanan,
      baris,
      saran: ringkas?.saranJual.saran ?? null,
      lantai: ringkas?.saranJual.lantai ?? null,
      atap: ringkas?.saranJual.atap ?? null,
    });
  }

  function sesuaikanSatuanLain() {
    setRevisiJual((r) => {
      if (!r) return r;
      const sumber = r.baris.find((b) => b.satuan.toLowerCase() === r.satuanPesanan.toLowerCase()) ?? r.baris[0];
      if (!sumber) return r;
      return {
        ...r,
        baris: r.baris.map((b) => {
          if (b.kemasanId === sumber.kemasanId && b.satuan === sumber.satuan) return b;
          const ikut = hargaIkutKonversi(sumber, b);
          return ikut == null ? b : { ...b, hargaBaru: String(ikut) };
        }),
      };
    });
  }

  async function simpanRevisiJual() {
    if (!revisiJual || user?.latihan) return;
    const angkaBaris = revisiJual.baris.map((b) => ({ ...b, angka: angkaUang(b.hargaBaru) }));
    const kosong = angkaBaris.find((b) => !(b.angka > 0));
    if (kosong) {
      setErrorRevisiJual(`Isi harga jual satuan ${kosong.satuan}.`);
      return;
    }
    const item = produk.find((p) => p.id === revisiJual.produkId);
    if (!item) {
      setErrorRevisiJual("Produk tidak ditemukan.");
      return;
    }
    setMenyimpanJual(true);
    setErrorRevisiJual("");
    try {
      let hargaUtama: number | null = null;
      for (const b of angkaBaris) {
        if (b.kemasanId) {
          const { error } = await db().from("produk_kemasan").update({ harga_jual: b.angka }).eq("id", b.kemasanId);
          if (error) throw new Error(pesanError(error.message));
        }
        if (b.dasar) hargaUtama = b.angka;
      }
      if (hargaUtama == null && angkaBaris.every((b) => !b.kemasanId)) hargaUtama = angkaBaris[0]?.angka ?? null;
      if (hargaUtama != null) {
        const { error } = await db()
          .from("produk")
          .update({ harga_jual: hargaUtama, updated_at: new Date().toISOString() })
          .eq("id", item.id);
        if (error) throw new Error(pesanError(error.message));
        const dasarTanpaId = angkaBaris.find((b) => b.dasar && !b.kemasanId);
        if (dasarTanpaId) {
          const kemasanUtama = (item.kemasan ?? []).filter((k) => kemasanDasar(k, item.satuan?.nama || ""));
          if (kemasanUtama.length === 1 && kemasanUtama[0].id) {
            const { error: errKemasan } = await db()
              .from("produk_kemasan")
              .update({ harga_jual: dasarTanpaId.angka })
              .eq("id", kemasanUtama[0].id);
            if (errKemasan) throw new Error(pesanError(errKemasan.message));
            dasarTanpaId.kemasanId = kemasanUtama[0].id;
          }
        }
      }
      setProduk((daftar) =>
        daftar.map((p) => {
          if (p.id !== item.id) return p;
          const kemasanBaru = (p.kemasan ?? []).map((k) => {
            const cocok = angkaBaris.find((b) => b.kemasanId && b.kemasanId === k.id);
            return cocok ? { ...k, harga_jual: cocok.angka } : k;
          });
          return { ...p, harga_jual: hargaUtama ?? p.harga_jual, kemasan: kemasanBaru };
        })
      );
      const ringkasHarga = angkaBaris.map((b) => `${b.satuan} ${formatRp(b.angka)}`).join(", ");
      setInfo(`Harga jual ${item.nama} diubah: ${ringkasHarga}.`);
      setRevisiJual(null);
    } catch (e) {
      setErrorRevisiJual(e instanceof Error ? e.message : "Gagal menyimpan harga jual.");
    } finally {
      setMenyimpanJual(false);
    }
  }

  function muatanDari(daftar: Baris[]) {
    return daftar
      .filter((b) => b.produk_id && Number(b.qty) > 0)
      .map((b) => ({
        produk_id: b.produk_id,
        qty: Number(b.qty),
        harga_satuan: angkaUang(b.harga),
        satuan: b.satuan,
        konversi: Number(b.konversi) > 0 ? Number(b.konversi) : 1,
        ...(beli ? { stok_fisik: b.stokFisik.trim() === "" ? null : Number(b.stokFisik.replace(",", ".")) } : {}),
      }));
  }

  function itemSiap() {
    return muatanDari(isiBarang);
  }

  function muatanBayar() {
    if (!beli) return {};
    return {
      cara_bayar: cara || null,
      jatuh_tempo: cara === "tempo" ? tempo || null : null,
      akun_kas: cara === "tunai" ? "1-1110" : cara === "transfer" ? rekening : null,
    };
  }

  function cekCara() {
    if (!beli) return "";
    if (!cara) return "Pilih metode bayar: tunai, transfer, atau hutang.";
    if (cara === "transfer" && !rekening) return "Pilih rekening transfer.";
    return "";
  }

  async function simpan(lanjut: boolean) {
    setError("");
    const items = itemSiap();
    if (items.length === 0) {
      setError("Isi minimal satu barang");
      return;
    }
    const salahSupplier = cekSupplierSiap();
    if (salahSupplier) {
      setError(salahSupplier);
      const ketemu = pihak.find((p) => p.id === pihakId);
      if (ketemu && !supplierLengkap(ketemu)) bukaLengkapiSupplier(ketemu);
      return;
    }
    if (beli && (persetujuan === "belum" || cara !== "")) {
      const salahCara = cekCara();
      if (salahCara) {
        setError(salahCara);
        return;
      }
    }
    if (beli && persetujuan !== "belum" && !stokFisikSiap) {
      setError("Stok fisik wajib diisi dari cek barang");
      return;
    }
    if (beli && lanjut && masukStatus === "diajukan") {
      setError("Pesanan ini sudah menunggu persetujuan masuk pembelian.");
      return;
    }
    if (beli && lanjut && kembaliStatus === "diajukan") {
      setError("Ada permintaan dikembalikan. Tunggu ACC kepala toko dulu.");
      return;
    }
    if (beli && lanjut && syaratMasuk) {
      setError(syaratMasuk);
      return;
    }
    if (lanjut && !window.confirm(beli
      ? cara === "tunai" || cara === "transfer"
        ? "Ajukan masuk pembelian ke kepala toko? Setelah disetujui, stok bertambah dan nota langsung lunas."
        : cara === "tempo"
          ? "Ajukan masuk pembelian ke kepala toko? Setelah disetujui, stok bertambah sebagai hutang."
          : "Ajukan masuk pembelian ke kepala toko? Setelah disetujui, pesanan langsung menjadi nota pembelian."
      : "Catat pesanan ini menjadi nota penjualan? Stok akan berkurang.")) return;
    if (beli && lanjut && persetujuan === "disetujui" && idLokal) {
      setSaving(true);
      try {
        if (kepala) {
          await rpc("simpan_pesanan_pembelian", {
            id: idLokal,
            tanggal,
            supplier_id: pihakId,
            catatan,
            dicatat_oleh: user?.nama ?? "",
            peran: "admin",
            ...muatanBayar(),
            items,
          });
        }
        await rpc("ajukan_masuk_pembelian", {
          id: idLokal,
          diajukan_oleh: user?.nama ?? "",
          jatuh_tempo: cara === "tempo" ? tempo || null : null,
        });
        onTersimpan({ nomor: nomor || "tersimpan", masukDiajukan: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal menyimpan");
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      const id = await rpc(beli ? "simpan_pesanan_pembelian" : "simpan_pesanan_penjualan", {
        id: idLokal,
        tanggal,
        pelanggan_id: beli ? undefined : pihakId,
        supplier_id: beli ? pihakId : undefined,
        catatan,
        dicatat_oleh: user?.nama ?? "",
        peran: beli && kepala ? "admin" : undefined,
        ...muatanBayar(),
        items,
      });
      const { data } = await db()
        .from(beli ? "pesanan_pembelian" : "pesanan_penjualan")
        .select(beli ? "nomor_pb" : "nomor_so")
        .eq("id", id)
        .maybeSingle();
      const nomorSo = (data as { nomor_so?: string; nomor_pb?: string } | null)?.[beli ? "nomor_pb" : "nomor_so"] ?? nomor;
      setIdLokal(id);
      if (beli && foto.length > 0) await simpanLampiran(id, foto);
      if (!lanjut) {
        onTersimpan({ nomor: nomorSo || "tersimpan" });
        return;
      }
      if (beli) {
        await rpc("ajukan_masuk_pembelian", {
          id,
          diajukan_oleh: user?.nama ?? "",
          jatuh_tempo: cara === "tempo" ? tempo || null : null,
        });
        onTersimpan({ nomor: nomorSo || "tersimpan", masukDiajukan: true });
        return;
      }
      const penjualanId = await rpc("jadi_penjualan_dari_so", { id, dicatat_oleh: user?.nama ?? "" });
      onTersimpan({ nomor: nomorSo || "tersimpan", penjualanId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  async function simpanLampiran(pesanan: string, daftarFoto: FotoBaris[], produkId?: string) {
    const sasaran = produkId ? daftarFoto.filter((item) => item.produkId === produkId) : daftarFoto;
    const produk = produkId ? [produkId] : [...new Set(sasaran.map((item) => item.produkId))];
    for (const idProduk of produk) {
      const milik = sasaran.filter((item) => item.produkId === idProduk);
      let pakaiJenis = true;
      let lama = await db().from("lampiran_pb").select("id").eq("pesanan_id", pesanan).eq("produk_id", idProduk).eq("jenis", "stok");
      if (lama.error && /jenis/i.test(lama.error.message)) {
        pakaiJenis = false;
        lama = await db().from("lampiran_pb").select("id").eq("pesanan_id", pesanan).eq("produk_id", idProduk);
      }
      if (lama.error) throw new Error(pesanError(lama.error.message));
      if (milik.length > 0) {
        const masuk = await db().from("lampiran_pb").insert(milik.map((item) => ({
          pesanan_id: pesanan,
          produk_id: idProduk,
          nama: item.nama,
          isi: item.isi,
          ...(pakaiJenis ? { jenis: "stok" } : {}),
        })));
        if (masuk.error) throw new Error(pesanError(masuk.error.message));
      }
      const idLama = ((lama.data ?? []) as { id: string }[]).map((row) => row.id);
      if (idLama.length > 0) {
        const hapus = await db().from("lampiran_pb").delete().in("id", idLama);
        if (hapus.error) throw new Error(pesanError(hapus.error.message));
      }
    }
  }

  async function simpanFotoJenis(pesanan: string, jenis: "terima" | "nota" | "bayar", daftarFoto: FotoBaris[], produkId: string | null) {
    const milik = produkId ? daftarFoto.filter((item) => item.produkId === produkId) : daftarFoto;
    let cari = db().from("lampiran_pb").select("id").eq("pesanan_id", pesanan).eq("jenis", jenis);
    cari = produkId ? cari.eq("produk_id", produkId) : cari.is("produk_id", null);
    const lama = await cari;
    if (lama.error) throw new Error(pesanError(lama.error.message));
    if (milik.length > 0) {
      const masuk = await db().from("lampiran_pb").insert(milik.map((item) => ({
        pesanan_id: pesanan,
        produk_id: produkId,
        jenis,
        nama: item.nama,
        isi: item.isi,
      })));
      if (masuk.error) throw new Error(pesanError(masuk.error.message));
    }
    const idLama = ((lama.data ?? []) as { id: string }[]).map((row) => row.id);
    if (idLama.length > 0) {
      const hapus = await db().from("lampiran_pb").delete().in("id", idLama);
      if (hapus.error) throw new Error(pesanError(hapus.error.message));
    }
  }

  function fotoBaris(produkId: string) {
    return foto.filter((item) => item.produkId === produkId);
  }

  async function unggahFoto(produkId: string, daftar: FileList | null) {
    if (!produkId || !daftar || daftar.length === 0) return;
    setError("");
    const sisa = 3 - fotoBaris(produkId).length;
    if (sisa <= 0) {
      setError("Foto bukti tiap barang maksimal 3");
      return;
    }
    setSaving(true);
    try {
      const hasil = [];
      for (const file of Array.from(daftar).slice(0, sisa)) hasil.push(fotoSiap({ ...(await kompresFoto(file)), produkId }));
      const gabung = [...fotoBaris(produkId), ...hasil].slice(0, 3);
      setFoto((sekarang) => [...sekarang.filter((item) => item.produkId !== produkId), ...gabung]);
      if (beli && idLokal) await simpanLampiran(idLokal, gabung, produkId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal diperkecil");
    } finally {
      setSaving(false);
    }
  }

  async function hapusFoto(produkId: string, target: FotoBaris) {
    const sisa = foto.filter((item) => !(item.produkId === produkId && item.isi === target.isi && item.nama === target.nama));
    setFoto(sisa);
    if (!beli || !idLokal) return;
    try {
      await simpanLampiran(idLokal, sisa, produkId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal dihapus");
    }
  }

  function fotoTerimaBaris(produkId: string) {
    return fotoTerima.filter((item) => item.produkId === produkId);
  }

  async function unggahTerima(produkId: string, daftar: FileList | null) {
    if (!produkId || !daftar || daftar.length === 0) return;
    setError("");
    const sisa = 3 - fotoTerimaBaris(produkId).length;
    if (sisa <= 0) {
      setError("Foto penerimaan tiap barang maksimal 3");
      return;
    }
    setSaving(true);
    try {
      const hasil = [];
      for (const file of Array.from(daftar).slice(0, sisa)) hasil.push(fotoSiap({ ...(await kompresFoto(file)), produkId }));
      const gabung = [...fotoTerimaBaris(produkId), ...hasil].slice(0, 3);
      setFotoTerima((sekarang) => [...sekarang.filter((item) => item.produkId !== produkId), ...gabung]);
      if (idLokal) await simpanFotoJenis(idLokal, "terima", gabung, produkId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal diperkecil");
    } finally {
      setSaving(false);
    }
  }

  async function hapusTerima(produkId: string, target: FotoBaris) {
    const sisa = fotoTerima.filter((item) => !(item.produkId === produkId && item.isi === target.isi && item.nama === target.nama));
    setFotoTerima(sisa);
    if (!idLokal) return;
    try {
      await simpanFotoJenis(idLokal, "terima", sisa.filter((item) => item.produkId === produkId), produkId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal dihapus");
    }
  }

  async function unggahLampiran(jenis: "nota" | "bayar", daftar: FileList | null) {
    if (!daftar || daftar.length === 0) return;
    setError("");
    const sekarang = jenis === "nota" ? nota : buktiBayar;
    const sisa = 3 - sekarang.length;
    if (sisa <= 0) {
      setError(jenis === "nota" ? "Nota supplier maksimal 3 foto" : "Bukti bayar maksimal 3 foto");
      return;
    }
    if (!idLokal) {
      setError("Simpan pesanan dulu sebelum melampirkan foto");
      return;
    }
    setSaving(true);
    try {
      const hasil = [];
      for (const file of Array.from(daftar).slice(0, sisa)) hasil.push(fotoSiap({ ...(await kompresFoto(file)), produkId: "" }));
      const gabung = [...sekarang, ...hasil].slice(0, 3);
      if (jenis === "nota") setNota(gabung);
      else setBuktiBayar(gabung);
      await simpanFotoJenis(idLokal, jenis, gabung, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal diperkecil");
    } finally {
      setSaving(false);
    }
  }

  async function hapusLampiran(jenis: "nota" | "bayar", target: FotoBaris) {
    const sekarang = jenis === "nota" ? nota : buktiBayar;
    const sisa = sekarang.filter((item) => !(item.isi === target.isi && item.nama === target.nama));
    if (jenis === "nota") setNota(sisa);
    else setBuktiBayar(sisa);
    if (!idLokal) return;
    try {
      await simpanFotoJenis(idLokal, jenis, sisa, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lampiran gagal dihapus");
    }
  }

  async function pindahPengajuan() {
    setError("");
    setInfo("");
    const salahSupplier = cekSupplierSiap();
    if (salahSupplier) {
      setError(salahSupplier);
      const ketemu = pihak.find((p) => p.id === pihakId);
      if (ketemu && !supplierLengkap(ketemu)) bukaLengkapiSupplier(ketemu);
      return;
    }
    const dipilih = baris.filter((b) => centangPindah[b.key] && b.produk_id && Number(b.qty) > 0);
    const tinggal = baris.filter((b) => !dipilih.some((barisDipilih) => barisDipilih.key === b.key));
    if (dipilih.length === 0) {
      setError("Centang bahan yang mau dikeluarkan.");
      return;
    }
    if (muatanDari(tinggal).length === 0) {
      setError("Sisakan minimal satu bahan di pengajuan ini.");
      return;
    }
    if (bayarStatus !== "belum") {
      setError("Pembayaran pesanan ini sudah berjalan. Bahan tidak bisa dipindah.");
      return;
    }
    if (masukStatus === "diajukan") {
      setError("Pesanan ini menunggu persetujuan masuk pembelian.");
      return;
    }
    const nama = dipilih.map((b) => produk.find((p) => p.id === b.produk_id)?.nama ?? "bahan");
    const ringkas = nama.length <= 4 ? nama.join(", ") : `${nama.slice(0, 3).join(", ")} dan ${nama.length - 3} bahan lain`;
    const nasibAsal = persetujuan === "disetujui"
      ? "Bahan yang tidak dicentang tetap disetujui dan bisa masuk pembelian."
      : "Bahan yang tidak dicentang tetap di pengajuan ini.";
    if (!window.confirm(`Pindahkan ${dipilih.length} bahan ke pengajuan baru?\n${ringkas}\n\nQty, harga, stok fisik, dan foto ikut pindah. ${nasibAsal}\n\nPengajuan baru belum disetujui. Bahan itu baru bisa masuk pembelian setelah diajukan dan disetujui kepala toko.`)) return;

    setSaving(true);
    const batal: Array<() => Promise<void>> = [];
    let nomorBaru = "pengajuan baru";
    let berhasil = false;
    try {
      let id = idLokal ?? "";
      const simpanMuatan = {
        tanggal,
        supplier_id: pihakId,
        catatan,
        dicatat_oleh: user?.nama ?? "",
        peran: kepala ? "admin" : undefined,
        ...muatanBayar(),
      };
      id = await rpc("simpan_pesanan_pembelian", {
        id: id || null,
        ...simpanMuatan,
        items: muatanDari(baris),
      });
      setIdLokal(id);
      if (foto.length > 0) await simpanLampiran(id, foto);
      let nomorAsal = nomor;
      if (!nomorAsal) {
        const asal = await db().from("pesanan_pembelian").select("nomor_pb").eq("id", id).maybeSingle();
        nomorAsal = (asal.data as { nomor_pb?: string } | null)?.nomor_pb ?? "";
        if (nomorAsal) setNomor(nomorAsal);
      }
      const catatanBaru = [`Dipindah dari ${nomorAsal || "pengajuan lain"}`, catatan.trim()].filter(Boolean).join(". ");
      const idBaru = await rpc("simpan_pesanan_pembelian", {
        id: null,
        ...simpanMuatan,
        catatan: catatanBaru,
        items: muatanDari(dipilih),
      });
      batal.push(async () => {
        const hapus = await db().from("pesanan_pembelian").delete().eq("id", idBaru);
        if (hapus.error) throw new Error(hapus.error.message);
      });

      const produkPindah = [...new Set(dipilih.map((b) => b.produk_id))];
      const produkTinggal = new Set(muatanDari(tinggal).map((b) => b.produk_id));
      const penuh = produkPindah.filter((produkId) => !produkTinggal.has(produkId));
      const sebagian = produkPindah.filter((produkId) => produkTinggal.has(produkId));
      if (penuh.length > 0) {
        const ubah = await db().from("lampiran_pb").update({ pesanan_id: idBaru }).eq("pesanan_id", id).in("produk_id", penuh);
        if (ubah.error) throw new Error(pesanError(ubah.error.message));
        batal.push(async () => {
          await db().from("lampiran_pb").update({ pesanan_id: id }).eq("pesanan_id", idBaru).in("produk_id", penuh);
        });
        await pindahPermintaan(id, idBaru, penuh, batal);
      }
      if (sebagian.length > 0) await salinLampiran(id, idBaru, sebagian);

      await rpc("simpan_pesanan_pembelian", {
        id,
        ...simpanMuatan,
        items: muatanDari(tinggal),
      });
      batal.length = 0;
      const baru = await db().from("pesanan_pembelian").select("nomor_pb").eq("id", idBaru).maybeSingle();
      if (!baru.error) nomorBaru = (baru.data as { nomor_pb?: string } | null)?.nomor_pb ?? nomorBaru;
      setBaris(tinggal.length > 0 ? tinggal : [barisKosong(String(Date.now()))]);
      setCentangPindah({});
      setFoto((daftar) => daftar.filter((item) => !penuh.includes(item.produkId)));
      setFotoTerima((daftar) => daftar.filter((item) => !penuh.includes(item.produkId)));
      setMenungguProduk((daftar) => daftar.filter((produkId) => !penuh.includes(produkId)));
      setTolakProduk((sekarang) => {
        const berikutnya = { ...sekarang };
        for (const produkId of penuh) delete berikutnya[produkId];
        return berikutnya;
      });
      const tetap = persetujuan === "disetujui"
        ? " Bahan yang tinggal tetap disetujui."
        : "";
      setInfo(`${dipilih.length} bahan dipindah ke ${nomorBaru}. Qty, harga, stok fisik, dan foto ikut terbawa. Pengajuan baru harus diajukan dan disetujui kepala toko sebelum masuk pembelian.${tetap}`);
      berhasil = true;
    } catch (err) {
      for (const langkah of [...batal].reverse()) {
        try { await langkah(); } catch { /* pengajuan asal tetap utuh */ }
      }
      setError(err instanceof Error ? err.message : "Gagal memindah bahan");
    } finally {
      setSaving(false);
    }
    if (berhasil) onTersimpan({ nomor: nomorBaru, tetapBuka: true });
  }

  async function pindahPermintaan(lama: string, baru: string, produkIds: string[], batal: Array<() => Promise<void>>) {
    let hasil = await db()
      .from("permintaan_stok")
      .select("id,status,diajukan_oleh,alasan_tolak,permintaan_stok_item(id,produk_id)")
      .eq("pesanan_id", lama);
    if (hasil.error && /alasan_tolak/i.test(hasil.error.message)) {
      hasil = await db()
        .from("permintaan_stok")
        .select("id,status,diajukan_oleh,permintaan_stok_item(id,produk_id)")
        .eq("pesanan_id", lama) as typeof hasil;
    }
    if (hasil.error) {
      if (/permintaan_stok|schema cache|does not exist|PGRST/i.test(hasil.error.message)) return;
      throw new Error(pesanError(hasil.error.message));
    }
    type ItemMinta = { id: string; produk_id: string };
    type Minta = {
      id: string;
      status: string;
      diajukan_oleh: string | null;
      alasan_tolak?: string | null;
      permintaan_stok_item?: ItemMinta[] | ItemMinta | null;
    };
    for (const minta of (hasil.data ?? []) as Minta[]) {
      const item = !minta.permintaan_stok_item ? [] : Array.isArray(minta.permintaan_stok_item) ? minta.permintaan_stok_item : [minta.permintaan_stok_item];
      const pergi = item.filter((row) => produkIds.includes(row.produk_id));
      if (pergi.length === 0) continue;
      const sisa = item.filter((row) => !produkIds.includes(row.produk_id));
      if (sisa.length === 0) {
        const ubah = await db().from("permintaan_stok").update({ pesanan_id: baru }).eq("id", minta.id);
        if (ubah.error) throw new Error(pesanError(ubah.error.message));
        batal.push(async () => {
          await db().from("permintaan_stok").update({ pesanan_id: lama }).eq("id", minta.id);
        });
        continue;
      }
      let buat = await db().from("permintaan_stok").insert({
        pesanan_id: baru,
        status: minta.status,
        diajukan_oleh: minta.diajukan_oleh,
        alasan_tolak: minta.alasan_tolak ?? null,
      }).select("id").single();
      if (buat.error && /alasan_tolak/i.test(buat.error.message)) {
        buat = await db().from("permintaan_stok").insert({
          pesanan_id: baru,
          status: minta.status,
          diajukan_oleh: minta.diajukan_oleh,
        }).select("id").single();
      }
      if (buat.error || !buat.data) throw new Error(pesanError(buat.error?.message ?? "Gagal memindah perubahan stok"));
      const idBaruMinta = (buat.data as { id: string }).id;
      const ids = pergi.map((row) => row.id);
      const ubahItem = await db().from("permintaan_stok_item").update({ permintaan_id: idBaruMinta }).in("id", ids);
      if (ubahItem.error) throw new Error(pesanError(ubahItem.error.message));
      batal.push(async () => {
        await db().from("permintaan_stok_item").update({ permintaan_id: minta.id }).in("id", ids);
        await db().from("permintaan_stok").delete().eq("id", idBaruMinta);
      });
      const produkFoto = pergi.map((row) => row.produk_id);
      const ubahFoto = await db().from("lampiran_pb").update({ permintaan_id: idBaruMinta }).eq("pesanan_id", baru).in("produk_id", produkFoto);
      if (ubahFoto.error && !/permintaan_id/i.test(ubahFoto.error.message)) throw new Error(pesanError(ubahFoto.error.message));
      if (!ubahFoto.error) {
        batal.push(async () => {
          await db().from("lampiran_pb").update({ permintaan_id: minta.id }).eq("pesanan_id", baru).in("produk_id", produkFoto);
        });
      }
    }
  }

  async function salinLampiran(lama: string, baru: string, produkIds: string[]) {
    let asal = await db().from("lampiran_pb").select("produk_id,nama,isi,jenis").eq("pesanan_id", lama).in("produk_id", produkIds);
    let pakaiJenis = true;
    if (asal.error && /jenis/i.test(asal.error.message)) {
      pakaiJenis = false;
      asal = await db().from("lampiran_pb").select("produk_id,nama,isi").eq("pesanan_id", lama).in("produk_id", produkIds) as typeof asal;
    }
    if (asal.error) throw new Error(pesanError(asal.error.message));
    const barisFoto = (asal.data ?? []) as { produk_id: string; nama: string | null; isi: string; jenis?: string | null }[];
    if (barisFoto.length === 0) return;
    const masuk = await db().from("lampiran_pb").insert(barisFoto.map((item) => ({
      pesanan_id: baru,
      produk_id: item.produk_id,
      nama: item.nama,
      isi: item.isi,
      ...(pakaiJenis ? { jenis: item.jenis || "stok" } : {}),
    })));
    if (masuk.error) throw new Error(pesanError(masuk.error.message));
  }

  async function ajukan() {
    setError("");
    const salahSupplier = cekSupplierSiap();
    if (salahSupplier) {
      setError(salahSupplier);
      const ketemu = pihak.find((p) => p.id === pihakId);
      if (ketemu && !supplierLengkap(ketemu)) bukaLengkapiSupplier(ketemu);
      return;
    }
    if (!cara) {
      setError("Pilih metode bayar sebelum mengajukan ke kepala toko.");
      return;
    }
    if (!stokFisikSiap) {
      setError("Stok fisik wajib diisi dari cek barang");
      return;
    }
    if (adaSelisih || menungguProduk.length > 0) {
      setError("Selesaikan dulu baris yang stok fisiknya berbeda.");
      return;
    }
    if (isiBarang.some((b) => fotoBaris(b.produk_id).length < 1)) {
      setError("Setiap barang perlu 1 sampai 3 foto bukti");
      return;
    }
    const salahCara = cekCara();
    if (salahCara) {
      setError(salahCara);
      return;
    }
    if (!window.confirm("Ajukan pesanan ini ke kepala toko? Setelah diajukan, isian dikunci. Kepala toko tetap bisa mengubah atau menghapus.")) return;
    setSaving(true);
    try {
      const id = await rpc("simpan_pesanan_pembelian", {
        id: idLokal,
        tanggal,
        supplier_id: pihakId,
        catatan,
        dicatat_oleh: user?.nama ?? "",
        ...muatanBayar(),
        items: itemSiap(),
      });
      setIdLokal(id);
      if (foto.length > 0) await simpanLampiran(id, foto);
      await rpc("ajukan_pesanan_pembelian", {
        id,
        diajukan_oleh: user?.nama ?? "",
        foto: foto.map((item) => ({ produk_id: item.produkId, nama: item.nama, isi: item.isi })),
      });
      const { data } = await db().from("pesanan_pembelian").select("nomor_pb").eq("id", id).maybeSingle();
      const nomorPb = (data as { nomor_pb?: string } | null)?.nomor_pb ?? nomor;
      onTersimpan({ nomor: nomorPb || "tersimpan", persetujuan: "diajukan" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengajukan");
      setSaving(false);
    }
  }

  async function mintaUbah(barisMinta: Baris) {
    setError("");
    setInfo("");
    const bukti = fotoBaris(barisMinta.produk_id);
    const keterangan = (ketStok[barisMinta.produk_id] ?? "").trim();
    if (bukti.length < 1) {
      setError("Lampirkan foto bukti pada baris yang stoknya berbeda");
      return;
    }
    if (!keterangan) {
      setError("Keterangan perubahan stok wajib diisi");
      return;
    }
    if (!window.confirm("Minta perubahan stok untuk barang ini saja? Stok berubah setelah disetujui kepala toko.")) return;
    setSaving(true);
    try {
      const id = await rpc("simpan_pesanan_pembelian", {
        id: idLokal,
        tanggal,
        supplier_id: pihakId,
        catatan,
        dicatat_oleh: user?.nama ?? "",
        ...muatanBayar(),
        items: itemSiap(),
      });
      setIdLokal(id);
      await rpc("minta_ubah_stok", {
        id,
        produk_id: barisMinta.produk_id,
        diajukan_oleh: user?.nama ?? "",
        keterangan,
        foto: bukti.map((item) => ({ nama: item.nama, isi: item.isi })),
      });
      setMenungguProduk((daftar) => daftar.includes(barisMinta.produk_id) ? daftar : [...daftar, barisMinta.produk_id]);
      setTolakProduk((semua) => {
        if (!(barisMinta.produk_id in semua)) return semua;
        const berikut = { ...semua };
        delete berikut[barisMinta.produk_id];
        return berikut;
      });
      setInfo("Perubahan stok baris ini masuk ke Persediaan. Baris lain yang berbeda diajukan sendiri.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal meminta perubahan stok");
    } finally {
      setSaving(false);
    }
  }

  async function setujuiMasuk() {
    if (!idLokal) return;
    if (kembaliStatus === "diajukan") {
      setError("Ada permintaan dikembalikan. ACC atau tolak permintaan itu dulu.");
      return;
    }
    if (!window.confirm(`Setujui ${nomor || "pesanan ini"} masuk pembelian? Nota tercatat otomatis, tanpa membuka pesanan lagi.`)) return;
    setSaving(true);
    setError("");
    try {
      const pembelianId = await rpc("setujui_masuk_pembelian", {
        id: idLokal,
        peran: "admin",
        disetujui_oleh: user?.nama ?? "",
        dicatat_oleh: user?.nama ?? "",
        jatuh_tempo: cara === "tempo" ? tempo || null : null,
      });
      onTersimpan({ nomor: nomor || "tersimpan", pembelianId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyetujui masuk pembelian");
      setSaving(false);
    }
  }

  async function setujui() {
    if (!idLokal) return;
    if (kembaliStatus === "diajukan") {
      setError("Ada permintaan dikembalikan. ACC atau tolak permintaan itu dulu.");
      return;
    }
    if (!window.confirm(`Setujui ${nomor || "pesanan ini"}? Setelah disetujui, pesanan bisa dicetak.`)) return;
    setSaving(true);
    setError("");
    try {
      await rpc("setujui_pesanan_pembelian", { id: idLokal, disetujui_oleh: user?.nama ?? "", peran: user?.peran ?? "" });
      onTersimpan({ nomor: nomor || "tersimpan", persetujuan: "disetujui" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyetujui");
      setSaving(false);
    }
  }

  function bukaKembalikan() {
    setJenisAlasanKembali("kembalikan");
    setTeksAlasanKembali("");
    setErrorAlasanKembali("");
    setMintaAlasanKembali(true);
  }

  function bukaMintaKembali() {
    setJenisAlasanKembali("minta");
    setTeksAlasanKembali("");
    setErrorAlasanKembali("");
    setMintaAlasanKembali(true);
  }

  function bukaTolakMintaKembali() {
    setJenisAlasanKembali("tolak");
    setTeksAlasanKembali("");
    setErrorAlasanKembali("");
    setMintaAlasanKembali(true);
  }

  async function kembalikan() {
    if (!idLokal) return;
    const alasan = teksAlasanKembali.trim();
    if (!alasan) {
      setErrorAlasanKembali(jenisAlasanKembali === "minta" ? "Alasan minta dikembalikan wajib diisi" : "Alasan penolakan wajib diisi");
      return;
    }
    setSaving(true);
    setError("");
    setErrorAlasanKembali("");
    try {
      if (jenisAlasanKembali === "minta") {
        await rpc("minta_kembali_pesanan_pembelian", { id: idLokal, alasan, diminta_oleh: user?.nama ?? "" });
        setMintaAlasanKembali(false);
        setKembaliStatus("diajukan");
        setAlasanMintaKembali(alasan);
        setDimintaKembaliOleh(user?.nama ?? "");
        setAlasanTolakKembali("");
        setSaving(false);
        window.dispatchEvent(new Event("toko-segarkan-pesanan"));
        onTersimpan({ nomor: nomor || "Pesanan", tetapBuka: true, mintaKembali: true });
        setInfo("Permintaan dikembalikan sudah dikirim. Pesanan kembali ke pengisian setelah kepala toko ACC.");
        return;
      }
      if (jenisAlasanKembali === "tolak") {
        await rpc("tolak_minta_kembali_pesanan_pembelian", { id: idLokal, peran: user?.peran ?? "", alasan });
        setMintaAlasanKembali(false);
        setKembaliStatus("belum");
        setAlasanMintaKembali("");
        setDimintaKembaliOleh("");
        setAlasanTolakKembali(alasan);
        setSaving(false);
        window.dispatchEvent(new Event("toko-segarkan-pesanan"));
        onTersimpan({ nomor: nomor || "Pesanan", tetapBuka: true, tolakMintaKembali: true });
        setInfo("Permintaan dikembalikan ditolak. Pesanan tetap di tahap sekarang.");
        return;
      }
      await rpc("kembalikan_pesanan_pembelian", { id: idLokal, peran: user?.peran ?? "", alasan });
      setMintaAlasanKembali(false);
      onTersimpan({ nomor: nomor || "Pesanan", persetujuan: "belum" });
    } catch (err) {
      const pesan = err instanceof Error ? err.message : "Gagal mengembalikan";
      if (/alasan_kembali|Alasan penolakan|Alasan minta dikembalikan/i.test(pesan)) {
        setErrorAlasanKembali(pesanError(pesan));
      } else {
        setError(pesanError(pesan));
        setMintaAlasanKembali(false);
      }
      setSaving(false);
    }
  }

  async function accMintaKembali() {
    if (!idLokal) return;
    if (!window.confirm(`ACC permintaan ${nomor || "pesanan ini"}? Pesanan kembali ke pengisian.`)) return;
    setSaving(true);
    setError("");
    try {
      await rpc("setujui_minta_kembali_pesanan_pembelian", {
        id: idLokal,
        peran: user?.peran ?? "",
        alasan: alasanMintaKembali,
      });
      onTersimpan({ nomor: nomor || "Pesanan", persetujuan: "belum" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal ACC permintaan kembali");
      setSaving(false);
    }
  }

  async function batalMintaKembali() {
    if (!idLokal) return;
    if (!window.confirm("Batalkan permintaan dikembalikan?")) return;
    setSaving(true);
    setError("");
    try {
      await rpc("batal_minta_kembali_pesanan_pembelian", { id: idLokal });
      setKembaliStatus("belum");
      setAlasanMintaKembali("");
      setDimintaKembaliOleh("");
      setSaving(false);
      window.dispatchEvent(new Event("toko-segarkan-pesanan"));
      onTersimpan({ nomor: nomor || "Pesanan", tetapBuka: true, batalMintaKembali: true });
      setInfo("Permintaan dikembalikan dibatalkan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membatalkan permintaan");
      setSaving(false);
    }
  }

  async function hapus() {
    if (!idLokal || !user) return;
    setError("");
    if (!pin.trim()) {
      setError("PIN wajib diisi");
      return;
    }
    setSaving(true);
    try {
      const pinHash = await hashPin(pin.trim());
      const cek = await db().from("pengguna").select("pin_hapus_hash").eq("id", user.id).eq("peran", "admin").maybeSingle();
      if (cek.error) throw new Error(pesanError(cek.error.message));
      const tersimpan = (cek.data as { pin_hapus_hash?: string | null } | null)?.pin_hapus_hash;
      if (!tersimpan) {
        setError("PIN hapus belum diatur. Atur di menu Akses & Akun.");
        setSaving(false);
        return;
      }
      if (tersimpan !== pinHash) {
        setError("PIN salah");
        setSaving(false);
        return;
      }
      await rpc("hapus_pesanan_pembelian", {
        id: idLokal,
        peran: "admin",
        pengguna_id: user.id,
        pin_hapus_hash: pinHash,
      });
      setPin("");
      onTersimpan({ nomor: nomor || "Pesanan", dihapus: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus");
      setSaving(false);
    }
  }

  function cetak(jenis: "harga" | "tanpa-harga") {
    setMenuCetak(false);
    document.body.dataset.cetak = jenis;
    window.print();
  }

  async function selesaiTambahBahan(produkId: string) {
    const kunci = tambahBahan?.key;
    setTambahBahan(null);
    try {
      const data = await muatProdukRingkas();
      setProduk(data);
      if (!kunci) return;
      const item = data.find((p) => p.id === produkId);
      if (!item) return;
      const semuaPilihan = daftarPilihan(item);
      const pilihan = semuaPilihan.find((p) => item.satuan?.nama && p.satuan.toLowerCase() === item.satuan.nama.toLowerCase())
        ?? semuaPilihan[0];
      if (!pilihan) return;
      setBaris((rows) => rows.map((r) => r.key === kunci ? {
        ...r,
        produk_id: pilihan.id,
        satuan: pilihan.satuan,
        konversi: String(pilihan.konversi),
        harga: String(angkaUang(pilihan.hargaBeli)),
        stokFisik: "",
      } : r));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bahan tersimpan, tetapi daftar produk gagal dimuat ulang.");
    }
  }

  if (!siap) return <p className="text-sm text-gray-500">Memuat pesanan...</p>;

  return (
    <div>
      {nomor && <p className="mb-3 text-sm font-semibold text-gray-800">{nomor}</p>}
      {beli && Object.keys(tolakProduk).length > 0 && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Perubahan stok ditolak. Alasan ada di baris yang ditolak. Perbaiki barang itu, lalu minta ubah stok lagi.
        </p>
      )}
      {beli && (
        <p className={`mb-3 rounded-lg px-3 py-2 text-sm ${masukStatus === "diajukan" || persetujuan === "diajukan" ? "bg-amber-50 text-amber-900" : persetujuan === "disetujui" ? "bg-green-50 text-green-800" : "bg-gray-50 text-gray-600"}`}>
          {persetujuan === "belum" && (adaSelisih || menungguProduk.length > 0
            ? "Foto ada di tiap baris. Minta ubah stok hanya muncul di baris yang stok fisiknya berbeda. Baris yang sudah sama cukup lampirkan foto."
            : "Pilih metode bayar, samakan stok fisik, lampirkan foto tiap baris, lalu ajukan ke kepala toko. Jika barang tidak sesuai: ubah nama/qty/harga, hapus yang tidak dikirim, atau + Baris untuk barang baru.")}
          {persetujuan === "diajukan" && (kepala
            ? `Pengajuan menunggu persetujuan${diajukanOleh ? ` dari ${diajukanOleh}` : ""}. Foto bukti ada di tiap baris, klik untuk melihat. Anda bisa mengubah isian, menyetujui, atau menghapus dengan PIN.`
            : "Menunggu persetujuan kepala toko. Foto bukti ada di tiap baris. Cetak belum bisa dipakai. Jika isian perlu diubah, klik Minta dikembalikan.")}
          {persetujuan === "disetujui" && masukStatus === "diajukan" && "Menunggu persetujuan kepala toko untuk masuk pembelian. Setelah disetujui dari menu keputusan, nota tercatat otomatis."}
          {persetujuan === "disetujui" && masukStatus !== "diajukan" && bayarDulu && "Disetujui. Lengkapi nota, bukti bayar, dan foto penerimaan, lalu klik Masuk pembelian. Kepala toko menyetujui dari menu keputusan, dan nota langsung lunas."}
          {persetujuan === "disetujui" && masukStatus !== "diajukan" && cara === "tempo" && "Disetujui sebagai hutang. Lengkapi nota dan foto penerimaan, lalu klik Masuk pembelian. Kepala toko menyetujui dari menu keputusan, dan nota hutang tercatat otomatis."}
          {persetujuan === "disetujui" && masukStatus !== "diajukan" && !cara && "Disetujui. Cetak tanpa harga untuk supplier. Metode bayar belum dipilih, jadi masuk pembelian tetap seperti sebelumnya."}
          {persetujuan === "disetujui" && masukStatus !== "diajukan" && kembaliStatus !== "diajukan" && (kepala
            ? " Untuk revisi nama/qty/harga atau barang tidak dikirim, kembalikan ke pengisian."
            : " Untuk revisi barang yang tidak sesuai, klik Minta dikembalikan. Setelah kepala toko ACC, pesanan kembali ke pengisian.")}
        </p>
      )}
      {beli && persetujuan === "belum" && alasanKembali && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="font-medium">Dikembalikan ke pengisian.</span> Alasan: {alasanKembali}
        </p>
      )}
      {beli && kembaliStatus === "diajukan" && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <span className="font-medium">Menunggu ACC dikembalikan.</span>
          {dimintaKembaliOleh ? ` Diminta ${dimintaKembaliOleh}.` : ""}
          {alasanMintaKembali ? ` Alasan: ${alasanMintaKembali}` : ""}
          {kepala ? " ACC supaya pesanan kembali ke pengisian." : " Pesanan kembali ke pengisian setelah kepala toko ACC."}
        </p>
      )}
      {beli && kembaliStatus !== "diajukan" && alasanTolakKembali && (persetujuan === "diajukan" || persetujuan === "disetujui") && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="font-medium">Permintaan dikembalikan ditolak.</span> Alasan: {alasanTolakKembali}
        </p>
      )}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>}
      {info && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{info}</p>}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <label className="text-sm text-gray-600">
          Tanggal
          <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} disabled={terkunci} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
        </label>
        <div className="text-sm text-gray-600 md:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <span>{beli ? "Supplier" : "Pelanggan (kosongkan jika umum)"}</span>
            {bolehSupplier && (
              <button
                type="button"
                onClick={() => bukaTambahSupplier()}
                className="rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
              >
                + Tambah supplier
              </button>
            )}
          </div>
          {beli ? (
            <CariNama
              daftar={pihak}
              nilai={pihakId}
              onPilih={pilihSupplier}
              onTambah={bolehSupplier ? bukaTambahSupplier : undefined}
              kunci={terkunci}
            />
          ) : (
            <select value={pihakId} onChange={(e) => setPihakId(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2">
              <option value="">— Umum —</option>
              {pihak.map((p) => (
                <option key={p.id} value={p.id}>{p.nama}</option>
              ))}
            </select>
          )}
          {beli && pihakId && (() => {
            const ketemu = pihak.find((p) => p.id === pihakId);
            if (!ketemu || supplierLengkap(ketemu)) return null;
            const kurang = kurangSupplier(ketemu);
            return (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <span>Data supplier belum lengkap ({kurang.join(", ")}). Lengkapi dulu supaya daftar supplier ikut rapi.</span>
                {!user?.latihan && (
                  <button
                    type="button"
                    onClick={() => bukaLengkapiSupplier(ketemu)}
                    className="rounded-md bg-amber-700 px-2.5 py-1 font-semibold text-white hover:bg-amber-800"
                  >
                    Lengkapi sekarang
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      </div>
      {beli && (
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="text-sm text-gray-600">
            Metode bayar
            <select
              value={cara}
              onChange={(e) => setCara(e.target.value as CaraPesanan)}
              disabled={terkunci || bayarStatus !== "belum"}
              className={`mt-1 w-full rounded-lg border px-3 py-2 disabled:bg-gray-50 ${!cara && persetujuan === "belum" ? "border-orange-400" : "border-gray-300"}`}
            >
              <option value="">Pilih metode</option>
              <option value="tunai">Tunai</option>
              <option value="transfer">Transfer</option>
              <option value="tempo">Hutang / tempo</option>
            </select>
            {persetujuan === "belum" && <span className="mt-1 block text-xs text-gray-500">Wajib dipilih sebelum ajukan ke kepala toko.</span>}
          </label>
          {cara === "transfer" && (
            <label className="text-sm text-gray-600">
              Rekening
              <select
                value={rekening}
                onChange={(e) => setRekening(e.target.value)}
                disabled={terkunci || bayarStatus !== "belum"}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 disabled:bg-gray-50"
              >
                {REKENING.map((akun) => (
                  <option key={akun.kode} value={akun.kode}>{akun.nama}</option>
                ))}
              </select>
            </label>
          )}
          {cara === "tempo" && (
            <label className="text-sm text-gray-600">
              Jatuh tempo
              <input
                type="date"
                value={tempo}
                onChange={(e) => setTempo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
              />
              <span className="mt-1 block text-xs text-gray-500">Boleh dikosongkan. Isi dari nota supplier saat barang sampai. Wajib sebelum masuk pembelian.</span>
            </label>
          )}
          <p className="text-xs text-gray-500 md:col-span-3">
            Tunai atau transfer masuk pembelian setelah nota, bukti bayar, dan foto penerimaan lengkap. Hutang cukup nota atau faktur dan foto penerimaan. Jatuh tempo diisi dari nota supplier, wajib saat masuk pembelian.
          </p>
        </div>
      )}
      <div className="mb-4 space-y-3">
        {beli && !terkunci && (
          <p className="text-xs text-gray-500">
            Barang tidak sesuai: ubah nama, qty, atau harga. Tidak dikirim: tekan × pada baris. Ada barang tambahan: + Baris. Nama belum ada di daftar: ketik lalu pilih Tambah bahan baru.
          </p>
        )}
        {bolehPindah && (
          <p className="text-xs text-gray-500">
            Centang bahan yang mau dikeluarkan. Qty, harga, stok fisik, dan foto ikut pindah, tanpa diketik ulang. Pengajuan baru harus disetujui kepala toko sebelum bisa masuk pembelian. Minimal satu bahan tetap di sini.
          </p>
        )}
        {beli && (
          <div className={`hidden gap-2 text-xs font-medium text-gray-500 sm:grid ${kolomBeli}`}>
            <span>Barang</span>
            <span>Qty</span>
            <span>Harga</span>
            <span>Stok program</span>
            <span>Stok fisik</span>
            <span />
          </div>
        )}
        {baris.map((b) => {
          const stokProgram = b.produk_id ? nilaiStokProgram(b) : null;
          const pilihBarang = (pilihan: Pilihan | null) => setBaris((rows) => rows.map((r) => r.key === b.key ? {
            ...r,
            produk_id: pilihan?.id ?? "",
            satuan: pilihan?.satuan ?? "",
            konversi: pilihan ? String(pilihan.konversi) : "1",
            harga: pilihan ? String(angkaUang(beli ? pilihan.hargaBeli : pilihan.hargaJual)) : r.harga,
            stokFisik: pilihan && pilihan.id === r.produk_id && pilihan.satuan === r.satuan ? r.stokFisik : "",
          } : r));
          if (!beli) {
            return (
              <div key={b.key} className="grid grid-cols-12 gap-2">
                <CariBarang produk={produk} produkId={b.produk_id} satuan={b.satuan} kunci={terkunci} onPilih={pilihBarang} />
                <input value={b.qty} onChange={(e) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, qty: e.target.value } : r))} disabled={terkunci} className="col-span-2 border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-50" placeholder="Qty" />
                <InputUang value={b.harga} onChange={(harga) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, harga } : r))} disabled={terkunci} className="col-span-3 border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-50" />
                {!terkunci && <button type="button" onClick={() => setBaris((rows) => rows.filter((r) => r.key !== b.key))} className="col-span-1 text-gray-400" aria-label="Hapus">×</button>}
              </div>
            );
          }
          return (
            <div key={b.key} className="rounded-lg border border-gray-300 p-3">
            <div className={`grid grid-cols-2 items-end gap-2 ${kolomBeli} sm:items-center`}>
              <div className="col-span-2 flex min-w-0 items-center gap-1 sm:col-span-1">
                {bolehPindah && (
                  <input
                    type="checkbox"
                    checked={Boolean(centangPindah[b.key])}
                    onChange={(e) => setCentangPindah((semua) => ({ ...semua, [b.key]: e.target.checked }))}
                    disabled={saving}
                    title="Keluarkan bahan ini ke pengajuan baru"
                    aria-label="Keluarkan bahan ini ke pengajuan baru"
                    className="h-4 w-4 shrink-0 accent-orange-600"
                  />
                )}
                <CariBarang
                  produk={produk}
                  produkId={b.produk_id}
                  satuan={b.satuan}
                  kunci={terkunci}
                  onPilih={pilihBarang}
                  onTambah={!terkunci && !user?.latihan && bolehUbahMaster(user) ? (nama) => setTambahBahan({ key: b.key, nama }) : undefined}
                  className="min-w-0 flex-1"
                />
                {!terkunci && (
                  <button type="button" onClick={() => setBaris((rows) => rows.filter((r) => r.key !== b.key))} className="inline-flex h-10 w-10 shrink-0 items-center justify-center text-xl text-gray-400 sm:hidden" aria-label="Hapus">×</button>
                )}
              </div>
              <label className="block text-xs text-gray-600">
                <span className="mb-1 block sm:hidden">Qty</span>
                <input value={b.qty} onChange={(e) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, qty: e.target.value } : r))} disabled={terkunci} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-50" placeholder="Qty" />
              </label>
              <label className="block text-xs text-gray-600">
                <span className="mb-1 block sm:hidden">Harga</span>
                <InputUang value={b.harga} onChange={(harga) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, harga } : r))} disabled={terkunci} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm disabled:bg-gray-50" />
              </label>
              <label className="block text-xs text-gray-600">
                <span className="mb-1 block sm:hidden">Stok program</span>
                <input readOnly value={stokProgram == null ? "" : teksAngka(stokProgram)} title={b.satuan ? `Satuan ${b.satuan}` : undefined} className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-right text-sm text-gray-800" />
              </label>
              <label className="block text-xs text-gray-600">
                <span className="mb-1 block sm:hidden">Stok fisik</span>
                <input
                  value={b.stokFisik}
                  onChange={(e) => {
                    const nilai = e.target.value;
                    setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, stokFisik: nilai } : r));
                    setMenungguProduk((daftar) => daftar.filter((id) => id !== b.produk_id));
                  }}
                  disabled={terkunci || !b.produk_id}
                  inputMode="decimal"
                  title={b.satuan ? `Satuan ${b.satuan}` : undefined}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-right text-sm disabled:bg-gray-50"
                />
              </label>
              {!terkunci && (
                <button type="button" onClick={() => setBaris((rows) => rows.filter((r) => r.key !== b.key))} className="hidden text-gray-400 sm:inline" aria-label="Hapus">×</button>
              )}
              {b.produk_id && (() => {
                const beda = stokProgram != null && b.stokFisik.trim() !== "" && !samaStok(stokProgram, Number(b.stokFisik.replace(",", ".")));
                const tunggu = menungguProduk.includes(b.produk_id);
                const bukti = fotoBaris(b.produk_id);
                const keluar = lihatFrekuensi ? ringkasFrekuensi(b) : null;
                const marginTeks = keluar ? teksMargin(keluar.marginJual) : null;
                const itemKartu = produk.find((p) => p.id === b.produk_id);
                return (
                  <>
                  {lihatFrekuensi && (
                    <div className="col-span-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 sm:col-span-6">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-medium text-sky-950">Analisis barang (keluar & harga)</p>
                          {memuatFrekuensi && !keluar ? (
                            <p className="mt-1 text-xs text-sky-800">Menghitung frekuensi dan harga...</p>
                          ) : keluar ? (
                            <div className="mt-1 space-y-1 text-xs text-sky-900">
                              {keluar.data ? (
                                <p>
                                  30 hari: <span className="font-semibold">{formatFrekuensi(keluar.q30, keluar.satuan)}</span>
                                  {" · "}{keluar.data.nota30} nota
                                  {" · "}≈ {formatFrekuensi(keluar.perMinggu, keluar.satuan)}/minggu
                                  <br />
                                  90 hari: <span className="font-semibold">{formatFrekuensi(keluar.q90, keluar.satuan)}</span>
                                  {" · "}{keluar.data.nota90} nota
                                  {keluar.data.terakhir ? ` · terakhir ${keluar.data.terakhir}` : " · belum ada penjualan 90 hari"}
                                </p>
                              ) : (
                                <p className="text-sky-800">Belum ada penjualan 90 hari terakhir.</p>
                              )}
                              <p className="rounded-md bg-white/70 px-2 py-1.5 text-sky-950">
                                {keluar.saranBeli == null ? (
                                  <>Saran beli: belum bisa dihitung (tidak ada penjualan 30 hari).</>
                                ) : (
                                  <>
                                    Stok sekarang {formatFrekuensi(keluar.stokSekarang, keluar.satuan)}
                                    {keluar.mingguSisa != null ? ` · ≈ ${teksAngka(keluar.mingguSisa)} minggu` : ""}
                                    {" · "}target buffer {keluar.targetMinggu} minggu
                                    <br />
                                    <span className="font-semibold">
                                      Saran beli: {formatFrekuensi(keluar.saranBeli, keluar.satuan)}
                                    </span>
                                    {Number.isFinite(keluar.qtyPb) && keluar.qtyPb > 0 && (
                                      <>
                                        {" · "}qty PB {formatFrekuensi(keluar.qtyPb, keluar.satuan)}
                                        {keluar.saranBeli === 0
                                          ? " (stok masih cukup)"
                                          : keluar.qtyPb > keluar.saranBeli * 1.25
                                            ? " (lebih tinggi dari saran)"
                                            : keluar.qtyPb < keluar.saranBeli * 0.75
                                              ? " (lebih rendah dari saran)"
                                              : " (mendekati saran)"}
                                      </>
                                    )}
                                  </>
                                )}
                              </p>
                              <p className="rounded-md bg-white/70 px-2 py-1.5 text-sky-950">
                                {keluar.beliMin == null && keluar.beliMax == null ? (
                                  <>Harga beli riwayat: belum ada nota pembelian untuk satuan ini.</>
                                ) : (
                                  <>
                                    Harga beli riwayat ({keluar.satuan}): terendah{" "}
                                    <span className="font-semibold">{formatRp(keluar.beliMin ?? 0)}</span>
                                    {" · "}tertinggi{" "}
                                    <span className="font-semibold">{formatRp(keluar.beliMax ?? 0)}</span>
                                    {keluar.beliTerakhir != null && (
                                      <>
                                        {" · "}terakhir <span className="font-semibold">{formatRp(keluar.beliTerakhir)}</span>
                                        {keluar.harga?.tanggalTerakhir ? ` (${keluar.harga.tanggalTerakhir})` : ""}
                                      </>
                                    )}
                                    {keluar.harga?.nota ? ` · ${keluar.harga.nota} nota` : ""}
                                  </>
                                )}
                                <br />
                                Harga PB sekarang: <span className="font-semibold">{formatRp(keluar.hargaPb)}</span>
                                {" · "}harga jual sekarang:{" "}
                                <span className="font-semibold">{formatRp(keluar.jualSekarang)}</span>
                                {marginTeks && (
                                  <span
                                    className={`font-semibold ${kelasMargin(keluar.marginJual, keluar.saranJual.band.min, keluar.saranJual.band.max)}`}
                                    title={keluar.saranJual.acuan != null ? `Margin dari harga beli terbaru ${formatRp(keluar.saranJual.acuan)}` : undefined}
                                  >
                                    {" "}({marginTeks})
                                  </span>
                                )}
                                <br />
                                {keluar.saranJual.saran == null ? (
                                  <>Saran jual: belum bisa dihitung.</>
                                ) : (
                                  <>
                                    <span className="font-semibold">Saran jual: {formatRp(keluar.saranJual.saran)}</span>
                                    {keluar.saranJual.acuan != null ? ` · acuan beli ${formatRp(keluar.saranJual.acuan)}` : ""}
                                    {keluar.saranJual.lantai != null && keluar.saranJual.atap != null
                                      ? ` · kisaran kompetitif ${formatRp(keluar.saranJual.lantai)}–${formatRp(keluar.saranJual.atap)}`
                                      : ""}
                                    <br />
                                    {keluar.saranJual.catatan}
                                  </>
                                )}
                              </p>
                            </div>
                          ) : (
                            <p className="mt-1 text-xs text-sky-800">Belum ada data keluar atau harga untuk barang ini.</p>
                          )}
                        </div>
                        <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                          {itemKartu && (
                            <button
                              type="button"
                              onClick={() => setKartuProdukId(b.produk_id)}
                              className="rounded-md border border-sky-300 bg-white px-2.5 py-1 text-xs font-medium text-sky-900 hover:bg-sky-100"
                            >
                              Lihat kartu stok
                            </button>
                          )}
                          {itemKartu && (
                            <button
                              type="button"
                              onClick={() => bukaRevisiJual(b)}
                              disabled={user?.latihan}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                            >
                              Revisi harga jual
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="col-span-2 rounded-lg bg-gray-50 px-3 py-2 sm:col-span-6">
                    <p className="mb-2 text-xs font-medium text-gray-700">Foto bukti stok</p>
                    {!tunggu && b.produk_id in tolakProduk && (
                      <p className="mb-2 text-xs font-medium text-red-700">{tolakProduk[b.produk_id] ? `Ditolak: ${tolakProduk[b.produk_id]}` : "Perubahan stok ditolak"}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {!terkunci && (
                        <label className={`inline-flex cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ${saving || bukti.length >= 3 ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50"}`}>
                          Pilih foto
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={saving || bukti.length >= 3}
                            onChange={(e) => { void unggahFoto(b.produk_id, e.target.files); e.target.value = ""; }}
                            className="sr-only"
                          />
                        </label>
                      )}
                      <span className="text-xs text-gray-500">Maksimal 3 foto, masing-masing 100 KB.</span>
                      {beda && !tunggu && !terkunci && (
                        <>
                          <input
                            value={ketStok[b.produk_id] ?? ""}
                            onChange={(e) => setKetStok((semuaKet) => ({ ...semuaKet, [b.produk_id]: e.target.value }))}
                            placeholder="Keterangan wajib"
                            className="min-w-40 flex-1 rounded-lg border border-gray-300 px-2 py-1.5 text-xs"
                          />
                          <button type="button" onClick={() => { void mintaUbah(b); }} disabled={saving || user?.latihan || !pihakId || bukti.length < 1 || !(ketStok[b.produk_id] ?? "").trim()} className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                            Minta ubah stok
                          </button>
                        </>
                      )}
                      {beda && tunggu && <span className="text-xs font-medium text-amber-800">Menunggu acc perubahan stok</span>}
                      {!beda && b.stokFisik.trim() !== "" && (
                        <span className="text-xs text-green-700">
                          {bukti.length > 0 ? "Foto ini dilihat kepala toko saat menyetujui." : "Lampirkan foto. Kepala toko melihatnya saat menyetujui."}
                        </span>
                      )}
                    </div>
                    {bukti.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {bukti.map((item, i) => (
                          <div key={`${item.nama}-${i}`} className="relative">
                            <button type="button" onClick={() => setLihatFoto(item.tampil)} className="overflow-hidden rounded-lg border border-gray-200" title="Lihat foto">
                              <img src={item.tampil} alt={item.nama} className="h-28 w-28 object-cover" />
                            </button>
                            {!terkunci && (
                              <button type="button" onClick={() => { void hapusFoto(b.produk_id, item); }} className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs text-gray-600 shadow" aria-label="Hapus foto">×</button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
                );
              })()}
            </div>
            </div>
          );
        })}
        {!terkunci && (
          <button type="button" onClick={() => setBaris((rows) => [...rows, barisKosong(String(Date.now()))])} className="text-sm text-orange-700">
            + Baris
          </button>
        )}
      </div>
      <label className="mb-4 block text-sm text-gray-600">
        Catatan
        <input value={catatan} onChange={(e) => setCatatan(e.target.value)} disabled={terkunci} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 disabled:bg-gray-50" />
      </label>
      {beli && persetujuan === "disetujui" && (bayarDulu || cara === "tempo") && (
        <div className="mb-4 space-y-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
            <p className="text-sm font-medium text-amber-950">1. Nota / faktur</p>
            <p className="mt-1 text-xs text-amber-900">{nota.length > 0 ? "Sudah dilampirkan." : "Wajib sebelum masuk pembelian."}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className={`inline-flex cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ${saving || nota.length >= 3 ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50"}`}>
                Pilih foto nota
                <input type="file" accept="image/*" multiple disabled={saving || nota.length >= 3} onChange={(e) => { void unggahLampiran("nota", e.target.files); e.target.value = ""; }} className="sr-only" />
              </label>
              <span className="text-xs text-gray-600">Maksimal 3 foto, otomatis 100 KB.</span>
            </div>
            {nota.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {nota.map((item, i) => (
                  <div key={`${item.nama}-${i}`} className="relative">
                    <button type="button" onClick={() => setLihatFoto(item.tampil)} className="overflow-hidden rounded-lg border border-gray-200" title="Lihat nota">
                      <img src={item.tampil} alt={item.nama} className="h-28 w-28 object-cover" />
                    </button>
                    <button type="button" onClick={() => { void hapusLampiran("nota", item); }} className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs text-gray-600 shadow" aria-label="Hapus nota">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {bayarDulu && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
              <p className="text-sm font-medium text-amber-950">{cara === "tunai" ? "2. Bukti bayar tunai" : "2. Bukti transfer"}</p>
              <p className="mt-1 text-xs text-amber-900">{buktiBayar.length > 0 ? "Sudah dilampirkan." : "Wajib sebelum masuk pembelian."}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className={`inline-flex cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ${saving || buktiBayar.length >= 3 ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50"}`}>
                  Pilih foto bukti
                  <input type="file" accept="image/*" multiple disabled={saving || buktiBayar.length >= 3} onChange={(e) => { void unggahLampiran("bayar", e.target.files); e.target.value = ""; }} className="sr-only" />
                </label>
                <span className="text-xs text-gray-600">Maksimal 3 foto, otomatis 100 KB.</span>
              </div>
              {buktiBayar.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {buktiBayar.map((item, i) => (
                    <div key={`${item.nama}-${i}`} className="relative">
                      <button type="button" onClick={() => setLihatFoto(item.tampil)} className="overflow-hidden rounded-lg border border-gray-200" title="Lihat bukti bayar">
                        <img src={item.tampil} alt={item.nama} className="h-28 w-28 object-cover" />
                      </button>
                      <button type="button" onClick={() => { void hapusLampiran("bayar", item); }} className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs text-gray-600 shadow" aria-label="Hapus bukti bayar">×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {perluTerima && (
            <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-3">
              <p className="text-sm font-medium text-green-900">{bayarDulu ? "3. Terima barang" : "2. Terima barang"}</p>
              <p className="mt-1 text-xs text-green-900">{terimaSiap ? "Sudah dilampirkan." : "Wajib sebelum masuk pembelian. Satu foto untuk tiap barang."}</p>
              <div className="mt-3 space-y-3">
                {isiBarang.map((b) => {
                  const namaBarang = produk.find((p) => p.id === b.produk_id)?.nama ?? "Barang";
                  const fotoBarisIni = fotoTerimaBaris(b.produk_id);
                  return (
                    <div key={b.key} className="rounded-lg border border-green-100 bg-white px-3 py-2">
                      <p className="text-sm text-gray-900">{namaBarang}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <label className={`inline-flex cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 ${saving || fotoBarisIni.length >= 3 ? "cursor-not-allowed opacity-50" : "hover:bg-gray-50"}`}>
                          Pilih foto
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={saving || fotoBarisIni.length >= 3}
                            onChange={(e) => { void unggahTerima(b.produk_id, e.target.files); e.target.value = ""; }}
                            className="sr-only"
                          />
                        </label>
                        <span className="text-xs text-gray-600">Maksimal 3 foto, otomatis 100 KB.</span>
                      </div>
                      {fotoBarisIni.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {fotoBarisIni.map((item, i) => (
                            <div key={`${item.nama}-${i}`} className="relative">
                              <button type="button" onClick={() => setLihatFoto(item.tampil)} className="overflow-hidden rounded-lg border border-gray-200" title="Lihat foto penerimaan">
                                <img src={item.tampil} alt={item.nama} className="h-28 w-28 object-cover" />
                              </button>
                              <button type="button" onClick={() => { void hapusTerima(b.produk_id, item); }} className="absolute -right-1 -top-1 rounded-full bg-white px-1 text-xs text-gray-600 shadow" aria-label="Hapus foto penerimaan">×</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold text-gray-800">Total {formatRp(total)}</p>
        <div className="flex flex-wrap gap-2">
          {bolehCetak && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuCetak((buka) => !buka)}
                disabled={isiBarang.length === 0}
                title="Membuka dialog cetak. Pilih Simpan sebagai PDF untuk menyimpan file."
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Cetak / PDF
              </button>
              {menuCetak && (
                <div className="absolute bottom-full right-0 z-10 mb-1 w-48 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                  <button type="button" onClick={() => cetak("harga")} className="block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50">
                    Cetak dengan harga
                  </button>
                  <button type="button" onClick={() => cetak("tanpa-harga")} className="block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50">
                    Cetak tanpa harga
                  </button>
                </div>
              )}
            </div>
          )}
          {beli && kepala && idLokal && !mintaPin && (
            <button type="button" onClick={() => { setError(""); setMintaPin(true); }} disabled={saving || user?.latihan} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-50">
              Hapus
            </button>
          )}
          <button type="button" onClick={onBatal} disabled={saving} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
            Tutup
          </button>
          {beli && (persetujuan === "diajukan" || persetujuan === "disetujui") && kepala && (
            <button type="button" onClick={bukaKembalikan} disabled={saving || user?.latihan || mintaAlasanKembali} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
              Kembalikan ke pengisian
            </button>
          )}
          {beli && (persetujuan === "diajukan" || persetujuan === "disetujui") && !kepala && kembaliStatus !== "diajukan" && (
            <button type="button" onClick={bukaMintaKembali} disabled={saving || user?.latihan || mintaAlasanKembali} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
              Minta dikembalikan
            </button>
          )}
          {beli && kembaliStatus === "diajukan" && !kepala && (
            <button type="button" onClick={() => { void batalMintaKembali(); }} disabled={saving || user?.latihan} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
              Batalkan permintaan
            </button>
          )}
          {beli && kembaliStatus === "diajukan" && kepala && (
            <>
              <button type="button" onClick={bukaTolakMintaKembali} disabled={saving || user?.latihan || mintaAlasanKembali} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                Tolak permintaan
              </button>
              <button type="button" onClick={() => { void accMintaKembali(); }} disabled={saving || user?.latihan} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                {saving ? "Memproses..." : "ACC dikembalikan"}
              </button>
            </>
          )}
          {!terkunci && (
            <button type="button" onClick={() => simpan(false)} disabled={saving || user?.latihan} className="rounded-lg border border-orange-600 px-3 py-2 text-sm font-medium text-orange-700 disabled:opacity-50">
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          )}
          {bolehPindah && (
            <button
              type="button"
              onClick={() => { void pindahPengajuan(); }}
              disabled={saving || user?.latihan || jumlahPindah === 0}
              className="rounded-lg border border-orange-600 bg-orange-50 px-3 py-2 text-sm font-medium text-orange-800 disabled:opacity-50"
            >
              {jumlahPindah > 0 ? `Pindah ${jumlahPindah} bahan ke pengajuan baru` : "Pindah ke pengajuan baru"}
            </button>
          )}
          {beli && persetujuan === "belum" && !adaSelisih && menungguProduk.length === 0 && (
            <button type="button" onClick={ajukan} disabled={saving || user?.latihan || !stokFisikSiap || !pihakId || isiBarang.some((b) => fotoBaris(b.produk_id).length < 1)} title="Metode bayar wajib dipilih" className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              Ajukan ke kepala toko
            </button>
          )}
          {beli && persetujuan === "diajukan" && kepala && kembaliStatus !== "diajukan" && (
            <button type="button" onClick={setujui} disabled={saving || user?.latihan} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              Setujui
            </button>
          )}
          {beli && persetujuan === "disetujui" && masukStatus === "diajukan" && kepala && kembaliStatus !== "diajukan" && (
            <button type="button" onClick={() => { void setujuiMasuk(); }} disabled={saving || user?.latihan} className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
              Setujui masuk pembelian
            </button>
          )}
          {(!beli || (persetujuan === "disetujui" && masukStatus !== "diajukan" && kembaliStatus !== "diajukan")) && (
            <button
              type="button"
              onClick={() => simpan(true)}
              disabled={saving || user?.latihan || Boolean(syaratMasuk)}
              title={syaratMasuk || undefined}
              className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {beli ? "Masuk pembelian" : "Masuk penjualan"}
            </button>
          )}
        </div>
      </div>
      {mintaAlasanKembali && createPortal(
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-900">
                  {jenisAlasanKembali === "minta" ? "Minta dikembalikan" : jenisAlasanKembali === "tolak" ? "Tolak permintaan kembali" : "Kembalikan ke pengisian"}
                </h3>
                <p className="mt-1 text-xs text-gray-500">
                  {jenisAlasanKembali === "minta"
                    ? "Isi alasan revisi. Pesanan kembali ke pengisian setelah kepala toko ACC."
                    : jenisAlasanKembali === "tolak"
                      ? "Isi alasan supaya pengisi tahu permintaan kembalinya ditolak."
                      : persetujuan === "disetujui"
                    ? bayarStatus !== "belum"
                      ? "Persetujuan dan pengajuan bayar dibatalkan. Isi alasan supaya pengisi tahu yang harus direvisi."
                      : "Persetujuan dibatalkan. Isi alasan supaya pengisi tahu yang harus direvisi."
                    : "Pengajuan dikembalikan. Isi alasan supaya pengisi tahu yang harus direvisi."}
                </p>
              </div>
              <button type="button" onClick={() => { setMintaAlasanKembali(false); setErrorAlasanKembali(""); }} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="space-y-3 px-5 py-5">
              {errorAlasanKembali && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{errorAlasanKembali}</p>}
              <label className="block text-sm text-gray-600">
                {jenisAlasanKembali === "minta" ? "Alasan minta dikembalikan" : "Alasan penolakan"} <span className="text-red-600">*</span>
                <textarea
                  value={teksAlasanKembali}
                  onChange={(e) => setTeksAlasanKembali(e.target.value)}
                  rows={3}
                  autoFocus
                  className={`mt-1 w-full rounded-lg border px-3 py-2 ${!teksAlasanKembali.trim() ? "border-orange-400" : "border-gray-300"}`}
                  placeholder="Contoh: qty salah, harga belum sesuai nota, ganti barang yang tidak dikirim"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-4">
              <button type="button" onClick={() => { setMintaAlasanKembali(false); setErrorAlasanKembali(""); }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700">
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void kembalikan(); }}
                disabled={saving || user?.latihan || !teksAlasanKembali.trim()}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving
                  ? jenisAlasanKembali === "minta" ? "Mengirim..." : jenisAlasanKembali === "tolak" ? "Menolak..." : "Mengembalikan..."
                  : jenisAlasanKembali === "minta" ? "Kirim permintaan" : jenisAlasanKembali === "tolak" ? "Tolak permintaan" : "Kembalikan"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {mintaPin && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          <p className="w-full text-right text-xs text-gray-500">PIN hapus, bukan kata sandi masuk. Atur di Akses & Akun.</p>
          <input
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void hapus(); } }}
            autoFocus
            autoComplete="off"
            placeholder="PIN hapus"
            className="w-36 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <button type="button" onClick={() => { void hapus(); }} disabled={saving || !pin.trim()} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
            Hapus sekarang
          </button>
          <button type="button" onClick={() => { setMintaPin(false); setPin(""); setError(""); }} disabled={saving} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
            Batal
          </button>
        </div>
      )}
      {lihatFoto && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onClick={() => setLihatFoto(null)}>
          <img src={lihatFoto} alt="Bukti stok" className="max-h-[90vh] max-w-full rounded-lg bg-white object-contain" />
        </div>,
        document.body
      )}
      {tambahSupplier && createPortal(
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-900">{editSupplierId ? "Lengkapi data supplier" : "Tambah supplier"}</h3>
                <p className="mt-1 text-xs text-gray-500">
                  {editSupplierId
                    ? "Data ini ikut tersimpan di menu Daftar supplier."
                    : "Supplier baru langsung masuk daftar supplier."}
                </p>
              </div>
              <button type="button" onClick={() => { setTambahSupplier(false); setEditSupplierId(null); }} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="space-y-3 px-5 py-5">
              {errorSupplier && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{errorSupplier}</p>}
              <label className="block text-sm text-gray-600">
                Nama <span className="text-red-600">*</span>
                <input
                  value={namaSupplier}
                  onChange={(e) => setNamaSupplier(e.target.value)}
                  autoFocus
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                  placeholder="Nama supplier"
                />
              </label>
              <label className="block text-sm text-gray-600">
                CP (Contact Person) <span className="text-red-600">*</span>
                <input
                  value={cpSupplier}
                  onChange={(e) => setCpSupplier(e.target.value)}
                  className={`mt-1 w-full rounded-lg border px-3 py-2 ${!cpSupplier.trim() ? "border-orange-400" : "border-gray-300"}`}
                  placeholder="Nama contact person"
                />
              </label>
              <label className="block text-sm text-gray-600">
                Telepon <span className="text-red-600">*</span>
                <input
                  value={teleponSupplier}
                  onChange={(e) => setTeleponSupplier(e.target.value)}
                  className={`mt-1 w-full rounded-lg border px-3 py-2 ${!teleponSupplier.trim() ? "border-orange-400" : "border-gray-300"}`}
                  placeholder="Telepon"
                />
              </label>
              <label className="block text-sm text-gray-600">
                Alamat <span className="text-red-600">*</span>
                <input
                  value={alamatSupplier}
                  onChange={(e) => setAlamatSupplier(e.target.value)}
                  className={`mt-1 w-full rounded-lg border px-3 py-2 ${!alamatSupplier.trim() ? "border-orange-400" : "border-gray-300"}`}
                  placeholder="Alamat"
                />
              </label>
              <label className="block text-sm text-gray-600">
                Keterangan
                <input
                  value={ketSupplier}
                  onChange={(e) => setKetSupplier(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                  placeholder="Spesialisasi toko, mis. elektrikal, besi"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-4">
              <button type="button" onClick={() => { setTambahSupplier(false); setEditSupplierId(null); }} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700">
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void simpanSupplierBaru(); }}
                disabled={savingSupplier || user?.latihan}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {savingSupplier ? "Menyimpan..." : editSupplierId ? "Simpan kelengkapan" : "Simpan"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {revisiJual && createPortal(
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-gray-200 px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-900">Revisi harga jual</h3>
                <p className="mt-1 text-sm text-gray-800">{revisiJual.nama}</p>
                <p className="text-xs text-gray-500">
                  Bahan yang sama, stok gudang di {revisiJual.satuanStok || "satuan stok"}. Ubah harga tiap kemasan. Langsung tersimpan ke master produk.
                </p>
              </div>
              <button type="button" onClick={() => setRevisiJual(null)} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="space-y-3 overflow-y-auto px-5 py-4">
              {errorRevisiJual && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{errorRevisiJual}</p>}
              {revisiJual.baris.map((b) => {
                const pesanan = b.satuan.toLowerCase() === revisiJual.satuanPesanan.toLowerCase();
                const sumber = revisiJual.baris.find((row) => row.satuan.toLowerCase() === revisiJual.satuanPesanan.toLowerCase()) ?? revisiJual.baris[0];
                const ikut = !pesanan && sumber ? hargaIkutKonversi(sumber, b) : null;
                return (
                  <div
                    key={`${b.kemasanId ?? "produk"}-${b.satuan}`}
                    className={`rounded-lg border px-3 py-3 ${pesanan ? "border-orange-300 bg-orange-50" : "border-gray-200 bg-white"}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-gray-900">{b.satuan}</p>
                      <p className="text-xs text-gray-500">{pesanan ? "satuan di pesanan ini" : b.dasar ? "satuan stok" : "kemasan lain"}</p>
                    </div>
                    <p className="mt-1 text-xs text-gray-700">{teksKonversi(b.satuan, b.konversi, revisiJual.satuanStok)}</p>
                    <p className="mt-1 text-xs text-gray-600">
                      Harga sekarang <span className="font-medium text-gray-900">{formatRp(b.hargaLama)}</span>
                      {pesanan && revisiJual.saran != null && (
                        <>
                          {" · "}saran <span className="font-medium text-gray-900">{formatRp(revisiJual.saran)}</span>
                        </>
                      )}
                      {ikut != null && (
                        <>
                          {" · "}ikut konversi <span className="font-medium text-gray-900">{formatRp(ikut)}</span>
                        </>
                      )}
                    </p>
                    {pesanan && revisiJual.lantai != null && revisiJual.atap != null && (
                      <p className="mt-0.5 text-xs text-gray-600">
                        Kisaran kompetitif {formatRp(revisiJual.lantai)}–{formatRp(revisiJual.atap)}
                      </p>
                    )}
                    <label className="mt-2 block text-sm text-gray-600">
                      Harga jual baru
                      <InputUang
                        value={b.hargaBaru}
                        onChange={(nilai) => setRevisiJual((r) => (
                          r ? { ...r, baris: r.baris.map((row) => (row.kemasanId === b.kemasanId && row.satuan === b.satuan ? { ...row, hargaBaru: nilai } : row)) } : r
                        ))}
                        autoFocus={pesanan}
                        className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
                      />
                    </label>
                    {pesanan && revisiJual.saran != null && (
                      <button
                        type="button"
                        onClick={() => setRevisiJual((r) => (
                          r ? { ...r, baris: r.baris.map((row) => (row.satuan.toLowerCase() === r.satuanPesanan.toLowerCase() ? { ...row, hargaBaru: String(r.saran) } : row)) } : r
                        ))}
                        className="mt-2 text-xs font-medium text-sky-800 hover:underline"
                      >
                        Pakai saran {formatRp(revisiJual.saran)}
                      </button>
                    )}
                    {!pesanan && ikut != null && (
                      <button
                        type="button"
                        onClick={() => setRevisiJual((r) => (
                          r ? { ...r, baris: r.baris.map((row) => (row.kemasanId === b.kemasanId && row.satuan === b.satuan ? { ...row, hargaBaru: String(ikut) } : row)) } : r
                        ))}
                        className="mt-2 text-xs font-medium text-sky-800 hover:underline"
                      >
                        Pakai {formatRp(ikut)}
                      </button>
                    )}
                  </div>
                );
              })}
              {revisiJual.baris.length > 1 && (
                <button type="button" onClick={sesuaikanSatuanLain} className="text-xs font-medium text-orange-800 hover:underline">
                  Sesuaikan satuan lain mengikuti konversi dari {revisiJual.satuanPesanan}
                </button>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-4">
              <button type="button" onClick={() => setRevisiJual(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700">
                Batal
              </button>
              <button
                type="button"
                onClick={() => { void simpanRevisiJual(); }}
                disabled={menyimpanJual || user?.latihan}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {menyimpanJual ? "Menyimpan..." : "Simpan harga jual"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {kartuProdukId && (() => {
        const item = produk.find((p) => p.id === kartuProdukId);
        if (!item) return null;
        return (
          <KartuStok
            barang={{
              id: item.id,
              nama: item.nama,
              kode_sku: item.kode_sku,
              stok: Number(item.stok),
              satuan: item.satuan?.nama || undefined,
            }}
            onTutup={() => setKartuProdukId(null)}
          />
        );
      })()}
      {bolehCetak && (
        <LembarPesanan
          beli={beli}
          nomor={nomor}
          tanggal={tanggal}
          pihak={pihak.find((p) => p.id === pihakId) ?? null}
          catatan={catatan}
          baris={baris}
          produk={produk}
          nilaiStokProgram={nilaiStokProgram}
        />
      )}
      {tambahBahan && createPortal(
        <ProdukModal
          editData={null}
          namaAwal={tambahBahan.nama}
          supplierAwal={pihak.find((p) => p.id === pihakId)?.nama ?? ""}
          kategoriList={kategoriProduk}
          satuanList={satuanProduk}
          lapisan="z-[80]"
          onClose={() => setTambahBahan(null)}
          onSaved={(produkId) => { void selesaiTambahBahan(produkId); }}
        />,
        document.body
      )}
    </div>
  );
}

function LembarPesanan({
  beli,
  nomor,
  tanggal,
  pihak,
  catatan,
  baris,
  produk,
  nilaiStokProgram,
}: {
  beli: boolean;
  nomor: string;
  tanggal: string;
  pihak: Pihak | null;
  catatan: string;
  baris: Baris[];
  produk: ProdukRingkas[];
  nilaiStokProgram: (b: Baris) => number | null;
}) {
  const isi = baris.filter((b) => b.produk_id && Number(b.qty) > 0);
  const identitas = {
    judul: beli ? "Pesanan Pembelian" : "Pesanan Penjualan",
    nomor,
    tanggal,
    pihakLabel: beli ? "Kepada supplier" : "Pelanggan",
    pihak: pihak?.nama || (beli ? "Supplier belum dipilih" : "Umum"),
    alamat: pihak?.alamat ?? undefined,
    telepon: pihak?.telepon ?? undefined,
    baris: isi.map((b) => {
      const item = produk.find((p) => p.id === b.produk_id);
      const jumlah = Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga);
      const stok = nilaiStokProgram(b);
      const fisik = b.stokFisik.trim() === "" ? null : Number(b.stokFisik.replace(",", "."));
      return {
        key: b.key,
        nama: item?.nama || "Barang",
        qty: `${Number(b.qty)}${b.satuan ? ` ${b.satuan}` : ""}`,
        harga: formatRp(angkaUang(b.harga)),
        jumlah: formatRp(jumlah),
        ...(beli ? {
          stokProgram: stok == null ? "—" : teksAngka(stok),
          stokFisik: fisik == null || Number.isNaN(fisik) ? "—" : teksAngka(fisik),
        } : {}),
      };
    }),
    total: isi.reduce((sum, b) => sum + Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga), 0),
    catatan,
  };
  return (
    <>
      <LembarCetak
        {...identitas}
        kelas="lembar-harga"
        kaki={beli ? "Stok program dari sistem. Stok fisik dari cek barang. Lembar ini untuk arsip toko." : "Pesanan ini belum mengurangi stok. Stok berkurang setelah masuk penjualan."}
      />
      <LembarCetak
        {...identitas}
        kelas="lembar-tanpa-harga"
        tanpaHarga
        total={0}
        kaki={beli ? "Mohon pesanan ini disiapkan dan dikirim sesuai rincian di atas. Harap konfirmasi bila ada barang yang tidak dapat dipenuhi." : "Pesanan ini belum mengurangi stok. Stok berkurang setelah masuk penjualan."}
      />
    </>
  );
}
