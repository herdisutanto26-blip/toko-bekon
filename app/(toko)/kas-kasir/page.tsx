"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TombolCetak } from "@/components/Cetak";
import InputUang from "@/components/InputUang";
import { db, rpc, semua } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRp, todayIso } from "@/lib/format";

type Kemasan = { satuan: string; konversi: number | null };
type Produk = {
  id: string;
  nama: string;
  kode_sku: string | null;
  harga_beli: number;
  satuan: { nama: string } | null;
  kemasan: Kemasan[] | null;
};
type Pilihan = { id: string; nama: string; kode_sku: string | null; satuan: string; konversi: number; hargaBeli: number };
type Pihak = { id: string; nama: string };
type BarisUang = { nomor: string; keterangan: string; jumlah: number };
type Keluar = { id: string; jenis: string; keterangan: string; jumlah: number; nomor_beli: string | null };
type Lembar = {
  tanggal: string;
  uang_awal: number;
  uang_hitung: number | null;
  dicatat_oleh: string | null;
  masuk: BarisUang[];
  retur: BarisUang[];
  pengeluaran: Keluar[];
  keluar_lain: BarisUang[];
  masuk_total: number;
  keluar_total: number;
  harus: number;
};
type BarisBeli = { key: string; produk_id: string; nama: string; satuan: string; konversi: string; qty: string; harga: string };

function angka(nilai: unknown) {
  const n = Number(nilai);
  return Number.isFinite(n) ? n : 0;
}

function daftarUang(nilai: unknown): BarisUang[] {
  if (!Array.isArray(nilai)) return [];
  return nilai.map((row) => {
    const item = row as Record<string, unknown>;
    return {
      nomor: String(item.nomor ?? ""),
      keterangan: String(item.keterangan ?? ""),
      jumlah: angka(item.jumlah),
    };
  });
}

function bacaLembar(data: unknown): Lembar {
  const mentah = (typeof data === "string" ? JSON.parse(data) : data) as Record<string, unknown>;
  const hitung = mentah.uang_hitung;
  return {
    tanggal: String(mentah.tanggal ?? ""),
    uang_awal: angka(mentah.uang_awal),
    uang_hitung: hitung == null || hitung === "" ? null : angka(hitung),
    dicatat_oleh: mentah.dicatat_oleh ? String(mentah.dicatat_oleh) : null,
    masuk: daftarUang(mentah.masuk),
    retur: daftarUang(mentah.retur),
    pengeluaran: Array.isArray(mentah.pengeluaran)
      ? mentah.pengeluaran.map((row) => {
          const item = row as Record<string, unknown>;
          return {
            id: String(item.id ?? ""),
            jenis: String(item.jenis ?? ""),
            keterangan: String(item.keterangan ?? ""),
            jumlah: angka(item.jumlah),
            nomor_beli: item.nomor_beli ? String(item.nomor_beli) : null,
          };
        })
      : [],
    keluar_lain: daftarUang(mentah.keluar_lain),
    masuk_total: angka(mentah.masuk_total),
    keluar_total: angka(mentah.keluar_total),
    harus: angka(mentah.harus),
  };
}

function teksTanggal(iso: string) {
  const [tahun, bulan, hari] = iso.split("-");
  return hari && bulan && tahun ? `${hari}/${bulan}/${tahun}` : iso;
}

function cocok(nama: string, teks: string) {
  const bagian = teks.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (bagian.length === 0) return false;
  const hay = nama.toLowerCase();
  return bagian.every((kata) => hay.includes(kata));
}

function pilihanProduk(item: Produk): Pilihan[] {
  const kemasan = [...(item.kemasan ?? [])].sort((a, b) => {
    const ka = Number(a.konversi) > 0 ? Number(a.konversi) : 0;
    const kb = Number(b.konversi) > 0 ? Number(b.konversi) : 0;
    return kb - ka || a.satuan.localeCompare(b.satuan, "id");
  });
  const sumber = kemasan.length > 0
    ? kemasan.map((k) => ({ satuan: k.satuan, konversi: Number(k.konversi) > 0 ? Number(k.konversi) : 1 }))
    : [{ satuan: item.satuan?.nama ?? "", konversi: 1 }];
  return sumber.map((k) => ({
    id: item.id,
    nama: item.nama,
    kode_sku: item.kode_sku,
    satuan: k.satuan,
    konversi: k.konversi,
    hargaBeli: Number(item.harga_beli) * k.konversi,
  }));
}

