"use client";

import { useEffect, useState } from "react";
import { LembarCetak, RekapDaftar, TombolCetak } from "@/components/Cetak";
import { db, rpc, semua } from "@/lib/api";
import { formatRp, labelProyek, sisaTagihan, todayIso } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import SaringTanggal from "@/components/SaringTanggal";
import FotoRetur from "@/components/FotoRetur";

type Baris = {
  id: string;
  produk_id: string;
  qty: number;
  satuan: string | null;
  harga_satuan: number;
  produk: { nama: string; kode_sku?: string | null } | { nama: string; kode_sku?: string | null }[] | null;
  sudah: number;
};

type Pihak = { id: string; nama: string; jenis: "" | "aplikasi" | "lama" };
type NotaPilih = { id: string; nomor: string; tanggal: string; total: number; asal: "aplikasi" | "lama"; proyek: string };

function jenisPelanggan(nama: string): Pihak["jenis"] {
  if (/^bekon pro$/i.test(nama.trim())) return "aplikasi";
  if (/^bekon\b/i.test(nama.trim())) return "lama";
  return "";
}

/** Retur pelanggan Bekon (nama "Bekon …") yang dibuat sejak tanggal ini wajib foto, juga nota lama/manual. */
const MULAI_FOTO_BEKON_LAMA = "2026-12-10";

/** Wajib foto barang retur: nota dari PO Bekon Pro, atau pelanggan Bekon (retur sejak 10 Des 2026). */
function wajibFotoRetur(bekonPoId: string | null | undefined, namaPelanggan: string | null | undefined, dibuat: string | null | undefined) {
  if (bekonPoId) return true;
  if (!/^bekon\b/i.test((namaPelanggan ?? "").trim())) return false;
  return !dibuat || dibuat.slice(0, 10) >= MULAI_FOTO_BEKON_LAMA;
}

function asalNota(nomor: string, bekon: string | null) {
  if (bekon || /^(JL|KSR)-/i.test(nomor)) return "aplikasi" as const;
  return "lama" as const;
}

function jumlahRetur(nilai: unknown) {
  if (Array.isArray(nilai)) return nilai.reduce((s, item) => s + Number((item as { total?: number }).total || 0), 0);
  if (nilai && typeof nilai === "object" && "total" in nilai) return Number((nilai as { total: number }).total || 0);
  return 0;
}

function namaBarang(produk: Baris["produk"]) {
  const row = Array.isArray(produk) ? produk[0] : produk;
  if (!row?.nama) return "Barang";
  return row.kode_sku ? `${row.nama} · ${row.kode_sku}` : row.nama;
}

type Riwayat = {
  id: string;
  nomor: string;
  tanggal: string;
  total: number;
  nota: string;
  pihak: string;
  asalId: string;
  /** Retur penjualan atas nota Bekon (PO Bekon Pro / pelanggan Bekon): wajib foto barang. */
  bekon: boolean;
  jumlahFoto: number;
};

