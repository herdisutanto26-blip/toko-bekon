"use client";

import { useEffect, useRef, useState } from "react";
import InputUang from "@/components/InputUang";
import { supabase } from "@/lib/supabase";
import type { Produk, ProdukKemasan, KategoriProduk, Satuan } from "@/lib/types";

function huruf(kata: string) {
  return kata
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 2);
}

function kodeDariNama(nama: string) {
  const kata = nama.trim().split(/\s+/).map(huruf).filter((bagian) => bagian.length > 0);
  if (kata.length === 0) return "";
  if (kata.length === 1) {
    const penuh = nama.trim().split(/\s+/)[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
    return penuh.slice(0, 4);
  }
  return `${kata[0]}${kata[1]}`;
}

async function buatSku(nama: string) {
  const kode = kodeDariNama(nama);
  if (kode.length < 2) return "";
  const toko = supabase.schema("toko");
  const { count } = await toko.from("produk").select("id", { count: "exact", head: true });
  let nomor = (count ?? 0) + 1;
  for (let i = 0; i < 30; i += 1) {
    const sku = `${kode}.${String(nomor).padStart(4, "0")}`;
    const { data } = await toko.from("produk").select("id").eq("kode_sku", sku).limit(1);
    if (!data?.length) return sku;
    nomor += 1;
  }
  return `${kode}.${nomor}`;
}

function ambilLabel(teks: string, label: string) {
  const re = new RegExp(`\\b${label}\\s*:\\s*([^\\n]+?)(?=\\s*(?:merek|supplier)\\s*:|$)`, "i");
  const ketemu = teks.match(re);
  if (!ketemu || ketemu.index == null) return { nilai: "", sisa: teks };
  const nilai = ketemu[1].replace(/[.\s]+$/, "").trim();
  const sisa = `${teks.slice(0, ketemu.index)} ${teks.slice(ketemu.index + ketemu[0].length)}`.replace(/\s{2,}/g, " ").trim();
  return { nilai, sisa };
}

function pisahCatatan(teks: string) {
  const supplier = ambilLabel(teks, "supplier");
  const merek = ambilLabel(supplier.sisa, "merek");
  const sisa = merek.sisa.replace(/^[.\s]+|[.\s]+$/g, "").trim();
  const ada = Boolean(merek.nilai || supplier.nilai);
  return {
    merek: merek.nilai,
    supplier: supplier.nilai,
    spek: ada ? sisa : "",
    keterangan: ada ? "" : teks.trim(),
  };
}

type BarisKemasan = {
  kunci: string;
  id: string | null;
  satuan: string;
  harga: number;
  konversi: string;
  isi: string;
};

type Props = {
  editData: Produk | null;
  kategoriList: KategoriProduk[];
  satuanList: Satuan[];
  namaAwal?: string;
  supplierAwal?: string;
  lapisan?: string;
  salinan?: boolean;
  onClose: () => void;
  onSaved: (produkId: string) => void;
};

function teksDesimal(nilai: number) {
  if (!Number.isFinite(nilai)) return "";
  return nilai.toLocaleString("id-ID", { maximumFractionDigits: 6, useGrouping: false });
}

function parseDesimal(teks: string) {
  const t = teks.trim().replace(/\s/g, "").replace(",", ".");
  if (!t || t === "." || t === "-") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function barisKemasan(k: ProdukKemasan): BarisKemasan {
  const konv = Number(k.konversi) > 0 ? Number(k.konversi) : 1;
  return {
    kunci: k.id,
    id: k.id,
    satuan: k.satuan,
    harga: Math.round(Number(k.harga_jual) || 0),
    konversi: teksDesimal(konv),
    isi: teksDesimal(1 / konv),
  };
}

function kemasanAwal(editData: Produk | null, salinan = false): BarisKemasan[] {
  return [...(editData?.kemasan ?? [])]
    .sort((a, b) => a.satuan.localeCompare(b.satuan, "id"))
    .map((k) => {
      const baris = barisKemasan(k);
      if (!salinan) return baris;
      return { ...baris, id: null, kunci: crypto.randomUUID() };
    });
}

function nilaiAwal(editData: Produk | null, namaAwal = "", supplierAwal = "", salinan = false) {
  const pecah = pisahCatatan(editData?.keterangan ?? "");
  const sudahAda = Boolean(editData?.merek || editData?.spek || editData?.nama_supplier);
  return {
    kode_sku: salinan ? "" : (editData?.kode_sku ?? ""),
    nama: editData?.nama ?? namaAwal,
    merek: editData?.merek || pecah.merek,
    spek: editData?.spek || pecah.spek,
    nama_supplier: editData?.nama_supplier || pecah.supplier || supplierAwal,
    kategori_id: editData?.kategori_id ?? "",
    satuan_id: editData?.satuan_id ?? "",
    harga_beli: editData?.harga_beli ?? 0,
    harga_jual: editData?.harga_jual ?? 0,
    stok_minimum: editData?.stok_minimum ?? 0,
    stok: salinan ? 0 : (editData?.stok ?? 0),
    punya_varian: editData?.punya_varian ?? false,
    keterangan: sudahAda ? (editData?.keterangan ?? "") : pecah.keterangan,
  };
}

function KemasanForm({
  kemasan,
  namaStok,
  hargaStok,
  satuanPilihan,
  onUbah,
  onHargaStok,
  onTambah,
  onHapus,
}: {
  kemasan: BarisKemasan[];
  namaStok: string;
  hargaStok: number;
  satuanPilihan: string[];
  onUbah: (kunci: string, bagian: Partial<BarisKemasan>) => void;
  onHargaStok: (nilai: number) => void;
  onTambah: () => void;
  onHapus: (kunci: string) => void;
}) {
  const urut = [...kemasan].sort((a, b) => {
    const dasar = (satuan: string) => (namaStok && satuan.trim().toLowerCase() === namaStok.toLowerCase() ? 0 : 1);
    return dasar(a.satuan) - dasar(b.satuan) || a.satuan.localeCompare(b.satuan, "id");
  });

  return (
    <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-3">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-gray-900">Kemasan dan konversi</p>
          <p className="mt-0.5 text-xs text-orange-950">
            Stok gudang tetap di {namaStok || "satuan yang dipilih"} dan angka stok yang sudah tercatat tidak ikut berubah. Ubah isi atau harga di sini kalau ada revisi. Contoh: 1 sak = 40 kg.
          </p>
        </div>
        <button type="button" onClick={onTambah} className="shrink-0 text-sm font-medium text-orange-700">
          Tambah
        </button>
      </div>
      {urut.length === 0 && (
        <p className="text-sm text-gray-600">Belum ada kemasan lain. Tambah kalau barang ini dijual dalam lebih dari satu satuan.</p>
      )}
      <div className="space-y-3">
        {urut.map((row) => {
          const dasar = namaStok !== "" && row.satuan.trim().toLowerCase() === namaStok.toLowerCase();
          const nama = row.satuan.trim() || "kemasan";
          return (
            <div key={row.kunci} className="rounded-lg border border-orange-100 bg-white px-3 py-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">Satuan</label>
                  <input
                    value={row.satuan}
                    list="daftar-satuan-kemasan"
                    autoFocus={row.id == null && row.satuan === ""}
                    onChange={(e) => onUbah(row.kunci, { satuan: e.target.value })}
                    placeholder="contoh: rol"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">Harga jual</label>
                  <InputUang
                    value={dasar ? hargaStok : row.harga}
                    onChange={(nilai) => {
                      const angka = nilai === "" ? 0 : Number(nilai);
                      if (dasar) onHargaStok(angka);
                      else onUbah(row.kunci, { harga: angka });
                    }}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
              </div>
              {!row.satuan.trim() ? (
                <p className="mt-2 text-xs text-gray-600">
                  Isi nama satuan lain dulu, misalnya rol. Setelah itu isi konversinya. Contoh: 1 rol = 100 {namaStok || "satuan stok"}.
                </p>
              ) : dasar ? (
                <p className="mt-2 text-xs text-gray-600">Satuan stok. 1 {nama} = 1 stok gudang. Harga jual di atas ikut harga jual utama.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  <label className="flex items-center gap-2 text-sm text-gray-800">
                    <span className="shrink-0">1 {nama} =</span>
                    <input
                      value={row.konversi}
                      inputMode="decimal"
                      onChange={(e) => {
                        const konversi = e.target.value;
                        const n = parseDesimal(konversi);
                        onUbah(row.kunci, { konversi, isi: n != null && n > 0 ? teksDesimal(1 / n) : row.isi });
                      }}
                      className="w-24 rounded-lg border border-gray-300 px-2 py-1.5 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <span className="shrink-0">{namaStok || "satuan stok"}</span>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-800">
                    <span className="shrink-0">1 {namaStok || "satuan stok"} =</span>
                    <input
                      value={row.isi}
                      inputMode="decimal"
                      onChange={(e) => {
                        const isi = e.target.value;
                        const n = parseDesimal(isi);
                        onUbah(row.kunci, { isi, konversi: n != null && n > 0 ? teksDesimal(1 / n) : row.konversi });
                      }}
                      className="w-24 rounded-lg border border-gray-300 px-2 py-1.5 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <span className="shrink-0">{nama}</span>
                  </label>
                </div>
              )}
              {!dasar && (
                <button type="button" onClick={() => onHapus(row.kunci)} className="mt-2 text-xs text-red-600">
                  Hapus kemasan
                </button>
              )}
            </div>
          );
        })}
      </div>
      <datalist id="daftar-satuan-kemasan">
        {satuanPilihan.map((nama) => <option key={nama} value={nama} />)}
      </datalist>
    </div>
  );
}

export default function ProdukModal({ editData, kategoriList, satuanList, namaAwal = "", supplierAwal = "", lapisan = "z-50", salinan = false, onClose, onSaved }: Props) {
  const [form, setForm] = useState(() => nilaiAwal(editData, namaAwal, supplierAwal, salinan));
  const [kemasan, setKemasan] = useState<BarisKemasan[]>(() => kemasanAwal(editData, salinan));
  const [supplierPilihan, setSupplierPilihan] = useState<string[]>([]);
  const produkIdTersimpan = useRef<string | null>(salinan ? null : (editData?.id ?? null));
  const [saving, setSaving] = useState(false);
  const [generatingSku, setGeneratingSku] = useState(false);
  const [error, setError] = useState("");
  const skuOtomatis = useRef(salinan ? "" : (editData?.kode_sku ?? ""));
  const skuTerkunci = useRef(!salinan && Boolean(editData?.kode_sku));
  const kemasanAsal = salinan ? [] : (editData?.kemasan ?? []);

  useEffect(() => {
    supabase.schema("toko").from("supplier").select("nama").eq("aktif", true).order("nama").limit(1000)
      .then(({ data }) => setSupplierPilihan(((data ?? []) as { nama: string }[]).map((row) => row.nama).filter(Boolean)));
  }, []);

  useEffect(() => {
    if (skuTerkunci.current) return;
    let batal = false;
    const timer = setTimeout(() => {
      buatSku(form.nama).then((sku) => {
        if (batal || !sku || skuTerkunci.current) return;
        skuOtomatis.current = sku;
        setForm((sekarang) => ({ ...sekarang, kode_sku: sku }));
      });
    }, 400);
    return () => {
      batal = true;
      clearTimeout(timer);
    };
  }, [form.nama]);

  async function handleGenerateSKU() {
    setGeneratingSku(true);
    setError("");
    const sku = await buatSku(form.nama);
    setGeneratingSku(false);
    if (!sku) { setError("Isi nama produk dulu, minimal dua huruf"); return; }
    skuOtomatis.current = sku;
    skuTerkunci.current = false;
    set("kode_sku", sku);
  }

  function set(key: string, value: unknown) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function ubahKemasan(kunci: string, bagian: Partial<BarisKemasan>) {
    setKemasan((daftar) => daftar.map((row) => (row.kunci === kunci ? { ...row, ...bagian } : row)));
  }

  async function simpanKemasan(produkId: string, namaStok: string) {
    const toko = supabase.schema("toko");
    if (kemasan.some((row) => !row.satuan.trim())) {
      return "Nama satuan kemasan masih kosong. Isi misalnya rol, atau klik Hapus kemasan kalau baris itu tidak dipakai.";
    }
    const siap = kemasan
      .map((row) => ({
        ...row,
        satuan: row.satuan.trim(),
        konv: parseDesimal(row.konversi),
      }))
      .filter((row) => row.satuan);
    const dasarAda = siap.some((row) => row.satuan.toLowerCase() === namaStok.toLowerCase());
    if (namaStok && siap.length > 0 && !dasarAda) {
      siap.unshift({
        kunci: "dasar-otomatis",
        id: null,
        satuan: namaStok,
        harga: Number(form.harga_jual),
        konversi: "1",
        isi: "1",
        konv: 1,
      });
    }
    const hanyaDasar = siap.length === 1
      && siap[0].satuan.toLowerCase() === namaStok.toLowerCase()
      && siap[0].id == null
      && kemasanAsal.length === 0;
    if (siap.length === 0 || hanyaDasar) {
      const hapusKosong = kemasanAsal.map((row) => row.id);
      if (hapusKosong.length === 0) return "";
      const { error } = await toko.from("produk_kemasan").delete().in("id", hapusKosong);
      return error?.message ?? "";
    }
    const nama = siap.map((row) => row.satuan.toLowerCase());
    if (new Set(nama).size !== nama.length) return "Satuan kemasan tidak boleh sama.";
    for (const row of siap) {
      const dasar = namaStok !== "" && row.satuan.toLowerCase() === namaStok.toLowerCase();
      if (!dasar && !(row.konv != null && row.konv > 0)) return `Isi konversi untuk ${row.satuan}.`;
      const payload = {
        produk_id: produkId,
        satuan: row.satuan,
        harga_jual: dasar ? Number(form.harga_jual) : Number(row.harga) || 0,
        konversi: dasar ? 1 : Math.round((row.konv as number) * 1e6) / 1e6,
      };
      const { error } = row.id
        ? await toko.from("produk_kemasan").update(payload).eq("id", row.id)
        : await toko.from("produk_kemasan").insert(payload);
      if (error) {
        return /produk_kemasan|schema cache|PGRST204/i.test(error.message)
          ? "Tabel kemasan belum ada. Jalankan supabase/produk-kemasan.sql di SQL Editor, lalu simpan lagi."
          : error.message;
      }
    }
    const tetap = new Set(siap.map((row) => row.id).filter(Boolean));
    const hapus = kemasanAsal.map((row) => row.id).filter((id) => !tetap.has(id));
    if (hapus.length === 0) return "";
    const { error } = await toko.from("produk_kemasan").delete().in("id", hapus);
    return error?.message ?? "";
  }

  async function handleSave() {
    if (!form.nama.trim()) { setError("Nama produk wajib diisi"); return; }
    setSaving(true);
    setError("");

    const kode = form.kode_sku.trim() || await buatSku(form.nama);
    const payload = {
      kode_sku: kode || null,
      nama: form.nama.trim(),
      merek: form.merek.trim() || null,
      spek: form.spek.trim() || null,
      nama_supplier: form.nama_supplier.trim() || null,
      kategori_id: form.kategori_id || null,
      satuan_id: form.satuan_id || null,
      harga_beli: Number(form.harga_beli),
      harga_jual: Number(form.harga_jual),
      stok_minimum: Number(form.stok_minimum),
      ...(editData && !salinan ? {} : { stok: Number(form.stok) }),
      punya_varian: form.punya_varian,
      keterangan: form.keterangan.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const toko = supabase.schema("toko");
    let produkId = produkIdTersimpan.current;
    const { error: err } = produkId
      ? await toko.from("produk").update(payload).eq("id", produkId)
      : await toko.from("produk").insert(payload).select("id").single().then((hasil) => {
          produkId = hasil.data?.id ?? null;
          return { error: hasil.error };
        });

    if (err || !produkId) {
      setSaving(false);
      setError(err && /merek|spek|nama_supplier|schema cache|PGRST204/i.test(err.message)
        ? "Kolom merek, spek, dan supplier belum ada di database. Jalankan file supabase/produk-merek.sql di SQL Editor Supabase, lalu simpan lagi."
        : err?.message || "Produk gagal disimpan.");
      return;
    }
    produkIdTersimpan.current = produkId;
    const namaStok = satuanList.find((s) => s.id === form.satuan_id)?.nama.trim() ?? "";
    const gagalKemasan = await simpanKemasan(produkId, namaStok);
    setSaving(false);
    if (gagalKemasan) {
      setError(gagalKemasan);
      return;
    }
    onSaved(produkId);
  }

  return (
    <div className={`fixed inset-0 ${lapisan} flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4`}>
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <div>
            <h2 className="font-semibold text-gray-900">
              {salinan ? "Duplikat Produk" : editData ? "Edit Produk" : "Tambah Produk"}
            </h2>
            {salinan && (
              <p className="mt-1 text-xs text-gray-600">
                Disalin dari {editData?.nama}. Ubah nama supaya tidak sama dengan barang asal. Stok mulai dari 0 dan SKU dibuat baru. Barang asal tidak berubah.
              </p>
            )}
          </div>
          <button onClick={onClose} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-5">
          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-900">Nama Produk *</label>
            <input
              value={form.nama}
              onChange={(e) => set("nama", e.target.value)}
              placeholder="Nama produk"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Merek</label>
              <input
                value={form.merek}
                onChange={(e) => set("merek", e.target.value)}
                placeholder="aplus"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Supplier</label>
              <input
                value={form.nama_supplier}
                onChange={(e) => set("nama_supplier", e.target.value)}
                list="daftar-supplier"
                placeholder="Nama supplier"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <datalist id="daftar-supplier">
                {supplierPilihan.map((nama) => <option key={nama} value={nama} />)}
              </datalist>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-900">Spek</label>
            <input
              value={form.spek}
              onChange={(e) => set("spek", e.target.value)}
              placeholder="Ukuran, tipe, atau warna"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-900">Kode SKU</label>
            <div className="flex gap-2">
              <input
                value={form.kode_sku}
                onChange={(e) => {
                  skuTerkunci.current = true;
                  set("kode_sku", e.target.value);
                }}
                placeholder="Terisi otomatis dari nama"
                className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
              <button
                type="button"
                onClick={handleGenerateSKU}
                disabled={generatingSku}
                className="px-3 py-2 text-xs font-medium bg-gray-100 border border-gray-300 rounded-lg hover:bg-gray-200 disabled:opacity-50 whitespace-nowrap"
              >
                {generatingSku ? "..." : "Buat SKU"}
              </button>
            </div>
            <p className="mt-1 text-sm font-medium text-gray-700">2 huruf kata pertama + 2 huruf kata kedua, titik, lalu nomor urut. Contoh aplus gipsum menjadi apgi.2218</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Kategori</label>
              <select
                value={form.kategori_id}
                onChange={(e) => set("kategori_id", e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                <option value="">-- Pilih Kategori --</option>
                {kategoriList.map((k) => (
                  <option key={k.id} value={k.id}>{k.nama}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Satuan</label>
              <select
                value={form.satuan_id}
                onChange={(e) => set("satuan_id", e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                <option value="">-- Pilih Satuan --</option>
                {satuanList.map((s) => (
                  <option key={s.id} value={s.id}>{s.nama}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Harga Beli</label>
              <InputUang
                value={form.harga_beli}
                onChange={(nilai) => set("harga_beli", nilai === "" ? 0 : Number(nilai))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Harga Jual</label>
              <InputUang
                value={form.harga_jual}
                onChange={(nilai) => set("harga_jual", nilai === "" ? 0 : Number(nilai))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-right text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">Stok Minimum</label>
              <input
                type="number"
                value={form.stok_minimum}
                onChange={(e) => set("stok_minimum", e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-semibold text-gray-900">
                {editData && !salinan ? "Stok saat ini" : "Stok awal"}
              </label>
              <input
                type="number"
                value={form.stok}
                onChange={(e) => set("stok", e.target.value)}
                readOnly={!!editData && !salinan}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 read-only:bg-gray-50"
              />
              {editData && !salinan && <p className="mt-1 text-xs text-gray-500">Perubahan stok dicatat di menu Persediaan.</p>}
            </div>
          </div>

          <KemasanForm
            kemasan={kemasan}
            namaStok={satuanList.find((s) => s.id === form.satuan_id)?.nama.trim() ?? ""}
            hargaStok={Number(form.harga_jual) || 0}
            satuanPilihan={satuanList.map((s) => s.nama)}
            onUbah={ubahKemasan}
            onHargaStok={(nilai) => set("harga_jual", nilai)}
            onTambah={() => setKemasan((daftar) => [...daftar, {
              kunci: crypto.randomUUID(),
              id: null,
              satuan: "",
              harga: 0,
              konversi: "",
              isi: "",
            }])}
            onHapus={(kunci) => setKemasan((daftar) => daftar.filter((row) => row.kunci !== kunci))}
          />

          <div>
            <label className="mb-1 block text-sm font-semibold text-gray-900">Keterangan</label>
            <textarea
              value={form.keterangan}
              onChange={(e) => set("keterangan", e.target.value)}
              rows={2}
              placeholder="Catatan lain. Merek, spek, dan supplier diisi di kolomnya sendiri."
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.punya_varian}
              onChange={(e) => set("punya_varian", e.target.checked)}
              className="w-4 h-4 accent-orange-600"
            />
            <span className="text-sm text-gray-700">Produk ini punya varian (warna, ukuran, dll)</span>
          </label>
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-gray-200 px-5 py-4">
          {error && <p className="mb-3 text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}
          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Batal
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 text-sm bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