function labelPilihan(pilihan: Pilihan) {
  const nama = `${pilihan.nama}${pilihan.kode_sku ? ` (${pilihan.kode_sku})` : ""}`;
  return pilihan.satuan ? `${nama} — ${pilihan.satuan}` : nama;
}

function CariTeks({
  nilai,
  placeholder,
  kosong,
  hasil,
  label,
  onTeks,
  onPilih,
}: {
  nilai: string;
  placeholder: string;
  kosong: string;
  hasil: { key: string; label: string }[];
  label: string;
  onTeks: (teks: string) => void;
  onPilih: (key: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [teks, setTeks] = useState("");
  const [buka, setBuka] = useState(false);
  const [aktif, setAktif] = useState(0);
  const [kotak, setKotak] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const kata = teks.trim();

  function pilih(key: string, nama: string) {
    onPilih(key);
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
        <p className="px-3 py-2 text-xs text-gray-500">{kosong}</p>
      ) : hasil.length === 0 ? (
        <p className="px-3 py-2 text-xs text-gray-500">Tidak ada yang cocok.</p>
      ) : (
        hasil.map((item, i) => (
          <button
            key={item.key}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setAktif(i)}
            onClick={() => pilih(item.key, item.label)}
            className={`block w-full px-3 py-2 text-left text-sm ${i === aktif ? "bg-orange-50" : "hover:bg-gray-50"}`}
          >
            {item.label}
          </button>
        ))
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative">
      <input
        ref={inputRef}
        value={buka || !label ? teks : label}
        onChange={(e) => {
          setTeks(e.target.value);
          onTeks(e.target.value);
          setBuka(true);
          setAktif(0);
          if (nilai) onPilih("");
        }}
        onFocus={(e) => {
          setTeks(label || teks);
          onTeks(label || teks);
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
            pilih(hasil[aktif].key, hasil[aktif].label);
          } else if (e.key === "Escape") setBuka(false);
        }}
        placeholder={placeholder}
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
      />
      {menu}
    </div>
  );
}

function Kartu({ label, nilai, catatan }: { label: string; nilai: string; catatan?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-gray-900">{nilai}</p>
      {catatan ? <p className="mt-1 text-xs text-gray-500">{catatan}</p> : null}
    </div>
  );
}