export default function ReturPanel({ mode }: { mode: "jual" | "beli" }) {
  const jual = mode === "jual";
  const { user } = useAuth();
  const [cariPihak, setCariPihak] = useState("");
  const [pihakPilihan, setPihakPilihan] = useState<Pihak | null>(null);
  const [pihakHasil, setPihakHasil] = useState<Pihak[]>([]);
  const [memuatPihak, setMemuatPihak] = useState(false);
  const [cariNota, setCariNota] = useState("");
  const [notaHasil, setNotaHasil] = useState<NotaPilih[]>([]);
  const [memuatNota, setMemuatNota] = useState(false);
  const [notaId, setNotaId] = useState("");
  const [barisNota, setBarisNota] = useState("");
  const [notaAsal, setNotaAsal] = useState("");
  const [baris, setBaris] = useState<Baris[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [tanggal, setTanggal] = useState(todayIso());
  const [catatan, setCatatan] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [saving, setSaving] = useState(false);
  const [tambah, setTambah] = useState(false);
  const [returId, setReturId] = useState("");
  const [nomorRetur, setNomorRetur] = useState("");
  const [riwayat, setRiwayat] = useState<Riwayat[]>([]);
  const [dari, setDari] = useState("");
  const [sampai, setSampai] = useState("");
  const [sunting, setSunting] = useState(0);
  const [qtyAwal, setQtyAwal] = useState<Record<string, string> | null>(null);
  const [pihakRetur, setPihakRetur] = useState("");
  const [returBekon, setReturBekon] = useState(false);

  function muatRiwayat() {
    const tabel = jual ? "retur_penjualan" : "retur_pembelian";
    const relasi = jual
      ? "nomor_retur,tanggal,total,created_at,penjualan_id,penjualan(nomor_nota,bekon_po_id,pelanggan(nama)),lampiran_retur_penjualan(id)"
      : "nomor_retur,tanggal,total,pembelian_id,pembelian(nomor_po,supplier(nama))";
    semua<Record<string, unknown>>((awal, akhir) => {
      let q = db().from(tabel).select(`id,${relasi}`).order("tanggal", { ascending: false }).order("id");
      if (dari) q = q.gte("tanggal", dari);
      if (sampai) q = q.lte("tanggal", sampai);
      return q.range(awal, akhir);
    })
      .then((data) => setRiwayat(data.map((r) => {
        const asal = jual
          ? (r.penjualan as { nomor_nota?: string; pelanggan?: { nama?: string } | null } | null)
          : (r.pembelian as { nomor_po?: string; supplier?: { nama?: string } | null } | null);
        const pihak = jual
          ? (asal as { pelanggan?: { nama?: string } | null } | null)?.pelanggan?.nama
          : (asal as { supplier?: { nama?: string } | null } | null)?.supplier?.nama;
        const nomorNota = jual
          ? (asal as { nomor_nota?: string } | null)?.nomor_nota
          : (asal as { nomor_po?: string } | null)?.nomor_po;
        return {
          id: String(r.id),
          nomor: String(r.nomor_retur),
          tanggal: String(r.tanggal),
          total: Number(r.total),
          nota: nomorNota ?? "-",
          pihak: pihak ?? "-",
          asalId: String((jual ? r.penjualan_id : r.pembelian_id) ?? ""),
          bekon:
            jual &&
            wajibFotoRetur(
              (asal as { bekon_po_id?: string | null } | null)?.bekon_po_id,
              pihak,
              r.created_at ? String(r.created_at) : null,
            ),
          jumlahFoto: Array.isArray(r.lampiran_retur_penjualan) ? r.lampiran_retur_penjualan.length : 0,
        };
      })))
      .catch((err: Error) => setError(err.message));
  }

  useEffect(() => { muatRiwayat(); }, [jual, dari, sampai]);

  useEffect(() => {
    const kata = cariPihak.trim().replace(/[%_]/g, "");
    if (pihakPilihan || kata.length < 2) {
      setPihakHasil([]);
      setMemuatPihak(false);
      return;
    }
    let batal = false;
    setMemuatPihak(true);
    const timer = setTimeout(() => {
      const cari = jual
        ? db()
          .from("penjualan")
          .select("grand_total,dibayar,retur_penjualan(total),pelanggan!inner(id,nama)")
          .neq("status_bayar", "lunas")
          .ilike("pelanggan.nama", `%${kata}%`)
          .order("tanggal", { ascending: false })
          .limit(300)
        : db().from("supplier").select("id,nama").ilike("nama", `%${kata}%`).order("nama").limit(12);
      Promise.resolve(cari).then(({ data, error: err }) => {
        if (batal) return;
        if (err) {
          setError(err.message);
          setMemuatPihak(false);
          return;
        }
        const unik = new Map<string, Pihak>();
        if (jual) {
          for (const row of (data ?? []) as { grand_total: number; dibayar: number; retur_penjualan: unknown; pelanggan: { id: string; nama: string } | { id: string; nama: string }[] | null }[]) {
            if (sisaTagihan(row.grand_total, row.dibayar, jumlahRetur(row.retur_penjualan)) <= 0) continue;
            const pelanggan = Array.isArray(row.pelanggan) ? row.pelanggan[0] : row.pelanggan;
            if (!pelanggan || pelanggan.nama.trim().toLowerCase() === "bekon") continue;
            if (!unik.has(pelanggan.id)) unik.set(pelanggan.id, { id: pelanggan.id, nama: pelanggan.nama, jenis: jenisPelanggan(pelanggan.nama) });
          }
        } else {
          for (const row of (data ?? []) as { id: string; nama: string }[]) {
            if (!unik.has(row.id)) unik.set(row.id, { id: row.id, nama: row.nama, jenis: "" });
          }
        }
        const daftar = [...unik.values()];
        daftar.sort((a, b) => Number(b.jenis === "aplikasi") - Number(a.jenis === "aplikasi") || a.nama.localeCompare(b.nama, "id"));
        setPihakHasil(daftar.slice(0, 12));
        setMemuatPihak(false);
      }).catch((err: unknown) => {
        if (batal) return;
        setError(err instanceof Error ? err.message : "Gagal mencari pelanggan");
        setMemuatPihak(false);
      });
    }, 250);
    return () => {
      batal = true;
      clearTimeout(timer);
    };
  }, [cariPihak, pihakPilihan, jual]);

  useEffect(() => {
    if (!pihakPilihan || returId) {
      setNotaHasil([]);
      setMemuatNota(false);
      return;
    }
    let batal = false;
    setMemuatNota(true);
    const tabel = jual ? "penjualan" : "pembelian";
    const nomor = jual ? "nomor_nota" : "nomor_po";
    const uang = jual ? "grand_total" : "total";
    const pihakId = jual ? "pelanggan_id" : "supplier_id";
    const kolom = jual
      ? `id,${nomor},tanggal,${uang},bekon_po_id,kode_proyek,nama_pemilik`
      : `id,${nomor},tanggal,${uang}`;
    let q = db()
      .from(tabel)
      .select(kolom)
      .eq(pihakId, pihakPilihan.id)
      .order("tanggal", { ascending: false })
      .limit(25);
    const kata = cariNota.trim().replace(/[%_,]/g, "");
    if (kata) {
      const pola = `%${kata}%`;
      q = jual
        ? q.or(`${nomor}.ilike.${pola},kode_proyek.ilike.${pola},nama_pemilik.ilike.${pola}`)
        : q.ilike(nomor, pola);
    }
    function keNota(row: Record<string, string | number | null>): NotaPilih {
      const nomorNota = String(row[nomor] ?? "");
      const bekon = jual ? (row.bekon_po_id ? String(row.bekon_po_id) : null) : null;
      return {
        id: String(row.id),
        nomor: nomorNota,
        tanggal: String(row.tanggal),
        total: Number(row[uang]),
        asal: asalNota(nomorNota, bekon),
        proyek: jual ? labelProyek(row.kode_proyek ? String(row.kode_proyek) : "", row.nama_pemilik ? String(row.nama_pemilik) : "") : "",
      };
    }
    Promise.resolve(q).then(async ({ data, error: err }) => {
      if (batal) return;
      if (err) {
        setError(err.message);
        setMemuatNota(false);
        return;
      }
      const peta = new Map<string, NotaPilih>();
      for (const row of (data ?? []) as unknown as Record<string, string | number | null>[]) {
        const nota = keNota(row);
        peta.set(nota.id, nota);
      }
      if (kata.length >= 2) {
        const pola = `%${kata}%`;
        const produk = await db().from("produk").select("id").or(`nama.ilike.${pola},kode_sku.ilike.${pola}`).limit(30);
        if (produk.error) throw new Error(produk.error.message);
        const produkId = (produk.data ?? []).map((item) => item.id);
        if (produkId.length > 0) {
          const relasi = jual
            ? "penjualan!inner(id,nomor_nota,tanggal,grand_total,bekon_po_id,kode_proyek,nama_pemilik)"
            : "pembelian!inner(id,nomor_po,tanggal,total)";
          const bahan = await db()
            .from(jual ? "penjualan_item" : "pembelian_item")
            .select(relasi)
            .in("produk_id", produkId)
            .eq(jual ? "penjualan.pelanggan_id" : "pembelian.supplier_id", pihakPilihan.id)
            .limit(40);
          if (bahan.error) throw new Error(bahan.error.message);
          for (const row of (bahan.data ?? []) as Record<string, unknown>[]) {
            const induk = (jual ? row.penjualan : row.pembelian) as Record<string, string | number | null> | Record<string, string | number | null>[] | null;
            const notaRow = Array.isArray(induk) ? induk[0] : induk;
            if (!notaRow) continue;
            const nota = keNota(notaRow);
            if (!peta.has(nota.id)) peta.set(nota.id, nota);
          }
        }
      }
      if (batal) return;
      const hasil = [...peta.values()].sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.nomor.localeCompare(a.nomor, "id")).slice(0, 25);
      setNotaHasil(hasil);
      if (kata && notaId && !hasil.some((nota) => nota.id === notaId)) {
        setNotaId("");
        setNotaAsal("");
        setBaris([]);
        setBarisNota("");
      }
      setMemuatNota(false);
    }).catch((err: unknown) => {
      if (batal) return;
      setError(err instanceof Error ? err.message : "Gagal mencari nota");
      setMemuatNota(false);
    });
    return () => { batal = true; };
  }, [pihakPilihan, cariNota, jual, returId, notaId]);

  useEffect(() => {
    if (!notaId) {
      setBaris([]);
      setBarisNota("");
      return;
    }
    const itemTable = jual ? "penjualan_item" : "pembelian_item";
    const parent = jual ? "penjualan_id" : "pembelian_id";
    const returItem = jual ? "retur_penjualan_item" : "retur_pembelian_item";
    const itemFk = jual ? "penjualan_item_id" : "pembelian_item_id";
    const sedang = returId;
    Promise.all([
      db().from(itemTable).select("id,produk_id,qty,satuan,harga_satuan,produk(nama,kode_sku)").eq(parent, notaId),
      db().from(returItem).select(`${itemFk},qty,retur_id`),
    ]).then(([items, retur]) => {
      const sudah = new Map<string, number>();
      for (const r of (retur.data ?? []) as Record<string, unknown>[]) {
        if (sedang && String(r.retur_id ?? "") === sedang) continue;
        const id = String(r[itemFk] ?? "");
        sudah.set(id, (sudah.get(id) ?? 0) + Number(r.qty));
      }
      setBaris(
        ((items.data ?? []) as unknown as Omit<Baris, "sudah">[]).map((b) => ({
          ...b,
          sudah: sudah.get(b.id) ?? 0,
        }))
      );
      setQty(qtyAwal ?? {});
      setBarisNota(notaId);
    });
  }, [notaId, jual, returId, sunting, qtyAwal]);

  async function simpan() {
    setError("");
    setInfo("");
    setSaving(true);
    try {
      const items = baris
        .map((b) => ({ penjualan_item_id: b.id, pembelian_item_id: b.id, qty: Number(qty[b.id] || 0) }))
        .filter((b) => b.qty > 0);
      if (returId) {
        await rpc(jual ? "ubah_retur_penjualan" : "ubah_retur_pembelian", {
          id: returId,
          tanggal,
          catatan,
          dicatat_oleh: user?.nama ?? "",
          items,
        });
        setInfo("Retur diperbarui. Stok dan sisa tagihan sudah disesuaikan.");
      } else {
        const idBaru = await rpc(jual ? "simpan_retur_penjualan" : "simpan_retur_pembelian", {
          penjualan_id: jual ? notaId : undefined,
          pembelian_id: jual ? undefined : notaId,
          tanggal,
          catatan,
          dicatat_oleh: user?.nama ?? "",
          items,
        });
        // Retur pelanggan Bekon wajib foto barang: jendela tetap terbuka di mode ubah
        // supaya kasir langsung melampirkan fotonya.
        if (jual && idBaru && pihakPilihan && pihakPilihan.jenis !== "") {
          const { data: baru } = await db()
            .from("retur_penjualan")
            .select("nomor_retur")
            .eq("id", idBaru)
            .maybeSingle();
          setNomorRetur(String((baru as { nomor_retur?: string } | null)?.nomor_retur ?? ""));
          setPihakRetur(pihakPilihan.nama);
          setQtyAwal(Object.fromEntries(items.map((it) => [it.penjualan_item_id, String(it.qty)])));
          setReturBekon(true);
          setReturId(String(idBaru));
          setSunting((n) => n + 1);
          setInfo("Retur tersimpan. Sekarang lampirkan foto barang retur (wajib, 1–3 foto).");
          muatRiwayat();
          window.dispatchEvent(new Event("toko-segarkan-foto-retur"));
          return;
        }
        setInfo("Retur tersimpan. Stok dan sisa tagihan sudah diperbarui.");
      }
      setNotaId("");
      setCariPihak("");
      setPihakPilihan(null);
      setCariNota("");
      setNotaHasil([]);
      setCatatan("");
      setReturId("");
      setTambah(false);
      muatRiwayat();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan retur");
    } finally {
      setSaving(false);
    }
  }

  function buka() {
    setError("");
    setInfo("");
    setNotaId("");
    setNotaAsal("");
    setBaris([]);
    setQty({});
    setTanggal(todayIso());
    setCatatan("");
    setReturId("");
    setReturBekon(false);
    setNomorRetur("");
    setPihakRetur("");
    setCariPihak("");
    setPihakPilihan(null);
    setPihakHasil([]);
    setCariNota("");
    setNotaHasil([]);
    setQtyAwal(null);
    setTambah(true);
  }

  function pilihPihak(pihak: Pihak) {
    setPihakPilihan(pihak);
    setPihakRetur(pihak.nama);
    setCariPihak(pihak.nama);
    setPihakHasil([]);
    setCariNota("");
    setNotaId("");
    setNotaAsal("");
    setBaris([]);
    setQty({});
  }

  async function bukaUbah(row: Riwayat) {
    setError("");
    setInfo("");
    const tabel = jual ? "retur_penjualan" : "retur_pembelian";
    const kolom = jual
      ? "id,tanggal,catatan,penjualan_id,retur_penjualan_item(penjualan_item_id,qty)"
      : "id,tanggal,catatan,pembelian_id,retur_pembelian_item(pembelian_item_id,qty)";
    const { data, error: err } = await db().from(tabel).select(kolom).eq("id", row.id).maybeSingle();
    if (err || !data) {
      setError(err?.message || "Retur tidak ditemukan");
      return;
    }
    const isi = data as {
      tanggal: string;
      catatan: string | null;
      penjualan_id?: string;
      pembelian_id?: string;
      retur_penjualan_item?: { penjualan_item_id: string; qty: number }[];
      retur_pembelian_item?: { pembelian_item_id: string; qty: number }[];
    };
    const peta: Record<string, string> = {};
    if (jual) {
      for (const item of isi.retur_penjualan_item ?? []) peta[item.penjualan_item_id] = String(item.qty);
    } else {
      for (const item of isi.retur_pembelian_item ?? []) peta[item.pembelian_item_id] = String(item.qty);
    }
    setQtyAwal(peta);
    setSunting((n) => n + 1);
    setNomorRetur(row.nomor);
    setPihakRetur(row.pihak);
    setNotaAsal(row.nota);
    setTanggal(isi.tanggal);
    setCatatan(isi.catatan ?? "");
    setReturId(row.id);
    setReturBekon(row.bekon);
    setNotaId(jual ? isi.penjualan_id ?? row.asalId : isi.pembelian_id ?? row.asalId);
    setTambah(true);
  }

  const saring = Boolean(dari || sampai);

  const isiCetak = baris.filter((b) => Number(qty[b.id] || 0) > 0);
  const totalCetak = isiCetak.reduce((sum, b) => sum + Number(qty[b.id] || 0) * Number(b.harga_satuan), 0);
  const judul = jual ? "Retur Penjualan" : "Retur Pembelian";

  return (
    <div>
      <div className="no-print">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-800">{jual ? "Retur Penjualan" : "Retur Pembelian"}</h1>
        <button
          type="button"
          onClick={buka}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
        >
          Tambah
        </button>
      </div>
      {error && !tambah && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>}
      {info && <p className="text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2 mb-3">{info}</p>}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SaringTanggal dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
        <TombolCetak disabled={riwayat.length === 0} className="ml-auto rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40" />
      </div>
      {tambah && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
              <h2 className="font-semibold text-gray-900">{returId ? `Ubah ${nomorRetur}` : jual ? "Retur penjualan baru" : "Retur pembelian baru"}</h2>
              <button type="button" onClick={() => setTambah(false)} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900" aria-label="Tutup">&times;</button>
            </div>
            <div className="overflow-y-auto px-5 py-5">
              {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
              <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="text-sm text-gray-600">
                  {jual ? "Pelanggan" : "Supplier"}
                  {returId ? (
                    <p className="mt-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-gray-900">{pihakRetur || "—"} · {notaAsal}</p>
                  ) : (
                    <input
                      value={cariPihak}
                      onChange={(e) => {
                        const nilai = e.target.value;
                        setCariPihak(nilai);
                        if (pihakPilihan && nilai !== pihakPilihan.nama) {
                          setPihakPilihan(null);
                          setNotaId("");
                          setNotaAsal("");
                          setBaris([]);
                          setQty({});
                        }
                      }}
                      placeholder={jual ? "Ketik nama pelanggan" : "Ketik nama supplier"}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                    />
                  )}
                </label>
                <label className="text-sm text-gray-600">
                  Tanggal
                  <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
              </div>
              {!returId && !pihakPilihan && memuatPihak && (
                <p className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">Mencari pelanggan yang masih punya piutang...</p>
              )}
              {!returId && !pihakPilihan && !memuatPihak && cariPihak.trim().length >= 2 && pihakHasil.length === 0 && (
                <p className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">Tidak ada pelanggan dengan sisa piutang untuk nama itu.</p>
              )}
              {!returId && pihakHasil.length > 0 && (
                <div className="mb-4 max-h-48 overflow-y-auto rounded-lg border border-gray-200">
                  {pihakHasil.map((pihak) => (
                    <button key={pihak.id} type="button" onClick={() => pilihPihak(pihak)} className="block w-full border-t border-gray-100 px-3 py-2 text-left text-sm first:border-t-0 hover:bg-orange-50">
                      <span className="font-medium text-gray-900">{pihak.nama}</span>
                      {pihak.jenis === "aplikasi" && <span className="mt-0.5 block text-xs text-merek-biru-tua">Nota aplikasi, per proyek</span>}
                      {pihak.jenis === "lama" && <span className="mt-0.5 block text-xs text-gray-500">Nota lama, sebelum aplikasi ini</span>}
                    </button>
                  ))}
                </div>
              )}
              {!returId && pihakPilihan && (
                <div className="mb-4">
                  <label className="text-sm text-gray-600">
                    Nota {pihakPilihan.nama}
                    <input
                      value={cariNota}
                      onChange={(e) => setCariNota(e.target.value)}
                      placeholder={pihakPilihan.jenis === "aplikasi" ? "Ketik proyek, nomor JL, atau nama bahan" : "Ketik nomor nota atau nama bahan"}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                    />
                  </label>
                  <p className="mt-1 text-xs text-gray-500">
                    {pihakPilihan.jenis === "aplikasi"
                      ? "Ini nota Bekon yang dibuat di aplikasi ini. Pencarian juga mencocokkan nama bahan."
                      : pihakPilihan.jenis === "lama"
                        ? "Ini nota lama dari sebelum aplikasi ini. Pencarian juga mencocokkan nama bahan."
                        : "Daftar di bawah nota terbaru. Ketik nomor nota atau nama bahan."}
                  </p>
                  {memuatNota ? (
                    <p className="mt-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">Mencari nota...</p>
                  ) : notaHasil.length === 0 ? (
                    <p className="mt-2 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">{cariNota.trim() ? "Tidak ada nota dengan nomor atau bahan itu." : "Tidak ada nota untuk nama ini."}</p>
                  ) : (
                    <div className="mt-2 max-h-52 overflow-y-auto rounded-lg border border-gray-200">
                      {notaHasil.map((nota) => (
                        <button
                          key={nota.id}
                          type="button"
                          onClick={() => { setNotaId(nota.id); setNotaAsal(nota.nomor); setPihakRetur(nota.proyek || pihakPilihan.nama); setQty({}); }}
                          className={`flex w-full items-center justify-between gap-3 border-t border-gray-100 px-3 py-2 text-left text-sm first:border-t-0 hover:bg-orange-50 ${nota.id === notaId ? "bg-orange-50" : ""}`}
                        >
                          <span>
                            {nota.proyek && <span className="block font-medium text-gray-900">{nota.proyek}</span>}
                            <span className={nota.proyek ? "text-gray-500" : "font-medium text-gray-900"}>{nota.nomor}</span>
                            <span className="ml-2 text-gray-500">{nota.tanggal}</span>
                            <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${nota.asal === "aplikasi" ? "bg-blue-50 text-merek-biru-tua" : "bg-gray-100 text-gray-600"}`}>
                              {nota.asal === "aplikasi" ? "Aplikasi" : "Lama"}
                            </span>
                          </span>
                          <span className="shrink-0 text-gray-800">{formatRp(nota.total)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {notaId && barisNota === notaId && baris.length === 0 && (
                <p className="mb-4 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-500">Nota ini tidak punya rincian bahan.</p>
              )}
              {baris.length > 0 && (
                <table className="mb-4 w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500">
                      <th className="py-2">Barang</th>
                      <th>Qty nota</th>
                      <th>Sudah retur</th>
                      <th>Harga</th>
                      <th>Qty retur</th>
                    </tr>
                  </thead>
                  <tbody>
                    {baris.map((b) => (
                      <tr key={b.id} className="border-t border-gray-100">
                        <td className="py-2">{namaBarang(b.produk)}{b.satuan ? ` (${b.satuan})` : ""}</td>
                        <td>{b.qty}</td>
                        <td>{b.sudah}</td>
                        <td>{formatRp(b.harga_satuan)}</td>
                        <td>
                          <input
                            value={qty[b.id] ?? ""}
                            onChange={(e) => setQty((q) => ({ ...q, [b.id]: e.target.value }))}
                            className="w-24 rounded-lg border border-gray-300 px-2 py-1"
                            placeholder="0"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {jual && returId && returBekon && (
                <div className="mb-4 rounded-lg border border-red-200 bg-red-50/50 px-3 py-3">
                  <p className="mb-2 text-sm font-medium text-gray-900">Foto barang retur (wajib)</p>
                  <FotoRetur
                    returId={returId}
                    onBerubah={() => {
                      muatRiwayat();
                      window.dispatchEvent(new Event("toko-segarkan-foto-retur"));
                    }}
                  />
                </div>
              )}
              <label className="mb-4 block text-sm text-gray-600">
                Catatan
                <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
              <div className="flex flex-wrap justify-end gap-2">
                <TombolCetak
                  disabled={isiCetak.length === 0}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
                />
                <button type="button" onClick={() => setTambah(false)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700">
                  Batal
                </button>
                <button onClick={simpan} disabled={saving || !notaId || user?.latihan} className="rounded-lg bg-orange-600 px-4 py-2 text-sm text-white disabled:opacity-50">
                  {saving ? "Menyimpan..." : returId ? "Simpan perubahan" : "Simpan retur"}
                </button>
              </div>
              {tambah && (
                <LembarCetak
                  judul={judul}
                  nomor={nomorRetur}
                  tanggal={tanggal}
                  pihakLabel={jual ? "Pelanggan" : "Supplier"}
                  pihak={pihakRetur || "—"}
                  alamat={notaAsal ? `Nota asal ${notaAsal}` : undefined}
                  baris={isiCetak.map((b) => ({
                    key: b.id,
                    nama: namaBarang(b.produk),
                    qty: String(Number(qty[b.id] || 0)),
                    harga: formatRp(Number(b.harga_satuan)),
                    jumlah: formatRp(Number(qty[b.id] || 0) * Number(b.harga_satuan)),
                  }))}
                  total={totalCetak}
                  catatan={catatan}
                />
              )}
            </div>
          </div>
        </div>
      )}
      {riwayat.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-400">
          {saring ? "Tidak ada retur pada tanggal itu" : "Belum ada retur"}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50">
              <tr>
                {["Nomor", "Tanggal", "Nota asal", jual ? "Pelanggan" : "Supplier", "Total"].map((h) => (
                  <th key={h} className="px-4 py-3 text-left font-medium text-gray-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {riwayat.map((r) => (
                <tr key={r.id} onClick={() => bukaUbah(r)} className="cursor-pointer hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-orange-700">
                    {r.nomor}
                    {r.bekon && r.jumlahFoto === 0 && (
                      <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-700">Belum ada foto</span>
                    )}
                  </td>
                  <td className="px-4 py-3">{r.tanggal}</td>
                  <td className="px-4 py-3">{r.nota}</td>
                  <td className="px-4 py-3">{r.pihak}</td>
                  <td className="px-4 py-3">{formatRp(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
      {riwayat.length > 0 && !tambah && (
        <RekapDaftar
          judul={judul}
          dari={dari}
          sampai={sampai}
          ringkas={`${riwayat.length} retur · ${formatRp(riwayat.reduce((sum, row) => sum + Number(row.total), 0))}`}
          kolom={["Nomor", "Tanggal", "Nota asal", jual ? "Pelanggan" : "Supplier", "Total"]}
          kanan={[4]}
          baris={riwayat.map((row) => ({
            key: row.id,
            sel: [row.nomor, row.tanggal, row.nota, row.pihak, formatRp(row.total)],
          }))}
        />
      )}
    </div>
  );
}
