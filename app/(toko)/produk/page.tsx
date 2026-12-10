"use client";

import { useEffect, useRef, useState } from "react";
import InputUang from "@/components/InputUang";
import { supabase } from "@/lib/supabase";
import { hashPin, semua } from "@/lib/api";
import { pesanError } from "@/lib/format";
import { bolehLihatHargaBeli, bolehUbahMaster, useAuth } from "@/lib/auth";
import type { Produk, ProdukKemasan, KategoriProduk, Satuan } from "@/lib/types";
import { LencanaBarang, muatJejakBarang, tandaBarang, TombolSaringTanda, type JejakBarang, type SaringTanda } from "@/lib/tanda-barang";
import ProdukModal from "./ProdukModal";

type DaftarProduk = "aktif" | "nonaktif";

type BarisProduk = Produk & { supplierNama: string };

type BarisBeli = {
  produk_id: string;
  pembelian: { supplier: { nama: string } | null } | null;
};

function namaSupplier(peta: Map<string, Set<string>>, id: string) {
  const daftar = [...(peta.get(id) ?? [])].filter((nama) => nama.trim().toLowerCase() !== "tanpa supplier");
  if (daftar.length === 0) return "-";
  return daftar.sort((a, b) => a.localeCompare(b, "id")).join(", ");
}

function formatRp(n: number) {
  return "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
}

/** Markup dari harga beli. Null bila harga beli belum ada. */
function rasioMargin(jual: number, beli: number) {
  if (!(beli > 0) || !Number.isFinite(jual)) return null;
  return (jual - beli) / beli;
}

function TeksMargin({ jual, beli }: { jual: number; beli: number }) {
  const rasio = rasioMargin(jual, beli);
  if (rasio == null) return <span className="text-gray-400">-</span>;
  const teks = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(rasio * 100);
  return (
    <span className={rasio < 0 ? "font-semibold text-red-700" : "font-medium text-gray-900"}>
      {teks}%
    </span>
  );
}

type EditHarga = { produkId: string; kemasanId: string | null; nilai: string };

function kemasanUrut(p: Produk): ProdukKemasan[] {
  const daftar = p.kemasan ?? [];
  const stok = (p.satuan as Satuan | undefined)?.nama?.toLowerCase() ?? "";
  return [...daftar].sort((a, b) => {
    const au = a.satuan.toLowerCase() === stok ? 0 : 1;
    const bu = b.satuan.toLowerCase() === stok ? 0 : 1;
    return au - bu || a.satuan.localeCompare(b.satuan, "id");
  });
}