function TabelUang({ baris, kosong }: { baris: BarisUang[]; kosong: string }) {
  if (baris.length === 0) return <p className="text-sm text-gray-500">{kosong}</p>;
  return (
    <table className="w-full text-sm">
      <tbody>
        {baris.map((row, i) => (
          <tr key={`${row.nomor}-${i}`} className="border-b border-gray-100">
            <td className="py-2 pr-3 text-gray-500">{row.nomor}</td>
            <td className="py-2 pr-3">{row.keterangan || "—"}</td>
            <td className="py-2 text-right font-medium">{formatRp(row.jumlah)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function KasKasirPage() {
  const { user } = useAuth();
  const [tanggal, setTanggal] = useState(todayIso());
  const [lembar, setLembar] = useState<Lembar | null>(null);
  const [awal, setAwal] = useState("");
  const [hitung, setHitung] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [pesan, setPesan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [segar, setSegar] = useState(0);
  const [ketBiaya, setKetBiaya] = useState("");
  const [jumlahBiaya, setJumlahBiaya] = useState("");
  const [supplier, setSupplier] = useState<Pihak[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [teksSupplier, setTeksSupplier] = useState("");
  const [produk, setProduk] = useState<Produk[]>([]);
  const [teksBarang, setTeksBarang] = useState("");
  const [ketBeli, setKetBeli] = useState("");
  const [barisBeli, setBarisBeli] = useState<BarisBeli[]>([]);

  useEffect(() => {
    semua<Pihak>((dari, sampai) =>
      db().from("supplier").select("id,nama").eq("aktif", true).order("nama").range(dari, sampai)
    ).then(setSupplier).catch(() => setSupplier([]));
    semua<Produk>((dari, sampai) =>
      db()
        .from("produk")
        .select("id,nama,kode_sku,harga_beli,satuan(nama),kemasan:produk_kemasan(satuan,konversi)")
        .eq("aktif", true)
        .order("nama")
        .range(dari, sampai)
    ).then(setProduk).catch(() => setProduk([]));
  }, []);

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    rpc("buka_kas_kasir", { tanggal })
      .then((data) => {
        if (batal) return;
        const hasil = bacaLembar(data);
        setLembar(hasil);
        setAwal(String(Math.round(hasil.uang_awal)));
        setHitung(hasil.uang_hitung == null ? "" : String(Math.round(hasil.uang_hitung)));
      })
      .catch((err: unknown) => {
        if (batal) return;
        setLembar(null);
        setError(err instanceof Error ? err.message : "Gagal membuka kas kasir");
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, [tanggal, segar]);

  const supplierTerpilih = supplier.find((item) => item.id === supplierId) ?? null;
  const hasilSupplier = useMemo(
    () => supplier.filter((item) => cocok(item.nama, teksSupplier)).slice(0, 20).map((item) => ({ key: item.id, label: item.nama })),
    [supplier, teksSupplier]
  );
  const hasilBarang = useMemo(() => {
    const daftar: { key: string; label: string; pilihan: Pilihan }[] = [];
    for (const item of produk) {
      for (const pilihan of pilihanProduk(item)) {
        const label = labelPilihan(pilihan);
        if (!cocok(`${item.nama} ${item.kode_sku ?? ""} ${pilihan.satuan}`, teksBarang)) continue;
        daftar.push({ key: `${pilihan.id}:${pilihan.satuan}`, label, pilihan });
        if (daftar.length >= 20) return daftar;
      }
    }
    return daftar;
  }, [produk, teksBarang]);

  const selisih = lembar?.uang_hitung == null ? null : lembar.uang_hitung - lembar.harus;
  const catatanSelisih = selisih == null ? "Belum dihitung" : selisih === 0 ? "Pas" : selisih > 0 ? "Lebih" : "Kurang";

  async function jalankan(kerja: () => Promise<void>) {
    if (user?.latihan) {
      setError("Mode latihan tidak menyimpan kas.");
      return;
    }
    setSibuk(true);
    setError("");
    setPesan("");
    try {
      await kerja();
      setSegar((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSibuk(false);
    }
  }

  function simpanHitung() {
    void jalankan(async () => {
      await rpc("simpan_kas_harian", {
        tanggal,
        uang_awal: Number(awal || 0),
        uang_hitung: hitung,
        dicatat_oleh: user?.nama ?? "",
      });
      setPesan("Hitungan kas tersimpan.");
    });
  }

  function catatBiaya() {
    void jalankan(async () => {
      await rpc("catat_biaya_kas", {
        tanggal,
        keterangan: ketBiaya,
        jumlah: Number(jumlahBiaya || 0),
        dicatat_oleh: user?.nama ?? "",
      });
      setKetBiaya("");
      setJumlahBiaya("");
      setPesan("Biaya tercatat dan kas berkurang.");
    });
  }

  function catatBeli() {
    const items = barisBeli.map((baris) => ({
      produk_id: baris.produk_id,
      qty: Number(baris.qty),
      satuan: baris.satuan,
      konversi: Number(baris.konversi) || 1,
      harga_satuan: Number(baris.harga || 0),
    }));
    void jalankan(async () => {
      if (!supplierId) throw new Error("Supplier wajib diisi");
      if (items.length === 0 || items.some((item) => !item.produk_id || item.qty <= 0)) {
        throw new Error("Isi barang dan jumlahnya");
      }
      await rpc("catat_beli_kas", {
        tanggal,
        supplier_id: supplierId,
        keterangan: ketBeli,
        dicatat_oleh: user?.nama ?? "",
        items,
      });
      setKetBeli("");
      setSupplierId("");
      setTeksSupplier("");
      setBarisBeli([]);
      setPesan("Pembelian tunai tercatat. Stok bertambah dan kas berkurang.");
    });
  }

  function hapusBiaya(id: string) {
    if (!window.confirm("Hapus biaya ini dari kas?")) return;
    void jalankan(async () => {
      await rpc("hapus_biaya_kas", { id });
      setPesan("Biaya dihapus.");
    });
  }

  function tambahBarang(key: string) {
    const ketemu = hasilBarang.find((item) => item.key === key);
    if (!ketemu) return;
    const pilihan = ketemu.pilihan;
    setBarisBeli((lama) => [
      ...lama,
      {
        key: `${pilihan.id}:${pilihan.satuan}:${Date.now()}`,
        produk_id: pilihan.id,
        nama: labelPilihan(pilihan),
        satuan: pilihan.satuan,
        konversi: String(pilihan.konversi),
        qty: "1",
        harga: String(Math.round(pilihan.hargaBeli)),
      },
    ]);
    setTeksBarang("");
  }

  return (
    <div>
      <div className="no-print">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Kas Kasir</h1>
            <p className="mt-1 max-w-2xl text-sm text-gray-500">
              Satu lembar untuk laci toko. Uang masuk hanya penjualan dan pelunasan yang dibayar ke kasir. Transfer dan tempo tidak masuk. Uang awal mengikuti hitungan kemarin.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={tanggal}
              onChange={(e) => setTanggal(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <TombolCetak disabled={!lembar} />
          </div>
        </div>

        {error ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        {pesan ? <p className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{pesan}</p> : null}
        {memuat ? <p className="text-sm text-gray-500">Memuat lembar kas...</p> : null}

        {lembar && (
          <>
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Kartu label="Uang awal" nilai={formatRp(lembar.uang_awal)} />
              <Kartu label="Uang masuk" nilai={formatRp(lembar.masuk_total)} />
              <Kartu label="Uang keluar" nilai={formatRp(lembar.keluar_total)} />
              <Kartu label="Uang yang harus ada" nilai={formatRp(lembar.harus)} />
              <Kartu label="Uang dihitung" nilai={lembar.uang_hitung == null ? "—" : formatRp(lembar.uang_hitung)} />
              <Kartu label="Selisih" nilai={selisih == null ? "—" : formatRp(Math.abs(selisih))} catatan={catatanSelisih} />
            </div>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-3 font-semibold text-gray-800">Hitungan</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-gray-600">
                  Uang awal
                  <InputUang value={awal} onChange={setAwal} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Uang dihitung
                  <InputUang value={hitung} onChange={setHitung} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
              </div>
              <button
                type="button"
                onClick={simpanHitung}
                disabled={sibuk}
                className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              >
                Simpan hitungan
              </button>
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-2 font-semibold text-gray-800">Uang masuk</h2>
              <TabelUang baris={lembar.masuk} kosong="Belum ada uang masuk ke kasir pada tanggal ini." />
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-2 font-semibold text-gray-800">Uang keluar</h2>
              <TabelUang
                baris={[
                  ...lembar.retur,
                  ...lembar.pengeluaran.map((row) => ({
                    nomor: row.jenis === "barang" ? row.nomor_beli ?? "Beli" : "Biaya",
                    keterangan: row.keterangan,
                    jumlah: row.jumlah,
                  })),
                  ...lembar.keluar_lain,
                ]}
                kosong="Belum ada uang keluar."
              />
              {lembar.pengeluaran.some((row) => row.jenis === "biaya") && (
                <div className="mt-3 space-y-2">
                  {lembar.pengeluaran.filter((row) => row.jenis === "biaya").map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3 text-sm">
                      <span>{row.keterangan} · {formatRp(row.jumlah)}</span>
                      <button type="button" onClick={() => hapusBiaya(row.id)} disabled={sibuk} className="text-red-600 hover:underline disabled:opacity-50">
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-1 font-semibold text-gray-800">Biaya dari kas</h2>
              <p className="mb-3 text-sm text-gray-500">Contoh bensin atau ongkir. Stok tidak berubah.</p>
              <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                <label className="text-sm text-gray-600">
                  Keterangan
                  <input value={ketBiaya} onChange={(e) => setKetBiaya(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Jumlah
                  <InputUang value={jumlahBiaya} onChange={setJumlahBiaya} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
                <button type="button" onClick={catatBiaya} disabled={sibuk} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50">
                  Catat biaya
                </button>
              </div>
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-1 font-semibold text-gray-800">Beli barang mendesak</h2>
              <p className="mb-3 text-sm text-gray-500">Dibayar lunas dari kasir. Stok bertambah dan tidak menimbulkan hutang.</p>
              <label className="mb-3 block text-sm text-gray-600">
                Supplier
                <CariTeks
                  nilai={supplierId}
                  label={supplierTerpilih?.nama ?? ""}
                  placeholder="Ketik nama supplier"
                  kosong="Ketik untuk menyaring nama."
                  hasil={hasilSupplier}
                  onTeks={setTeksSupplier}
                  onPilih={setSupplierId}
                />
              </label>
              <label className="mb-3 block text-sm text-gray-600">
                Keterangan
                <input value={ketBeli} onChange={(e) => setKetBeli(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
              </label>
              <label className="mb-3 block text-sm text-gray-600">
                Barang
                <CariTeks
                  nilai=""
                  label=""
                  placeholder="Ketik nama atau SKU barang"
                  kosong="Ketik untuk menyaring barang."
                  hasil={hasilBarang.map((item) => ({ key: item.key, label: item.label }))}
                  onTeks={setTeksBarang}
                  onPilih={tambahBarang}
                />
              </label>
              {barisBeli.length > 0 && (
                <div className="space-y-2">
                  {barisBeli.map((baris) => (
                    <div key={baris.key} className="grid gap-2 rounded-lg bg-gray-50 p-3 sm:grid-cols-[1fr_6rem_9rem_auto] sm:items-center">
                      <p className="text-sm">{baris.nama}</p>
                      <input
                        value={baris.qty}
                        onChange={(e) => setBarisBeli((lama) => lama.map((item) => item.key === baris.key ? { ...item, qty: e.target.value } : item))}
                        inputMode="decimal"
                        className="rounded-lg border border-gray-300 px-2 py-2 text-sm"
                      />
                      <InputUang
                        value={baris.harga}
                        onChange={(nilai) => setBarisBeli((lama) => lama.map((item) => item.key === baris.key ? { ...item, harga: nilai } : item))}
                        className="rounded-lg border border-gray-300 px-2 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setBarisBeli((lama) => lama.filter((item) => item.key !== baris.key))}
                        className="text-sm text-red-600 hover:underline"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" onClick={catatBeli} disabled={sibuk} className="mt-3 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50">
                Catat pembelian
              </button>
            </section>
          </>
        )}
      </div>

      {lembar && (
        <article className="rekap-cetak text-gray-900">
          <style>{`@media print { @page { size: A4; margin: 12mm; } }`}</style>
          <header className="mb-4 border-b border-gray-400 pb-3">
            <p className="text-sm font-semibold">Toko Bekon</p>
            <h1 className="text-xl font-bold">Pertanggungjawaban Kas Kasir</h1>
            <p className="mt-1 text-sm">Tanggal: {teksTanggal(lembar.tanggal)}</p>
            <p className="text-sm">Dihitung oleh: {lembar.dicatat_oleh || user?.nama || "—"}</p>
          </header>
          <table className="w-full border-collapse text-sm">
            <tbody>
              <tr className="border-b border-gray-200"><td className="py-1">Uang awal</td><td className="py-1 text-right">{formatRp(lembar.uang_awal)}</td></tr>
              <tr className="border-b border-gray-200"><td className="py-1">Uang masuk</td><td className="py-1 text-right">{formatRp(lembar.masuk_total)}</td></tr>
              {lembar.masuk.map((row, i) => (
                <tr key={`m-${i}`} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{row.nomor} {row.keterangan}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              <tr className="border-b border-gray-200"><td className="py-1">Uang keluar</td><td className="py-1 text-right">{formatRp(lembar.keluar_total)}</td></tr>
              {lembar.retur.map((row, i) => (
                <tr key={`r-${i}`} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{row.keterangan}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              {lembar.pengeluaran.map((row) => (
                <tr key={row.id} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{row.jenis === "barang" ? "Beli barang" : "Biaya"} · {row.keterangan}{row.nomor_beli ? ` (${row.nomor_beli})` : ""}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              {lembar.keluar_lain.map((row, i) => (
                <tr key={`k-${i}`} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{row.nomor} {row.keterangan}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              <tr className="border-y border-gray-400 font-semibold"><td className="py-2">Uang yang harus ada</td><td className="py-2 text-right">{formatRp(lembar.harus)}</td></tr>
              <tr><td className="py-1">Uang dihitung</td><td className="py-1 text-right">{lembar.uang_hitung == null ? "—" : formatRp(lembar.uang_hitung)}</td></tr>
              <tr className="font-semibold"><td className="py-1">Selisih ({catatanSelisih})</td><td className="py-1 text-right">{selisih == null ? "—" : formatRp(Math.abs(selisih))}</td></tr>
            </tbody>
          </table>
        </article>
      )}
    </div>
  );
}
