"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { LembarCetak, TombolCetak } from "@/components/Cetak";
import InputUang from "@/components/InputUang";
import { db, rpc, semua } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { angkaUang, formatRp, todayIso } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { urlFoto } from "@/lib/foto";

type Kemasan = { satuan: string; harga_jual: number; konversi: number | null };

type ProdukRingkas = {
  id: string;
  nama: string;
  kode_sku: string | null;
  harga_jual: number;
  harga_beli: number;
  stok: number;
  satuan: { nama: string } | null;
  kemasan: Kemasan[] | null;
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

type Baris = { key: string; produk_id: string; satuan: string; konversi: string; qty: string; harga: string };

function formatJumlah(n: number) {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

function daftarPilihan(item: ProdukRingkas): Pilihan[] {
  const kemasan = [...(item.kemasan ?? [])].sort((a, b) => {
    const ka = Number(a.konversi) > 0 ? Number(a.konversi) : 0;
    const kb = Number(b.konversi) > 0 ? Number(b.konversi) : 0;
    return kb - ka || a.satuan.localeCompare(b.satuan, "id");
  });
  const sumber = kemasan.length > 0
    ? kemasan.map((k) => ({
        satuan: k.satuan,
        konversi: Number(k.konversi) > 0 ? Number(k.konversi) : 1,
        hargaJual: Number(k.harga_jual),
      }))
    : [{ satuan: item.satuan?.nama ?? "", konversi: 1, hargaJual: Number(item.harga_jual) }];
  return sumber.map((k) => ({
    id: item.id,
    nama: item.nama,
    kode_sku: item.kode_sku,
    satuan: k.satuan,
    konversi: k.konversi,
    hargaJual: k.hargaJual,
    hargaBeli: Number(item.harga_beli) * k.konversi,
    stok: item.stok,
  }));
}

type Pihak = { id: string; nama: string; telepon?: string | null; alamat?: string | null };
type CaraBayar = "kasir" | "transfer" | "tempo";
type LampiranPb = { nama: string; tampil: string; produkId: string | null; jenis: string };

type PesananKas = {
  id: string;
  nomor_pb: string;
  cara_bayar?: string | null;
  akun_kas?: string | null;
};

const REKENING = [
  { kode: "1-1120", nama: "Bank BCA" },
  { kode: "1-1130", nama: "Bank BSI" },
];

function namaKas(kode: string) {
  if (kode === "1-1110") return "Kas kasir";
  if (kode === "1-1120") return "Bank BCA";
  if (kode === "1-1130") return "Bank BSI";
  return kode;
}

function teksKasPembelian(cara: string | null, kode: string[], lunas: boolean, adaJurnal: boolean) {
  const nama = kode.map((item) => `${namaKas(item)} (${item})`);
  const daftar = nama.length === 0 ? "" : nama.length === 1 ? nama[0] : `${nama.slice(0, -1).join(", ")} dan ${nama[nama.length - 1]}`;
  if (daftar && (adaJurnal || cara === "tunai" || cara === "transfer")) {
    return lunas
      ? `Sudah lunas. Uang keluar dari ${daftar}.`
      : `Uang yang sudah dibayar keluar dari ${daftar}. Sisa tetap hutang.`;
  }
  if (cara === "tunai") {
    return lunas
      ? "Sudah lunas. Uang keluar dari Kas kasir (1-1110)."
      : "Uang yang sudah dibayar keluar dari Kas kasir (1-1110). Sisa tetap hutang.";
  }
  if (cara === "transfer") {
    return "Dibayar transfer, tetapi rekening kas atau bank belum tercatat di pesanan.";
  }
  if (cara === "tempo") {
    return "Hutang. Belum keluar dari kas atau bank. Akun kas atau bank dipilih saat hutang dilunasi.";
  }
  return "Kosong berarti nota lunas. Akun kas atau bank dipilih saat hutang dilunasi, bukan di form ini.";
}

export default function BarangForm({
  mode,
  tanpaKartu,
  notaId,
  saluran = "backoffice",
  onTersimpan,
  onBatal,
  onHilang,
}: {
  mode: "jual" | "beli";
  tanpaKartu?: boolean;
  notaId?: string;
  saluran?: "kasir" | "backoffice";
  onTersimpan?: (hasil: { nomor: string; id: string; cetak: boolean; uang?: number }) => void;
  onBatal?: () => void;
  onHilang?: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const jual = mode === "jual";
  const [produk, setProduk] = useState<ProdukRingkas[]>([]);
  const [pihak, setPihak] = useState<Pihak[]>([]);
  const [pihakId, setPihakId] = useState("");
  const [tanggal, setTanggal] = useState(todayIso());
  const [catatan, setCatatan] = useState("");
  const [diskon, setDiskon] = useState("0");
  const [dibayar, setDibayar] = useState("");
  const [cara, setCara] = useState<CaraBayar>(saluran === "kasir" ? "kasir" : "tempo");
  const [bayar, setBayar] = useState("");
  const [rekening, setRekening] = useState("");
  const [tempo, setTempo] = useState("");
  const [baris, setBaris] = useState<Baris[]>([{ key: "1", produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "" }]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [nomor, setNomor] = useState("");
  const [nomorNota, setNomorNota] = useState("");
  const [siap, setSiap] = useState(!notaId);
  const [cadangan, setCadangan] = useState<Record<string, number>>({});
  const [menuCetak, setMenuCetak] = useState(false);
  const [bekonPoId, setBekonPoId] = useState<string | null>(null);
  const hilangRef = useRef(onHilang);
  hilangRef.current = onHilang;
  const [caraKirim, setCaraKirim] = useState<"diambil" | "dikirim">("diambil");
  const [namaSupir, setNamaSupir] = useState("");
  const [penerimaBekon, setPenerimaBekon] = useState("");
  const [lampiranPb, setLampiranPb] = useState<LampiranPb[]>([]);
  const [nomorPb, setNomorPb] = useState("");
  const [penjelasanKas, setPenjelasanKas] = useState("");
  const [lihatFoto, setLihatFoto] = useState<string | null>(null);

  useEffect(() => {
    const selesai = () => { delete document.body.dataset.cetak; };
    window.addEventListener("afterprint", selesai);
    return () => {
      window.removeEventListener("afterprint", selesai);
      delete document.body.dataset.cetak;
    };
  }, []);

  function cetakDokumen(jenis: "nota" | "surat") {
    setMenuCetak(false);
    document.body.dataset.cetak = jenis;
    window.print();
  }

  function cetakPos() {
    setMenuCetak(false);
    if (!notaId) {
      void simpan(true);
      return;
    }
    const q = new URLSearchParams({ cetak: "1" });
    if (cara === "kasir" && uangBayar > 0) q.set("uang", String(Math.round(uangBayar)));
    router.push(`/penjualan/${notaId}?${q.toString()}`);
  }

  useEffect(() => {
    if (!jual) return;
    setNamaSupir(localStorage.getItem(`toko-supir:${notaId || "baru"}`) ?? "");
    if (bekonPoId) return;
    const simpanan = localStorage.getItem(`toko-cara-kirim:${notaId || "baru"}`);
    setCaraKirim(simpanan === "dikirim" ? "dikirim" : "diambil");
  }, [jual, notaId, bekonPoId]);

  useEffect(() => {
    if (!jual || !bekonPoId) {
      setPenerimaBekon("");
      return;
    }
    let batal = false;
    supabase.rpc("kirim_po_toko_bekon", { p_po_id: bekonPoId }).then(({ data }) => {
      if (batal) return;
      const baris = (Array.isArray(data) ? data[0] : data) as { cara?: string | null } | null;
      setCaraKirim(baris?.cara === "diambil" ? "diambil" : baris?.cara === "dikirim" ? "dikirim" : "diambil");
    });
    fetch(`/api/tanda-surat?po=${bekonPoId}`)
      .then((res) => res.json())
      .then((data: { penerima?: string }) => {
        if (!batal) setPenerimaBekon(data.penerima?.trim() ?? "");
      })
      .catch(() => {
        if (!batal) setPenerimaBekon("");
      });
    return () => { batal = true; };
  }, [jual, bekonPoId]);

  function simpanSupir(nilai: string) {
    setNamaSupir(nilai);
    localStorage.setItem(`toko-supir:${notaId || "baru"}`, nilai);
  }

  function pilihCaraKirim(nilai: "diambil" | "dikirim") {
    setCaraKirim(nilai);
    localStorage.setItem(`toko-cara-kirim:${notaId || "baru"}`, nilai);
  }

  useEffect(() => {
    semua<ProdukRingkas>((dari, sampai) =>
      db()
        .from("produk")
        .select("id,nama,kode_sku,harga_jual,harga_beli,stok,satuan(nama),kemasan:produk_kemasan(satuan,harga_jual,konversi)")
        .eq("aktif", true)
        .order("nama")
        .range(dari, sampai)
    ).then(setProduk);
    const table = jual ? "pelanggan" : "supplier";
    semua<Pihak>((dari, sampai) =>
      db().from(table).select("id,nama,telepon,alamat").eq("aktif", true).order("nama").range(dari, sampai)
    ).then(setPihak);
  }, [jual]);

  useEffect(() => {
    if (!notaId) return;
    let batal = false;
    setSiap(false);
    if (!jual) {
      (async () => {
        const { data, error: err } = await db()
          .from("pembelian")
          .select("nomor_po,tanggal,supplier_id,catatan,dibayar,total,pembelian_item(produk_id,qty,satuan,konversi,harga_satuan)")
          .eq("id", notaId)
          .maybeSingle();
        if (batal) return;
        if (err || !data) {
          setError(err?.message || "Pembelian tidak ditemukan");
          setSiap(true);
          return;
        }
        const row = data as {
          nomor_po: string;
          tanggal: string;
          supplier_id: string | null;
          catatan: string | null;
          dibayar: number;
          total: number;
          pembelian_item: { produk_id: string; qty: number; satuan: string | null; konversi: number | null; harga_satuan: number }[];
        };
        const item = row.pembelian_item ?? [];
        const pakai: Record<string, number> = {};
        for (const barisItem of item) {
          const konv = Number(barisItem.konversi) > 0 ? Number(barisItem.konversi) : 1;
          pakai[barisItem.produk_id] = (pakai[barisItem.produk_id] ?? 0) + Number(barisItem.qty) * konv;
        }
        const lunas = Number(row.dibayar) + 0.001 >= Number(row.total);
        setNomorNota(row.nomor_po);
        setTanggal(row.tanggal);
        setPihakId(row.supplier_id ?? "");
        setCatatan(row.catatan ?? "");
        setDibayar(lunas ? "" : String(Math.round(Number(row.dibayar) || 0)));
        setBaris(item.length > 0 ? item.map((barisItem, i) => ({
          key: `awal-${i}`,
          produk_id: barisItem.produk_id,
          satuan: barisItem.satuan ?? "",
          konversi: String(Number(barisItem.konversi) > 0 ? barisItem.konversi : 1),
          qty: String(barisItem.qty),
          harga: String(angkaUang(barisItem.harga_satuan)),
        })) : [{ key: "1", produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "" }]);
        setCadangan(pakai);

        let pb: PesananKas | null = null;
        const po = await db()
          .from("pesanan_pembelian")
          .select("id,nomor_pb,cara_bayar,akun_kas")
          .eq("pembelian_id", notaId)
          .maybeSingle();
        if (batal) return;
        if (po.error && /cara_bayar|akun_kas/i.test(po.error.message)) {
          const ulang = await db().from("pesanan_pembelian").select("id,nomor_pb").eq("pembelian_id", notaId).maybeSingle();
          pb = ulang.data as PesananKas | null;
        } else {
          pb = po.data as PesananKas | null;
        }
        if (!pb) {
          const cocok = (row.catatan ?? "").match(/PB[\s-]*(\d{6})[\s-]*(\d+)/i);
          if (cocok) {
            const potong = `${cocok[1]}-${cocok[2]}`;
            const poCatatan = await db()
              .from("pesanan_pembelian")
              .select("id,nomor_pb,cara_bayar,akun_kas")
              .ilike("nomor_pb", `%${potong}%`)
              .limit(1)
              .maybeSingle();
            if (batal) return;
            if (poCatatan.error && /cara_bayar|akun_kas/i.test(poCatatan.error.message)) {
              const ulang = await db().from("pesanan_pembelian").select("id,nomor_pb").ilike("nomor_pb", `%${potong}%`).limit(1).maybeSingle();
              pb = ulang.data as PesananKas | null;
            } else {
              pb = poCatatan.data as PesananKas | null;
            }
          }
        }
        const pelunasan = await db().from("pelunasan_hutang").select("jurnal_id").eq("pembelian_id", notaId);
        if (batal) return;
        const jurnalIds = ((pelunasan.data ?? []) as { jurnal_id: string | null }[]).map((item) => item.jurnal_id).filter((id): id is string => Boolean(id));
        const kodeKas = new Set<string>();
        if (pb?.akun_kas) kodeKas.add(pb.akun_kas);
        if (jurnalIds.length > 0) {
          const akun = await db().from("jurnal_baris").select("kode,kredit").in("jurnal_id", jurnalIds).gt("kredit", 0);
          for (const barisKas of (akun.data ?? []) as { kode: string; kredit: number }[]) {
            if (barisKas.kode.startsWith("1-11")) kodeKas.add(barisKas.kode);
          }
        }
        setPenjelasanKas(teksKasPembelian(pb?.cara_bayar ?? null, [...kodeKas], lunas, jurnalIds.length > 0));
        if (!pb) {
          setNomorPb("");
          setLampiranPb([]);
          setSiap(true);
          return;
        }
        setNomorPb(pb.nomor_pb);
        let lampiran = await db().from("lampiran_pb").select("nama,isi,produk_id,jenis").eq("pesanan_id", pb.id);
        if (lampiran.error && /jenis/i.test(lampiran.error.message)) {
          const ulang = await db().from("lampiran_pb").select("nama,isi,produk_id").eq("pesanan_id", pb.id);
          lampiran = ulang as unknown as typeof lampiran;
        }
        if (batal) return;
        if (lampiran.error) {
          setLampiranPb([]);
          setSiap(true);
          return;
        }
        const semuaFoto = (lampiran.data ?? []) as { nama: string | null; isi: string; produk_id: string | null; jenis?: string | null }[];
        setLampiranPb(
          semuaFoto
            .filter((itemFoto) => itemFoto.jenis == null || itemFoto.jenis === "nota" || itemFoto.jenis === "bayar" || itemFoto.jenis === "terima")
            .map((itemFoto) => ({
              nama: itemFoto.nama || "foto.jpg",
              tampil: urlFoto(itemFoto.isi),
              produkId: itemFoto.produk_id,
              jenis: itemFoto.jenis ?? "nota",
            }))
        );
        setSiap(true);
      })();
      return () => { batal = true; };
    }
    db()
      .from("penjualan")
      .select("nomor_nota,tanggal,pelanggan_id,catatan,diskon,dibayar,grand_total,jatuh_tempo,bekon_po_id,penjualan_item(produk_id,qty,satuan,konversi,harga_satuan)")
      .eq("id", notaId)
      .maybeSingle()
      .then(async ({ data, error: err }) => {
        if (batal) return;
        if (err || !data) {
          if (!err && hilangRef.current) {
            hilangRef.current();
            return;
          }
          setError(err?.message || "Nota tidak ditemukan");
          setSiap(true);
          return;
        }
        const row = data as {
          nomor_nota: string;
          tanggal: string;
          pelanggan_id: string | null;
          catatan: string | null;
          diskon: number;
          dibayar: number;
          grand_total: number;
          jatuh_tempo: string | null;
          bekon_po_id: string | null;
          penjualan_item: { produk_id: string; qty: number; satuan: string | null; konversi: number | null; harga_satuan: number }[];
        };
        const { data: pelunasan } = await db()
          .from("pelunasan_piutang")
          .select("jurnal_id")
          .eq("penjualan_id", notaId)
          .order("created_at")
          .limit(1);
        if (batal) return;
        const jurnalId = (pelunasan?.[0] as { jurnal_id: string | null } | undefined)?.jurnal_id ?? "";
        let kode = "";
        if (jurnalId) {
          const { data: akun } = await db().from("jurnal_baris").select("kode").eq("jurnal_id", jurnalId).gt("debit", 0).limit(1);
          kode = (akun?.[0] as { kode: string } | undefined)?.kode ?? "";
        }
        const item = row.penjualan_item ?? [];
        const pakai: Record<string, number> = {};
        for (const barisItem of item) {
          const konv = Number(barisItem.konversi) > 0 ? Number(barisItem.konversi) : 1;
          pakai[barisItem.produk_id] = (pakai[barisItem.produk_id] ?? 0) + Number(barisItem.qty) * konv;
        }
        setNomorNota(row.nomor_nota);
        setTanggal(row.tanggal);
        setPihakId(row.pelanggan_id ?? "");
        setCatatan(row.catatan ?? "");
        setBekonPoId(row.bekon_po_id ?? null);
        setDiskon(String(Math.round(Number(row.diskon) || 0)));
        setBaris(item.length > 0 ? item.map((barisItem, i) => ({
          key: `awal-${i}`,
          produk_id: barisItem.produk_id,
          satuan: barisItem.satuan ?? "",
          konversi: String(Number(barisItem.konversi) > 0 ? barisItem.konversi : 1),
          qty: String(barisItem.qty),
          harga: String(angkaUang(barisItem.harga_satuan)),
        })) : [{ key: "1", produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "" }]);
        setCadangan(pakai);
        if (kode === "1-1120" || kode === "1-1130") {
          setCara("transfer");
          setRekening(kode);
        } else if (kode === "1-1110" || (Number(row.dibayar) > 0 && !row.jatuh_tempo)) {
          setCara("kasir");
          setBayar(String(Math.round(Number(row.grand_total) || 0)));
        } else {
          setCara("tempo");
          setTempo(row.jatuh_tempo ?? "");
        }
        setSiap(true);
      });
    return () => { batal = true; };
  }, [notaId, jual]);

  const total = useMemo(() => {
    return baris.reduce((sum, b) => sum + Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga), 0);
  }, [baris]);
  const grand = Math.max(0, total - Number(diskon || 0));
  const uangBayar = Number(bayar || 0);
  const kembalian = Math.max(0, uangBayar - grand);

  function pilihProduk(key: string, pilihan: Pilihan | null) {
    setBaris((rows) =>
      rows.map((r) =>
        r.key === key
          ? {
              ...r,
              produk_id: pilihan?.id ?? "",
              satuan: pilihan?.satuan ?? "",
              konversi: pilihan ? String(pilihan.konversi) : "1",
              harga: pilihan ? String(angkaUang(jual ? pilihan.hargaJual : pilihan.hargaBeli)) : r.harga,
            }
          : r
      )
    );
  }

  async function simpan(cetak = false) {
    setError("");
    if (!jual && !pihakId) {
      setError("Supplier wajib diisi");
      return;
    }
    const items = baris
      .filter((b) => b.produk_id && Number(b.qty) > 0)
      .map((b) => ({
        produk_id: b.produk_id,
        qty: Number(b.qty),
        harga_satuan: angkaUang(b.harga),
        satuan: b.satuan,
        konversi: Number(b.konversi) > 0 ? Number(b.konversi) : 1,
      }));
    if (items.length === 0) {
      setError("Isi minimal satu barang");
      return;
    }
    if (jual && saluran !== "kasir" && !tempo) {
      setError("Jatuh tempo wajib diisi");
      return;
    }
    const caraSimpan: CaraBayar = saluran === "kasir" ? (cara === "transfer" ? "transfer" : "kasir") : "tempo";
    if (jual && caraSimpan === "kasir" && uangBayar + 0.001 < grand) {
      setError("Uang bayar kurang dari total");
      return;
    }
    if (jual && caraSimpan === "transfer" && !rekening) {
      setError("Pilih rekening tujuan transfer");
      return;
    }
    setSaving(true);
    try {
      const id = await rpc(notaId ? (jual ? "ubah_penjualan" : "ubah_pembelian") : jual ? "simpan_penjualan" : "simpan_pembelian", {
        id: notaId,
        tanggal,
        pelanggan_id: jual ? pihakId : undefined,
        supplier_id: jual ? undefined : pihakId,
        catatan,
        diskon: Number(diskon || 0),
        dibayar: jual ? (caraSimpan === "kasir" ? uangBayar : caraSimpan === "transfer" ? grand : 0) : dibayar === "" ? grand : Number(dibayar),
        cara_bayar: jual ? caraSimpan : undefined,
        akun_kas: jual && caraSimpan === "transfer" ? rekening : undefined,
        jatuh_tempo: jual && caraSimpan === "tempo" ? tempo : undefined,
        dicatat_oleh: user?.nama ?? "",
        items,
      });
      const table = jual ? "penjualan" : "pembelian";
      const col = jual ? "nomor_nota" : "nomor_po";
      const { data } = await db().from(table).select(col).eq("id", id).maybeSingle();
      const row = data as Record<string, string> | null;
      let hasil = notaId ? nomorNota : row?.[col] ?? "tersimpan";
      if (!notaId && jual && saluran === "kasir" && hasil.startsWith("JL-")) {
        let nomorKasir = await nomorKasirBebas(hasil);
        let gagal = "";
        for (let coba = 0; coba < 5; coba++) {
          const { error: errNomor } = await db().from("penjualan").update({ nomor_nota: nomorKasir }).eq("id", id);
          if (!errNomor) {
            gagal = "";
            break;
          }
          gagal = errNomor.message;
          if (!/duplicate|unique|23505/i.test(gagal)) break;
          nomorKasir = nomorBerikutnya(nomorKasir);
        }
        if (gagal) throw new Error(gagal);
        const { data: jurnal } = await db().from("jurnal").select("id,keterangan").ilike("keterangan", `%: ${hasil}`);
        for (const barisJurnal of (jurnal ?? []) as { id: string; keterangan: string | null }[]) {
          if (!barisJurnal.keterangan?.includes(`: ${hasil}`)) continue;
          await db().from("jurnal").update({ keterangan: barisJurnal.keterangan.replace(`: ${hasil}`, `: ${nomorKasir}`) }).eq("id", barisJurnal.id);
        }
        hasil = nomorKasir;
      }
      if (!notaId && jual) {
        try {
          await rpc("tandai_serah_barang", {
            penjualan_id: id,
            aksi: saluran === "kasir" ? "diambil" : "masih",
            cara: saluran === "kasir" ? "diambil" : caraKirim,
            dicatat_oleh: user?.nama ?? "",
          });
        } catch (errSerah) {
          const pesan = errSerah instanceof Error ? errSerah.message : "";
          if (!/tandai_serah_barang|schema cache|PGRST202|Could not find the function/i.test(pesan)) throw errSerah;
        }
      }
      setNomor(hasil);
      setBaris([{ key: String(Date.now()), produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "" }]);
      setCatatan("");
      onTersimpan?.({
        nomor: hasil,
        id: String(id),
        cetak,
        uang: jual && cara === "kasir" ? uangBayar : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  if (!siap) return <p className="text-sm text-gray-500">Memuat nota...</p>;

  return (
    <div className={tanpaKartu ? "" : "bg-white border border-gray-200 rounded-xl p-5 mb-6"}>
      {!tanpaKartu && <h2 className="font-semibold text-gray-800 mb-4">{notaId ? nomorNota || "Ubah nota" : jual ? "Nota baru" : "Pembelian baru"}</h2>}
      {tanpaKartu && nomorNota && <p className="mb-3 text-sm font-medium text-gray-700">{nomorNota}</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-3">{error}</p>}
      {nomor && <p className="text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2 mb-3">Tersimpan: {nomor}</p>}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <label className="text-sm text-gray-600">
          Tanggal
          <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" />
        </label>
        <label className={`text-sm text-gray-600 ${jual ? "" : "md:col-span-2"}`}>
          {jual ? "Pelanggan (kosongkan jika umum)" : "Supplier"}
          <CariPihak
            daftar={pihak}
            nilai={pihakId}
            umum={jual}
            onPilih={setPihakId}
          />
        </label>
        {jual && saluran === "kasir" && (
          <div className="text-sm text-gray-600">
            <label>
              Pembayaran
              <select value={cara === "transfer" ? "transfer" : "kasir"} onChange={(e) => setCara(e.target.value as CaraBayar)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2">
                <option value="kasir">Kas kasir</option>
                <option value="transfer">Transfer</option>
              </select>
            </label>
            {cara === "transfer" && (
              <label className="mt-2 block">
                Rekening
                <select value={rekening} onChange={(e) => setRekening(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2">
                  <option value="">— Pilih rekening —</option>
                  {REKENING.map((akun) => (
                    <option key={akun.kode} value={akun.kode}>{akun.nama}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {jual && saluran !== "kasir" && (
          <div className="text-sm text-gray-600">
            <p>Pembayaran</p>
            <p className="mt-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-gray-900">Tempo, masuk piutang</p>
            <label className="mt-2 block">
              Jatuh tempo
              <input type="date" value={tempo} onChange={(e) => setTempo(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" />
            </label>
          </div>
        )}
        {jual && (
          <label className="text-sm text-gray-600">
            Barang
            {bekonPoId ? (
              <p className="mt-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-gray-900">{caraKirim === "dikirim" ? "Dikirim" : "Diambil"}</p>
            ) : (
              <select value={caraKirim} onChange={(e) => pilihCaraKirim(e.target.value as "diambil" | "dikirim")} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2">
                <option value="diambil">Diambil</option>
                <option value="dikirim">Dikirim</option>
              </select>
            )}
          </label>
        )}
        {jual && caraKirim === "dikirim" && (
          <label className="text-sm text-gray-600">
            Nama supir
            <input value={namaSupir} onChange={(e) => simpanSupir(e.target.value)} placeholder="Nama supir" className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" />
          </label>
        )}
      </div>
      <div className="space-y-2 mb-4">
        {baris.map((b) => {
          const item = produk.find((p) => p.id === b.produk_id);
          return (
            <div key={b.key} className="grid grid-cols-12 gap-2">
              <CariBarang
                produk={produk}
                produkId={b.produk_id}
                satuan={b.satuan}
                onPilih={(pilihan) => pilihProduk(b.key, pilihan)}
              />
              <input value={b.qty} onChange={(e) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, qty: e.target.value } : r))} className="col-span-2 border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder="Qty" />
              <InputUang value={b.harga} onChange={(nilai) => setBaris((rows) => rows.map((r) => r.key === b.key ? { ...r, harga: nilai } : r))} className="col-span-2 border border-gray-300 rounded-lg px-3 py-2 text-sm text-right" placeholder="Harga" />
              <p className="col-span-3 flex items-center justify-end text-sm font-medium text-gray-800">{formatRp(Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga))}</p>
              {baris.length > 1 && (
                <button type="button" onClick={() => setBaris((rows) => rows.filter((r) => r.key !== b.key))} className="col-span-12 -mt-1 text-left text-xs text-gray-500">
                  Hapus
                </button>
              )}
              {item && !jual && notaId && (() => {
                const lama = cadangan[b.produk_id] ?? 0;
                const sekarang = baris
                  .filter((r) => r.produk_id === b.produk_id)
                  .reduce((s, r) => s + Number(r.qty || 0) * (Number(r.konversi) > 0 ? Number(r.konversi) : 1), 0);
                const kurang = lama - sekarang;
                if (kurang <= item.stok + 0.000001) return null;
                return (
                  <p className="col-span-12 text-xs text-red-600">
                    Stok {item.nama} tinggal {formatJumlah(item.stok)}, pengurangan melebihi stok
                  </p>
                );
              })()}
              {item && jual && (() => {
                const konv = Number(b.konversi) > 0 ? Number(b.konversi) : 1;
                const terpakai = baris
                  .filter((r) => r.produk_id === b.produk_id)
                  .reduce((s, r) => s + Number(r.qty || 0) * (Number(r.konversi) > 0 ? Number(r.konversi) : 1), 0);
                const ada = item.stok + (cadangan[b.produk_id] ?? 0);
                if (terpakai <= ada + 0.000001) return null;
                return (
                  <p className="col-span-12 text-xs text-red-600">
                    Stok {item.nama}{b.satuan ? ` ${b.satuan}` : ""} tinggal {formatJumlah(ada / konv)}
                  </p>
                );
              })()}
            </div>
          );
        })}
        <button type="button" onClick={() => setBaris((rows) => [...rows, { key: String(Date.now()), produk_id: "", satuan: "", konversi: "1", qty: "1", harga: "" }])} className="text-sm text-orange-700">
          + Baris
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        {jual && (
          <label className="text-sm text-gray-600">
            Diskon
            <InputUang value={diskon} onChange={setDiskon} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-right" />
          </label>
        )}
        {jual && saluran === "kasir" && cara === "kasir" && (
          <>
            <label className="text-sm text-gray-600">
              Bayar
              <InputUang value={bayar} onChange={setBayar} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-right" />
            </label>
            <label className="text-sm text-gray-600">
              Kembalian
              <p className="mt-1 w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-right font-medium text-gray-900">{formatRp(kembalian)}</p>
            </label>
          </>
        )}
        {!jual && (
          <label className="text-sm text-gray-600">
            Dibayar sekarang (kosong = lunas)
            <InputUang value={dibayar} onChange={setDibayar} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-right" />
          </label>
        )}
        {!jual && (
          <p className="text-xs leading-5 text-gray-600 md:col-span-3">
            {penjelasanKas || "Kosong berarti nota lunas. Akun kas atau bank dipilih saat hutang dilunasi, bukan di form ini."}
          </p>
        )}
        <label className="text-sm text-gray-600 md:col-span-3">
          Catatan
          <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2" />
        </label>
      </div>
      {!jual && lampiranPb.length > 0 && (
        <div className="mb-4 space-y-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-3">
          <p className="text-sm font-medium text-gray-900">
            Lampiran dari pesanan{nomorPb ? ` ${nomorPb}` : ""}
          </p>
          <p className="text-xs text-gray-600">Hanya lihat. Ubah foto di menu Pesanan Pembelian.</p>
          {(["nota", "bayar", "terima"] as const).map((jenis) => {
            const daftar = lampiranPb.filter((item) => item.jenis === jenis);
            if (daftar.length === 0) return null;
            const judul = jenis === "nota" ? "Nota / faktur" : jenis === "bayar" ? "Bukti bayar" : "Foto penerimaan";
            return (
              <div key={jenis}>
                <p className="text-xs font-medium text-gray-700">{judul}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {daftar.map((item, i) => {
                    const namaBarang = item.produkId
                      ? (produk.find((p) => p.id === item.produkId)?.nama ?? "Barang")
                      : null;
                    return (
                      <button
                        key={`${item.nama}-${i}`}
                        type="button"
                        onClick={() => setLihatFoto(item.tampil)}
                        className="overflow-hidden rounded-lg border border-gray-200 bg-white"
                        title={namaBarang ? `${judul}: ${namaBarang}` : judul}
                      >
                        <img src={item.tampil} alt={item.nama} className="h-24 w-24 object-cover" />
                        {namaBarang && (
                          <span className="block max-w-24 truncate px-1 py-0.5 text-[10px] text-gray-600">{namaBarang}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-gray-800">Total {formatRp(grand)}</p>
        <div className="flex flex-wrap gap-2">
          {jual ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuCetak((buka) => !buka)}
                disabled={!baris.some((b) => b.produk_id && Number(b.qty) > 0)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Cetak/PDF
              </button>
              {menuCetak && (
                <div className="absolute bottom-full right-0 z-10 mb-1 w-44 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                  <button type="button" onClick={() => cetakDokumen("nota")} className="block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50">
                    Cetak nota
                  </button>
                  <button type="button" onClick={() => cetakDokumen("surat")} className="block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50">
                    Cetak surat jalan
                  </button>
                  <button type="button" onClick={cetakPos} className="block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-50">
                    Cetak POS
                  </button>
                </div>
              )}
            </div>
          ) : (
            <TombolCetak
              disabled={!baris.some((b) => b.produk_id && Number(b.qty) > 0)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-800 disabled:cursor-not-allowed disabled:opacity-40"
            />
          )}
          {onBatal && (
            <button type="button" onClick={onBatal} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700">
              Batal
            </button>
          )}
          <button type="button" onClick={() => simpan(false)} disabled={saving || user?.latihan} className="bg-orange-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50">
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
        </div>
      </div>
      <LembarNota
        jual={jual}
        nomor={nomorNota || nomor}
        tanggal={tanggal}
        pihak={pihak.find((p) => p.id === pihakId) ?? null}
        baris={baris}
        produk={produk}
        total={total}
        diskon={Number(diskon || 0)}
        grand={grand}
        catatan={catatan}
        pengirim={caraKirim === "dikirim" ? namaSupir.trim() : null}
        penerima={bekonPoId ? penerimaBekon : (pihak.find((p) => p.id === pihakId)?.nama || "Umum")}
      />
      {lihatFoto && createPortal(
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onClick={() => setLihatFoto(null)}>
          <img src={lihatFoto} alt="Lampiran pembelian" className="max-h-[90vh] max-w-full rounded-lg bg-white object-contain" />
        </div>,
        document.body
      )}
    </div>
  );
}

function nomorBerikutnya(nomor: string) {
  const pisah = nomor.lastIndexOf("-");
  const angka = Number(nomor.slice(pisah + 1)) + 1;
  return `${nomor.slice(0, pisah)}-${String(angka).padStart(3, "0")}`;
}

async function nomorKasirBebas(dariJl: string) {
  const ekor = dariJl.slice(3);
  const hari = ekor.slice(0, 6);
  const { data, error } = await db()
    .from("penjualan")
    .select("nomor_nota")
    .or(`nomor_nota.like.JL-${hari}-%,nomor_nota.like.KSR-${hari}-%`);
  if (error) throw new Error(error.message);
  const dipakai = new Set((data ?? []).map((row) => (row as { nomor_nota: string }).nomor_nota));
  let calon = `KSR-${ekor}`;
  if (!dipakai.has(calon)) return calon;
  let n = 0;
  for (const nomor of dipakai) {
    const angka = Number(nomor.slice(nomor.lastIndexOf("-") + 1));
    if (angka > n) n = angka;
  }
  do {
    n += 1;
    calon = `KSR-${hari}-${String(n).padStart(3, "0")}`;
  } while (dipakai.has(calon));
  return calon;
}

function LembarNota({
  jual,
  nomor,
  tanggal,
  pihak,
  baris,
  produk,
  total,
  diskon,
  grand,
  catatan,
  pengirim = null,
  penerima = "",
}: {
  jual: boolean;
  nomor: string;
  tanggal: string;
  pihak: Pihak | null;
  baris: Baris[];
  produk: ProdukRingkas[];
  total: number;
  diskon: number;
  grand: number;
  catatan: string;
  pengirim?: string | null;
  penerima?: string;
}) {
  const isi = baris.filter((b) => b.produk_id && Number(b.qty) > 0);
  const barisCetak = isi.map((b) => {
    const item = produk.find((p) => p.id === b.produk_id);
    const jumlah = Number(String(b.qty).replace(",", ".") || 0) * angkaUang(b.harga);
    return {
      key: b.key,
      nama: item?.nama || "Barang",
      qty: `${Number(b.qty)}${b.satuan ? ` ${b.satuan}` : ""}`,
      harga: formatRp(angkaUang(b.harga)),
      jumlah: formatRp(jumlah),
    };
  });
  const identitas = {
    nomor,
    tanggal,
    pihakLabel: jual ? "Pelanggan" : "Supplier",
    pihak: pihak?.nama || (jual ? "Umum" : "Supplier belum dipilih"),
    alamat: pihak?.alamat ?? undefined,
    telepon: pihak?.telepon ?? undefined,
    baris: barisCetak,
    catatan,
  };
  return (
    <>
      <LembarCetak
        {...identitas}
        judul={jual ? "Nota Penjualan" : "Nota Pembelian"}
        kelas="lembar-nota"
        tambahan={jual && diskon > 0 ? [{ label: "Subtotal", nilai: formatRp(total) }, { label: "Diskon", nilai: formatRp(diskon) }] : undefined}
        total={grand}
      />
      {jual && (
        <LembarCetak
          {...identitas}
          judul="Surat Jalan"
          kelas="lembar-surat"
          tanpaHarga
          total={0}
          pengirim={pengirim}
          penerima={penerima}
        />
      )}
    </>
  );
}

function CariPihak({
  daftar,
  nilai,
  umum,
  onPilih,
}: {
  daftar: Pihak[];
  nilai: string;
  umum: boolean;
  onPilih: (id: string) => void;
}) {
  const terpilih = daftar.find((p) => p.id === nilai) ?? null;
  const inputRef = useRef<HTMLInputElement>(null);
  const [teks, setTeks] = useState("");
  const [buka, setBuka] = useState(false);
  const [aktif, setAktif] = useState(0);
  const [kotak, setKotak] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const kata = teks.trim().toLowerCase();
  const hasil = useMemo(() => {
    if (!kata) return [];
    return daftar.filter((p) => p.nama.toLowerCase().includes(kata)).slice(0, 20);
  }, [daftar, kata]);
  const tampilUmum = umum && (kata.length === 0 || "umum".includes(kata));
  const jumlah = hasil.length + (tampilUmum ? 1 : 0);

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

  function pilihAktif() {
    if (tampilUmum && aktif === 0) {
      pilih("", "");
      return;
    }
    const item = hasil[aktif - (tampilUmum ? 1 : 0)];
    if (item) pilih(item.id, item.nama);
  }

  const menu = buka && kotak ? createPortal(
    <div
      style={{ top: kotak.top, bottom: kotak.bottom, left: kotak.left, width: kotak.width }}
      className="fixed z-[70] max-h-60 overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg"
    >
      {kata.length < 1 ? (
        <>
          {tampilUmum && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAktif(0)}
              onClick={() => pilih("", "")}
              className={`block w-full px-3 py-2 text-left text-sm ${aktif === 0 ? "bg-orange-50" : "hover:bg-gray-50"}`}
            >
              — Umum —
            </button>
          )}
          <p className="px-3 py-2 text-xs text-gray-500">Ketik untuk menyaring nama.</p>
        </>
      ) : jumlah === 0 ? (
        <p className="px-3 py-2 text-xs text-gray-500">Tidak ada nama dengan kata itu.</p>
      ) : (
        <>
          {tampilUmum && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAktif(0)}
              onClick={() => pilih("", "")}
              className={`block w-full px-3 py-2 text-left text-sm ${aktif === 0 ? "bg-orange-50" : "hover:bg-gray-50"}`}
            >
              — Umum —
            </button>
          )}
          {hasil.map((p, i) => {
            const index = i + (tampilUmum ? 1 : 0);
            return (
              <button
                key={p.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setAktif(index)}
                onClick={() => pilih(p.id, p.nama)}
                className={`block w-full px-3 py-2 text-left text-sm ${index === aktif ? "bg-orange-50" : "hover:bg-gray-50"}`}
              >
                {p.nama}
              </button>
            );
          })}
        </>
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative mt-1">
      <input
        ref={inputRef}
        value={buka || !terpilih ? teks : terpilih.nama}
        onChange={(e) => {
          setTeks(e.target.value);
          setBuka(true);
          setAktif(0);
          if (nilai) onPilih("");
        }}
        onFocus={(e) => {
          setTeks(terpilih ? terpilih.nama : "");
          setBuka(true);
          e.currentTarget.select();
        }}
        onBlur={() => window.setTimeout(() => {
          setBuka(false);
          if (!nilai) setTeks("");
        }, 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setBuka(true);
            setAktif((i) => Math.min(i + 1, Math.max(jumlah - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setAktif((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && buka && jumlah > 0) {
            e.preventDefault();
            pilihAktif();
          } else if (e.key === "Escape") {
            setBuka(false);
          }
        }}
        placeholder={umum ? "Ketik nama, kosong = umum" : "Ketik nama supplier"}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
      />
      {menu}
    </div>
  );
}

function labelPilihan(pilihan: Pilihan) {
  const nama = `${pilihan.nama}${pilihan.kode_sku ? ` (${pilihan.kode_sku})` : ""}`;
  return pilihan.satuan ? `${nama} — ${pilihan.satuan}` : nama;
}

function CariBarang({
  produk,
  produkId,
  satuan,
  onPilih,
}: {
  produk: ProdukRingkas[];
  produkId: string;
  satuan: string;
  onPilih: (pilihan: Pilihan | null) => void;
}) {
  const terpilih = useMemo(() => {
    for (const item of produk) {
      if (item.id !== produkId) continue;
      const semua = daftarPilihan(item);
      return semua.find((p) => p.satuan === satuan) ?? semua[0] ?? null;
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

  function pilih(pilihan: Pilihan) {
    onPilih(pilihan);
    setTeks(labelPilihan(pilihan));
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
            {labelPilihan(pilihan)} — stok {formatJumlah(pilihan.stok / pilihan.konversi)}
          </button>
        ))
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className="col-span-5 relative">
      <input
        ref={inputRef}
        value={buka || !terpilih ? teks : labelPilihan(terpilih)}
        onChange={(e) => {
          setTeks(e.target.value);
          setBuka(true);
          setAktif(0);
          if (produkId) onPilih(null);
        }}
        onFocus={(e) => {
          setTeks(terpilih ? labelPilihan(terpilih) : teks);
          setBuka(true);
          e.currentTarget.select();
        }}
        onBlur={() => window.setTimeout(() => setBuka(false), 120)}
        onKeyDown={(e) => {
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
          } else if (e.key === "Escape") {
            setBuka(false);
          }
        }}
        placeholder="Ketik nama atau SKU barang"
        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
      />
      {menu}
    </div>
  );
}