export default function ProdukPage() {
  const { user } = useAuth();
  const bolehUbah = bolehUbahMaster(user);
  const lihatBeli = bolehLihatHargaBeli(user);
  const [produkList, setProdukList] = useState<BarisProduk[]>([]);
  const [jejak, setJejak] = useState<JejakBarang | null>(null);
  const [saring, setSaring] = useState<SaringTanda | null>(null);
  const [daftar, setDaftar] = useState<DaftarProduk>("aktif");
  const [kategoriList, setKategoriList] = useState<KategoriProduk[]>([]);
  const [satuanList, setSatuanList] = useState<Satuan[]>([]);
  const [search, setSearch] = useState("");
  const [filterKategori, setFilterKategori] = useState("");
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editData, setEditData] = useState<Produk | null>(null);
  const [salinan, setSalinan] = useState(false);
  const [editHarga, setEditHarga] = useState<EditHarga | null>(null);
  const [pesanHarga, setPesanHarga] = useState("");
  const [pinTarget, setPinTarget] = useState<BarisProduk | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinSibuk, setPinSibuk] = useState(false);
  const [layarMeja, setLayarMeja] = useState(false);
  const hargaRef = useRef<EditHarga | null>(null);
  const lewatiBlur = useRef(false);
  const simpanKunci = useRef(false);

  async function fetchData() {
    setLoading(true);
    const toko = supabase.schema("toko");
    const [produk, referensiMentah, { data: kategori }, { data: satuan }, kemasan, beli] = await Promise.all([
      semua<Produk>((dari, sampai) =>
        toko
          .from("produk")
          .select("*, kategori_produk(id,nama), satuan(id,nama)")
          .eq("aktif", true)
          .order("nama")
          .range(dari, sampai)
      ),
      semua<Produk>((dari, sampai) =>
        toko
          .from("produk")
          .select("*, kategori_produk(id,nama), satuan(id,nama)")
          .eq("aktif", false)
          .order("nama")
          .range(dari, sampai)
      ).catch(() => [] as Produk[]),
      toko.from("kategori_produk").select("*").order("nama"),
      toko.from("satuan").select("*").order("nama"),
      semua<ProdukKemasan>((dari, sampai) =>
        toko
          .from("produk_kemasan")
          .select("id, produk_id, satuan, harga_jual, konversi")
          .order("produk_id")
          .range(dari, sampai)
      ).catch(() => [] as ProdukKemasan[]),
      semua<BarisBeli>((dari, sampai) =>
        toko
          .from("pembelian_item")
          .select("produk_id,pembelian(supplier(nama))")
          .order("id")
          .range(dari, sampai)
      ).catch(() => [] as BarisBeli[]),
    ]);
    const grup = new Map<string, ProdukKemasan[]>();
    for (const baris of kemasan) {
      const daftar = grup.get(baris.produk_id) ?? [];
      daftar.push(baris);
      grup.set(baris.produk_id, daftar);
    }
    const petaSupplier = new Map<string, Set<string>>();
    for (const baris of beli) {
      const nama = baris.pembelian?.supplier?.nama?.trim();
      if (!nama) continue;
      const ada = petaSupplier.get(baris.produk_id) ?? new Set<string>();
      ada.add(nama);
      petaSupplier.set(baris.produk_id, ada);
    }
    const gabung = [...produk, ...referensiMentah]
      .sort((a, b) => a.nama.localeCompare(b.nama, "id"));
    setProdukList(gabung.map((p) => ({
      ...p,
      kemasan: grup.get(p.id) ?? [],
      supplierNama: (p.nama_supplier ?? "").trim() || namaSupplier(petaSupplier, p.id),
    })));
    setKategoriList(kategori ?? []);
    setSatuanList(satuan ?? []);
    setLoading(false);
  }

  useEffect(() => { fetchData(); }, []);

  useEffect(() => {
    muatJejakBarang().then(setJejak).catch(() => {});
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const sinkron = () => setLayarMeja(mq.matches);
    sinkron();
    mq.addEventListener("change", sinkron);
    return () => mq.removeEventListener("change", sinkron);
  }, []);

  const cocok = produkList.filter((p) => {
    const kata = search.toLowerCase();
    const matchSearch = p.nama.toLowerCase().includes(kata) ||
      (p.kode_sku ?? "").toLowerCase().includes(kata) ||
      p.supplierNama.toLowerCase().includes(kata) ||
      (p.merek ?? "").toLowerCase().includes(kata) ||
      (p.spek ?? "").toLowerCase().includes(kata);
    const matchKategori = filterKategori ? p.kategori_id === filterKategori : true;
    return matchSearch && matchKategori;
  });
  const jumlahAktif = cocok.filter((p) => p.aktif !== false).length;
  const jumlahNonaktif = cocok.filter((p) => p.aktif === false).length;
  const filtered = cocok.filter((p) => {
    const dimatikan = p.aktif === false;
    if (daftar === "aktif" ? dimatikan : !dimatikan) return false;
    if (daftar !== "aktif" || !saring) return true;
    const tanda = tandaBarang(p, jejak);
    if (saring === "stok0" && !tanda.referensi) return false;
    if (saring === "stokAda" && !tanda.belumKeluar) return false;
    return true;
  });

  const jumlahSaring = (() => {
    if (!saring || !jejak) return null;
    return produkList.filter((p) => {
      if (p.aktif === false) return false;
      const tanda = tandaBarang(p, jejak);
      return saring === "stok0" ? tanda.referensi : tanda.belumKeluar;
    }).length;
  })();

  function handleTambah() {
    if (!bolehUbah) return;
    setEditData(null);
    setSalinan(false);
    setModalOpen(true);
  }

  function handleEdit(p: Produk) {
    if (!bolehUbah) return;
    setEditData(p);
    setSalinan(false);
    setModalOpen(true);
  }

  function handleDuplikat(p: Produk) {
    if (!bolehUbah || user?.latihan) return;
    setEditData(p);
    setSalinan(true);
    setModalOpen(true);
  }

  function mintaNonaktif(p: BarisProduk) {
    if (!bolehUbah || user?.latihan) return;
    setPin("");
    setPinError("");
    setPinTarget(p);
  }

  function batalNonaktif() {
    if (pinSibuk) return;
    setPinTarget(null);
    setPin("");
    setPinError("");
  }

  async function konfirmasiNonaktif() {
    if (!pinTarget || !user || pinSibuk || user.latihan) return;
    if (!pin.trim()) {
      setPinError("PIN wajib diisi");
      return;
    }
    setPinSibuk(true);
    setPinError("");
    const pinHash = await hashPin(pin.trim());
    const cek = await supabase.schema("toko").from("pengguna").select("pin_hapus_hash").eq("id", user.id).eq("peran", "admin").maybeSingle();
    if (cek.error) {
      setPinError(pesanError(cek.error.message));
      setPinSibuk(false);
      return;
    }
    const tersimpan = (cek.data as { pin_hapus_hash?: string | null } | null)?.pin_hapus_hash;
    if (!tersimpan) {
      setPinError("PIN hapus belum diatur. Atur di menu Akses & Akun.");
      setPinSibuk(false);
      return;
    }
    if (tersimpan !== pinHash) {
      setPinError("PIN salah");
      setPinSibuk(false);
      return;
    }
    const { error } = await supabase.schema("toko").from("produk").update({ aktif: false }).eq("id", pinTarget.id);
    setPinSibuk(false);
    if (error) {
      setPinError(error.message);
      return;
    }
    setPin("");
    setPinTarget(null);
    fetchData();
  }

  function mulaiHarga(p: BarisProduk, kemasanId: string | null, harga: number) {
    if (!bolehUbah || simpanKunci.current) return;
    const next = { produkId: p.id, kemasanId, nilai: String(Math.round(Number(harga) || 0)) };
    hargaRef.current = next;
    setEditHarga(next);
    setPesanHarga("");
  }

  function ubahHarga(nilai: string) {
    setEditHarga((sekarang) => {
      if (!sekarang) return sekarang;
      const next = { ...sekarang, nilai };
      hargaRef.current = next;
      return next;
    });
  }

  function batalHarga() {
    lewatiBlur.current = true;
    hargaRef.current = null;
    setEditHarga(null);
  }

  async function simpanHarga(p: BarisProduk) {
    if (lewatiBlur.current) {
      lewatiBlur.current = false;
      return;
    }
    const edit = hargaRef.current;
    if (!edit || edit.produkId !== p.id || simpanKunci.current) return;
    const angka = Math.round(Number(edit.nilai) || 0);
    const kemasan = edit.kemasanId ? (p.kemasan ?? []).find((k) => k.id === edit.kemasanId) : null;
    const sebelumnya = kemasan ? Math.round(Number(kemasan.harga_jual) || 0) : Math.round(Number(p.harga_jual) || 0);
    if (angka === sebelumnya) {
      hargaRef.current = null;
      setEditHarga(null);
      return;
    }
    simpanKunci.current = true;
    setPesanHarga("");
    const toko = supabase.schema("toko");
    const satuanStok = (p.satuan as Satuan | undefined)?.nama?.toLowerCase() ?? "";
    const kemasanDasar = (p.kemasan ?? []).filter((k) => k.satuan.toLowerCase() === satuanStok && (k.konversi == null || Number(k.konversi) === 1));
    let errorMessage = "";
    if (kemasan) {
      const { error } = await toko.from("produk_kemasan").update({ harga_jual: angka }).eq("id", kemasan.id);
      errorMessage = error?.message ?? "";
      const dasar = kemasan.satuan.toLowerCase() === satuanStok && (kemasan.konversi == null || Number(kemasan.konversi) === 1);
      if (!errorMessage && dasar) {
        const { error: errorProduk } = await toko.from("produk").update({ harga_jual: angka, updated_at: new Date().toISOString() }).eq("id", p.id);
        errorMessage = errorProduk?.message ?? "";
      }
    } else {
      const { error } = await toko.from("produk").update({ harga_jual: angka, updated_at: new Date().toISOString() }).eq("id", p.id);
      errorMessage = error?.message ?? "";
      if (!errorMessage && kemasanDasar.length === 1) {
        const { error: errorKemasan } = await toko.from("produk_kemasan").update({ harga_jual: angka }).eq("id", kemasanDasar[0].id);
        errorMessage = errorKemasan?.message ?? "";
      }
    }
    simpanKunci.current = false;
    if (errorMessage) {
      setPesanHarga(errorMessage);
      return;
    }
    setProdukList((daftar) => daftar.map((item) => {
      if (item.id !== p.id) return item;
      const kemasanBaru = (item.kemasan ?? []).map((k) => {
        if (kemasan && k.id === kemasan.id) return { ...k, harga_jual: angka };
        if (!kemasan && kemasanDasar.length === 1 && k.id === kemasanDasar[0].id) return { ...k, harga_jual: angka };
        return k;
      });
      const ubahUtama = !kemasan || (kemasan.satuan.toLowerCase() === satuanStok && (kemasan.konversi == null || Number(kemasan.konversi) === 1));
      return { ...item, harga_jual: ubahUtama ? angka : item.harga_jual, kemasan: kemasanBaru };
    }));
    hargaRef.current = null;
    setEditHarga(null);
  }

  function hargaJualTampil(p: BarisProduk, kemasanId: string | null, tersimpan: number) {
    if (editHarga?.produkId === p.id && editHarga.kemasanId === kemasanId) {
      const draf = Number(String(editHarga.nilai).replace(",", "."));
      if (Number.isFinite(draf)) return draf;
    }
    return Number(tersimpan) || 0;
  }

  function tampilHarga(p: BarisProduk, kemasan: ProdukKemasan | null, harga: number, satuanLabel: string, editorAktif: boolean) {
    const kemasanId = kemasan?.id ?? null;
    const aktif = editorAktif && editHarga?.produkId === p.id && editHarga.kemasanId === kemasanId;
    if (!bolehUbah) {
      return <span>{satuanLabel}{formatRp(harga)}</span>;
    }
    if (aktif) {
      return (
        <span className="inline-flex items-center justify-end gap-1">
          {satuanLabel && <span>{satuanLabel}</span>}
          <InputUang
            autoFocus
            value={editHarga.nilai}
            onChange={ubahHarga}
            onBlur={() => { void simpanHarga(p); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                (e.currentTarget as HTMLInputElement).blur();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                batalHarga();
              }
            }}
            className="w-28 rounded border border-orange-300 bg-white px-2 py-1 text-right text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-400"
            aria-label={`Harga jual ${p.nama}${kemasan ? ` ${kemasan.satuan}` : ""}`}
          />
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={() => mulaiHarga(p, kemasanId, harga)}
        className="rounded px-1 text-right font-semibold text-gray-900 hover:bg-orange-50 hover:text-orange-700"
        title="Klik untuk ubah harga jual"
      >
        {satuanLabel}{formatRp(harga)}
      </button>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">Produk</h1>
        {bolehUbah && (
          <button
            onClick={handleTambah}
            className="rounded-lg bg-orange-600 px-4 py-3 text-base font-semibold text-white hover:bg-orange-700 sm:py-2 sm:text-sm"
          >
            + Tambah Produk
          </button>
        )}
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="text"
          placeholder="Cari nama, SKU, atau supplier..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-400 sm:w-64"
        />
        <select
          value={filterKategori}
          onChange={(e) => setFilterKategori(e.target.value)}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-400 sm:w-auto"
        >
          <option value="">Semua Kategori</option>
          {kategoriList.map((k) => (
            <option key={k.id} value={k.id}>{k.nama}</option>
          ))}
        </select>
      </div>
      <div className="mb-4 flex gap-1 border-b border-gray-200">
        <button
          type="button"
          onClick={() => { setDaftar("aktif"); setSaring(null); }}
          className={`border-b-2 px-5 py-2.5 text-sm font-medium transition-colors ${
            daftar === "aktif" ? "border-orange-500 text-orange-600" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          Produk aktif · {jumlahAktif.toLocaleString("id-ID")}
        </button>
        <button
          type="button"
          onClick={() => { setDaftar("nonaktif"); setSaring(null); }}
          className={`border-b-2 px-5 py-2.5 text-sm font-medium transition-colors ${
            daftar === "nonaktif" ? "border-orange-500 text-orange-600" : "border-transparent text-gray-500 hover:text-gray-700"
          }`}
        >
          Dinonaktifkan · {jumlahNonaktif.toLocaleString("id-ID")}
        </button>
      </div>
      {daftar === "aktif" && (
        <TombolSaringTanda nilai={saring} onUbah={setSaring} jumlah={jumlahSaring} />
      )}
      {daftar === "aktif" && saring && jejak == null && (
        <p className="mb-3 text-sm text-gray-500">Membaca riwayat transaksi semua bahan...</p>
      )}
      {bolehUbah && (
        <p className="mb-3 text-sm font-medium text-gray-700">Klik angka di kolom Harga Jual untuk mengubahnya. Enter menyimpan, Esc membatalkan.</p>
      )}
      {pesanHarga && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{pesanHarga}</p>}

      {loading ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-base font-medium text-gray-800">Memuat data...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-base font-medium text-gray-800">
          {daftar === "aktif" ? "Tidak ada produk aktif" : "Tidak ada produk yang dinonaktifkan"}
        </div>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {filtered.map((p) => {
              const kemasan = kemasanUrut(p);
              const satuan = kemasan.length > 1
                ? kemasan.map((k) => k.satuan).join(", ")
                : (p.satuan as Satuan)?.nama ?? "-";
              const tanda = tandaBarang(p, jejak);
              return (
                <article key={p.id} className={`rounded-xl border p-4 ${tanda.belumKeluar ? "border-red-200 bg-red-50" : tanda.referensi ? "border-amber-200 bg-amber-50" : p.aktif === false ? "border-gray-300 bg-gray-50" : "border-gray-200 bg-white"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-bold leading-snug text-gray-900">
                        {p.nama}
                        <LencanaBarang
                          referensi={tanda.referensi}
                          belumKeluar={tanda.belumKeluar}
                          onSaring={(jenis) => setSaring((sekarang) => sekarang === jenis ? null : jenis)}
                        />
                        {p.aktif === false && (
                          <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-bold text-gray-700">Nonaktif</span>
                        )}
                      </p>
                      {(p.merek || p.spek) && (
                        <p className="mt-1 text-sm font-medium text-gray-800">{[p.merek, p.spek].filter(Boolean).join(" · ")}</p>
                      )}
                      <p className="mt-1 text-sm font-semibold text-gray-800">{p.kode_sku ?? "-"}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-sm font-medium text-gray-800">
                    {(p.kategori_produk as KategoriProduk)?.nama ?? "-"} · {satuan}
                  </p>
                  <p className="mt-1 text-sm font-medium text-gray-800">Supplier {p.supplierNama}</p>
                  <div className="mt-2 text-sm font-semibold text-gray-900">
                    {kemasan.length > 1 ? (
                      <div className="space-y-1">
                        {kemasan.map((k) => {
                          const konv = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
                          return (
                            <p key={k.id} className="flex flex-wrap items-center gap-x-1">
                              {lihatBeli && <span>beli {formatRp(Number(p.harga_beli) * konv)} · </span>}
                              {tampilHarga(p, k, k.harga_jual, `${k.satuan} · `, !layarMeja)}
                              {lihatBeli && (
                                <span>
                                  {" · "}
                                  <TeksMargin jual={hargaJualTampil(p, k.id, k.harga_jual)} beli={Number(p.harga_beli) * konv} />
                                </span>
                              )}
                            </p>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="flex flex-wrap items-center gap-x-1">
                        {lihatBeli && <span>Beli {formatRp(p.harga_beli)} · </span>}
                        {tampilHarga(p, null, p.harga_jual, "Jual ", !layarMeja)}
                        {lihatBeli && (
                          <span>
                            {" · "}
                            <TeksMargin jual={hargaJualTampil(p, null, p.harga_jual)} beli={Number(p.harga_beli)} />
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                  {p.punya_varian && (
                    <p className="mt-2 inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">Punya varian</p>
                  )}
                  {bolehUbah && (
                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={() => handleEdit(p)}
                        className="flex-1 rounded-lg border border-orange-200 bg-orange-50 py-2.5 text-sm font-semibold text-orange-700"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDuplikat(p)}
                        className="flex-1 rounded-lg border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-800"
                      >
                        Duplikat
                      </button>
                      {p.aktif && (
                        <button
                          onClick={() => mintaNonaktif(p)}
                          className="flex-1 rounded-lg border border-red-200 bg-red-50 py-2.5 text-sm font-semibold text-red-700"
                        >
                          Nonaktif
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold text-gray-900">Kode SKU</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-900">Nama Produk</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-900">Supplier</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-900">Kategori</th>
                  <th className="px-4 py-3 text-left font-semibold text-gray-900">Satuan</th>
                  {lihatBeli && <th className="px-4 py-3 text-right font-semibold text-gray-900">Harga Beli</th>}
                  <th className="px-4 py-3 text-right font-semibold text-gray-900">Harga Jual</th>
                  {lihatBeli && <th className="px-4 py-3 text-right font-semibold text-gray-900">Margin</th>}
                  <th className="px-4 py-3 text-center font-semibold text-gray-900">Varian</th>
                  {bolehUbah && <th className="px-4 py-3 text-right font-semibold text-gray-900">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((p) => {
                  const kemasan = kemasanUrut(p);
                  const tanda = tandaBarang(p, jejak);
                  return (
                    <tr key={p.id} className={tanda.belumKeluar ? "bg-red-50 hover:bg-red-100" : tanda.referensi ? "bg-amber-50 hover:bg-amber-100" : p.aktif === false ? "bg-gray-50 hover:bg-gray-100" : "hover:bg-gray-50"}>
                      <td className="px-4 py-3 font-mono text-sm font-medium text-gray-800">{p.kode_sku ?? "-"}</td>
                      <td className="px-4 py-3 font-semibold text-gray-900">
                        <span className="inline-flex flex-wrap items-center">
                          {p.nama}
                          <LencanaBarang
                          referensi={tanda.referensi}
                          belumKeluar={tanda.belumKeluar}
                          onSaring={(jenis) => setSaring((sekarang) => sekarang === jenis ? null : jenis)}
                        />
                          {p.aktif === false && (
                            <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-bold text-gray-700">Nonaktif</span>
                          )}
                        </span>
                        {(p.merek || p.spek) && (
                          <p className="mt-0.5 text-xs font-medium text-gray-600">{[p.merek, p.spek].filter(Boolean).join(" · ")}</p>
                        )}
                      </td>
                      <td className="max-w-[16rem] px-4 py-3 text-gray-800">{p.supplierNama}</td>
                      <td className="px-4 py-3 text-gray-800">
                        {(p.kategori_produk as KategoriProduk)?.nama ?? "-"}
                      </td>
                      <td className="px-4 py-3 text-gray-800">
                        {kemasan.length > 1
                          ? kemasan.map((k) => k.satuan).join(", ")
                          : (p.satuan as Satuan)?.nama ?? "-"}
                      </td>
                      {lihatBeli && (
                        <td className="px-4 py-3 text-right font-medium text-gray-900">
                          {kemasan.length > 1 ? (
                            <div className="space-y-0.5">
                              {kemasan.map((k) => {
                                const konv = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
                                return (
                                  <div key={k.id}>
                                    {k.satuan} · {formatRp(Number(p.harga_beli) * konv)}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            formatRp(p.harga_beli)
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right font-medium text-gray-900">
                        {kemasan.length > 1 ? (
                          <div className="space-y-0.5">
                            {kemasan.map((k) => (
                              <div key={k.id}>
                                {tampilHarga(p, k, k.harga_jual, `${k.satuan} · `, layarMeja)}
                              </div>
                            ))}
                          </div>
                        ) : (
                          tampilHarga(p, null, p.harga_jual, "", layarMeja)
                        )}
                      </td>
                      {lihatBeli && (
                        <td className="px-4 py-3 text-right">
                          {kemasan.length > 1 ? (
                            <div className="space-y-0.5">
                              {kemasan.map((k) => {
                                const konv = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
                                const jual = hargaJualTampil(p, k.id, k.harga_jual);
                                return (
                                  <div key={k.id}>
                                    <TeksMargin jual={jual} beli={Number(p.harga_beli) * konv} />
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <TeksMargin jual={hargaJualTampil(p, null, p.harga_jual)} beli={Number(p.harga_beli)} />
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3 text-center">
                        {p.punya_varian ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">Ya</span>
                        ) : (
                          <span className="text-gray-700">-</span>
                        )}
                      </td>
                      {bolehUbah && (
                        <td className="px-4 py-3 text-right">
                          <button
                            onClick={() => handleEdit(p)}
                            className="mr-3 text-sm font-semibold text-orange-700 hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDuplikat(p)}
                            className="mr-3 text-sm font-semibold text-gray-800 hover:underline"
                          >
                            Duplikat
                          </button>
                          {p.aktif && (
                            <button
                              onClick={() => mintaNonaktif(p)}
                              className="text-sm font-semibold text-red-700 hover:underline"
                            >
                              Nonaktif
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {pinTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="font-semibold text-gray-900">Nonaktifkan produk</h2>
            <p className="mt-2 text-sm text-gray-600">
              {pinTarget.nama} pindah ke daftar Dinonaktifkan, dan hilang dari persediaan serta pesanan baru. Nota yang sudah tercatat tetap ada.
            </p>
            <p className="mt-3 text-xs text-gray-500">PIN hapus, bukan kata sandi masuk. Atur di Akses & Akun.</p>
            {pinError && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{pinError}</p>}
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void konfirmasiNonaktif(); } }}
              autoFocus
              autoComplete="off"
              placeholder="PIN hapus"
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={batalNonaktif} disabled={pinSibuk} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                Batal
              </button>
              <button type="button" onClick={() => { void konfirmasiNonaktif(); }} disabled={pinSibuk || !pin.trim() || user?.latihan} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                {pinSibuk ? "Memeriksa..." : "Nonaktifkan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <ProdukModal
          editData={editData}
          salinan={salinan}
          kategoriList={kategoriList}
          satuanList={satuanList}
          onClose={() => { setModalOpen(false); setSalinan(false); }}
          onSaved={() => { setModalOpen(false); setSalinan(false); fetchData(); }}
        />
      )}
    </div>
  );
}
