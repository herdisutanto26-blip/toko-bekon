"use client";

import { useEffect, useMemo, useState } from "react";
import { TombolCetak } from "@/components/Cetak";
import InputUang from "@/components/InputUang";
import { db, rpc } from "@/lib/api";
import { muatMutasiAkun, saldoAwalIpos } from "@/lib/akuntansi";
import { useAuth } from "@/lib/auth";
import { formatRp, todayIso } from "@/lib/format";
import { bandingKode, type AkunPerkiraan } from "@/lib/perkiraan";

type BarisUang = { id: string; tanggal: string; nomor: string; keterangan: string; jumlah: number; manual: boolean; akun: string };
type Keluar = { id: string; jenis: string; keterangan: string; jumlah: number; nomor_beli: string | null; akun: string };
type Lembar = {
  tanggal: string;
  uang_awal: number;
  asal_awal: string;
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

function angka(nilai: unknown) {
  const n = Number(nilai);
  return Number.isFinite(n) ? n : 0;
}

function daftarUang(nilai: unknown): BarisUang[] {
  if (!Array.isArray(nilai)) return [];
  return nilai.map((row) => {
    const item = row as Record<string, unknown>;
    return {
      id: String(item.id ?? ""),
      tanggal: String(item.tanggal ?? ""),
      nomor: String(item.nomor ?? ""),
      keterangan: String(item.keterangan ?? ""),
      jumlah: angka(item.jumlah),
      manual: item.manual === true,
      akun: String(item.akun ?? ""),
    };
  });
}

function bacaLembar(data: unknown): Lembar {
  const mentah = (typeof data === "string" ? JSON.parse(data) : data) as Record<string, unknown>;
  const hitung = mentah.uang_hitung;
  return {
    tanggal: String(mentah.tanggal ?? ""),
    uang_awal: angka(mentah.uang_awal),
    asal_awal: String(mentah.asal_awal ?? ""),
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
            akun: String(item.akun ?? ""),
          };
        })
      : [],
    keluar_lain: daftarUang(mentah.keluar_lain),
    masuk_total: angka(mentah.masuk_total),
    keluar_total: angka(mentah.keluar_total),
    harus: angka(mentah.harus),
  };
}

function akarKode(daftar: AkunPerkiraan[], akun: AkunPerkiraan) {
  let sekarang: AkunPerkiraan | undefined = akun;
  const lihat = new Set<string>();
  while (sekarang?.induk_id && !lihat.has(sekarang.id)) {
    lihat.add(sekarang.id);
    const induk = daftar.find((item) => item.id === sekarang?.induk_id);
    if (!induk) break;
    sekarang = induk;
  }
  return (sekarang?.kode ?? akun.kode).split("-")[0];
}

function akunDetail(daftar: AkunPerkiraan[], akar: string) {
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && akarKode(daftar, akun) === akar)
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

function akunKasLawan(daftar: AkunPerkiraan[]) {
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && akun.kode.startsWith("1-11") && akun.kode !== "1-1110")
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

function teksTanggal(iso: string) {
  const [tahun, bulan, hari] = iso.split("-");
  return hari && bulan && tahun ? `${hari}/${bulan}/${tahun}` : iso;
}

function catatanAwal(satuHari: boolean) {
  return satuHari ? "Saldo buku Kas kasir sebelum tanggal ini" : "Saldo buku Kas kasir sebelum tanggal Dari";
}

type MutasiKas = { tanggal: string; nomor: string; keterangan: string | null; debit: number; kredit: number };

function bukuKas(baris: MutasiKas[], dari: string, sampai: string) {
  let awal = saldoAwalIpos["1-1110"] ?? 0;
  const masuk: BarisUang[] = [];
  const keluar: BarisUang[] = [];
  for (const item of baris) {
    if (item.tanggal < dari) {
      awal += item.debit - item.kredit;
      continue;
    }
    if (item.tanggal > sampai) continue;
    const dasar = { id: "", tanggal: item.tanggal, nomor: item.nomor, keterangan: item.keterangan ?? "", manual: false, akun: "" };
    if (item.debit > 0) masuk.push({ ...dasar, jumlah: item.debit });
    if (item.kredit > 0) keluar.push({ ...dasar, jumlah: item.kredit });
  }
  const masukTotal = masuk.reduce((s, item) => s + item.jumlah, 0);
  const keluarTotal = keluar.reduce((s, item) => s + item.jumlah, 0);
  return { awal, masuk, keluar, masukTotal, keluarTotal, harus: awal + masukTotal - keluarTotal };
}

function tempelHapus(baris: BarisUang[], sumber: BarisUang[]) {
  return baris.map((row) => {
    const cocok = sumber.find((item) => item.id && item.manual && item.nomor === row.nomor);
    return cocok ? { ...row, id: cocok.id, manual: true, akun: cocok.akun || row.akun } : row;
  });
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

function BarisKas({
  tanggal,
  nomor,
  keterangan,
  akun,
  jumlah,
  onHapus,
  sibuk,
}: {
  tanggal?: string;
  nomor: string;
  keterangan: string;
  akun?: string;
  jumlah: number;
  onHapus?: () => void;
  sibuk: boolean;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-gray-100 py-2 text-sm">
      {tanggal ? <span className="w-24 shrink-0 text-gray-500">{teksTanggal(tanggal)}</span> : null}
      <span className="w-28 shrink-0 text-gray-500">{nomor}</span>
      <span className="min-w-0 flex-1">{keterangan || "—"}{akun ? <span className="text-gray-500"> · {akun}</span> : null}</span>
      <span className="font-medium">{formatRp(jumlah)}</span>
      {onHapus ? (
        <button type="button" onClick={onHapus} disabled={sibuk} className="text-red-600 hover:underline disabled:opacity-50">
          Hapus
        </button>
      ) : <span className="w-12" />}
    </div>
  );
}

function FormManual({
  grup,
  kode,
  onKode,
  ket,
  jumlah,
  onKet,
  onJumlah,
  onSimpan,
  sibuk,
  tombol,
  kosong,
}: {
  grup: { label: string; akun: AkunPerkiraan[] }[];
  kode: string;
  onKode: (nilai: string) => void;
  ket: string;
  jumlah: string;
  onKet: (nilai: string) => void;
  onJumlah: (nilai: string) => void;
  onSimpan: () => void;
  sibuk: boolean;
  tombol: string;
  kosong: string;
}) {
  const ada = grup.some((item) => item.akun.length > 0);
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-[16rem_1fr_12rem_auto] lg:items-end">
      <label className="text-sm text-gray-600">
        Lawan akun
        {!ada ? (
          <p className="mt-1 text-sm text-gray-500">{kosong}</p>
        ) : (
          <select value={kode} onChange={(e) => onKode(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
            <option value="">Pilih akun</option>
            {grup.map((item) => item.akun.length === 0 ? null : (
              <optgroup key={item.label} label={item.label}>
                {item.akun.map((akun) => (
                  <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </label>
      <label className="text-sm text-gray-600">
        Keterangan
        <input value={ket} onChange={(e) => onKet(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
      </label>
      <label className="text-sm text-gray-600">
        Jumlah
        <InputUang value={jumlah} onChange={onJumlah} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
      </label>
      <button type="button" onClick={onSimpan} disabled={sibuk} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50">
        {tombol}
      </button>
    </div>
  );
}

export default function KasKasirPage() {
  const { user } = useAuth();
  const [dari, setDari] = useState(todayIso());
  const [sampai, setSampai] = useState(todayIso());
  const [lembar, setLembar] = useState<Lembar | null>(null);
  const [awal, setAwal] = useState("");
  const [hitung, setHitung] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [pesan, setPesan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [segar, setSegar] = useState(0);
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [kodeMasuk, setKodeMasuk] = useState("");
  const [ketMasuk, setKetMasuk] = useState("");
  const [jumlahMasuk, setJumlahMasuk] = useState("");
  const [kodeKeluar, setKodeKeluar] = useState("");
  const [ketKeluar, setKetKeluar] = useState("");
  const [jumlahKeluar, setJumlahKeluar] = useState("");
  const [mutasi, setMutasi] = useState<MutasiKas[] | null>(null);

  useEffect(() => {
    void Promise.resolve(
      db()
        .from("akun_perkiraan")
        .select("id,kode,nama,jenis,induk_id,aktif")
        .eq("aktif", true),
    )
      .then(({ data }) => setPerkiraan((data ?? []) as AkunPerkiraan[]))
      .catch(() => setPerkiraan([]));
  }, []);

  const rentangValid = Boolean(dari && sampai && dari <= sampai);
  const satuHari = rentangValid && dari === sampai;

  useEffect(() => {
    if (!satuHari) {
      setLembar(null);
      setMemuat(false);
      return;
    }
    let batal = false;
    setMemuat(true);
    setError("");
    rpc("buka_kas_kasir", { tanggal: dari })
      .then((data) => {
        if (batal) return;
        const hasil = bacaLembar(data);
        setLembar(hasil);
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
  }, [dari, satuHari, segar]);

  useEffect(() => {
    let batal = false;
    muatMutasiAkun("1-1110")
      .then((data) => {
        if (!batal) setMutasi(data);
      })
      .catch((err: unknown) => {
        if (!batal) setError(err instanceof Error ? err.message : "Gagal memuat buku kas");
      });
    return () => {
      batal = true;
    };
  }, [segar]);

  const buku = useMemo(() => (mutasi && rentangValid ? bukuKas(mutasi, dari, sampai) : null), [mutasi, dari, sampai, rentangValid]);
  const masukBuku = useMemo(() => {
    if (!buku) return [];
    return satuHari && lembar ? tempelHapus(buku.masuk, lembar.masuk) : buku.masuk;
  }, [buku, lembar, satuHari]);
  const keluarBuku = useMemo(() => {
    if (!buku) return [];
    if (!satuHari || !lembar) return buku.keluar;
    return buku.keluar.map((row) => {
      const cocok = lembar.pengeluaran.find((item) =>
        (item.jenis === "keluar" || item.jenis === "biaya") && item.jumlah === row.jumlah && row.keterangan.includes(item.keterangan),
      );
      return cocok ? { ...row, id: cocok.id, manual: true, akun: cocok.akun || row.akun } : row;
    });
  }, [buku, lembar, satuHari]);

  useEffect(() => {
    if (!buku) return;
    setAwal(String(Math.round(buku.awal)));
  }, [buku]);

  const kasLawan = akunKasLawan(perkiraan);
  const pendapatan = akunDetail(perkiraan, "4");
  const beban = akunDetail(perkiraan, "5");
  const biaya = akunDetail(perkiraan, "6");
  const harus = buku?.harus ?? lembar?.harus ?? 0;
  const selisih = lembar?.uang_hitung == null ? null : lembar.uang_hitung - harus;
  const catatanSelisih = selisih == null ? "Belum dihitung" : selisih === 0 ? "Pas" : selisih > 0 ? "Lebih" : "Kurang";
  const tampil = Boolean(buku && !memuat && rentangValid && (!satuHari || lembar));
  const teksPeriode = satuHari ? teksTanggal(dari) : `${teksTanggal(dari)} s.d. ${teksTanggal(sampai)}`;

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
        tanggal: dari,
        uang_awal: Number(awal || 0),
        uang_hitung: hitung,
        dicatat_oleh: user?.nama ?? "",
      });
      setPesan("Hitungan kas tersimpan.");
    });
  }

  function catat(arah: "masuk" | "keluar") {
    const keterangan = arah === "masuk" ? ketMasuk : ketKeluar;
    const jumlah = arah === "masuk" ? jumlahMasuk : jumlahKeluar;
    const kodeLawan = arah === "masuk" ? kodeMasuk : kodeKeluar;
    void jalankan(async () => {
      if (!kodeLawan) throw new Error(arah === "masuk" ? "Pilih akun kas atau pendapatan" : "Pilih akun kas, beban, atau biaya");
      await rpc("catat_mutasi_kas", {
        tanggal: dari,
        arah,
        kode_lawan: kodeLawan,
        keterangan,
        jumlah: Number(jumlah || 0),
        dicatat_oleh: user?.nama ?? "",
      });
      if (arah === "masuk") {
        setKetMasuk("");
        setJumlahMasuk("");
        setPesan("Uang masuk tercatat di kas dan jurnal.");
      } else {
        setKetKeluar("");
        setJumlahKeluar("");
        setPesan("Uang keluar tercatat di kas dan jurnal.");
      }
    });
  }

  function hapus(id: string) {
    if (!window.confirm("Hapus catatan ini dari kas dan jurnal?")) return;
    void jalankan(async () => {
      await rpc("hapus_mutasi_kas", { id });
      setPesan("Catatan kas dihapus.");
    });
  }

  return (
    <div>
      <div className="no-print">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Kas Kasir</h1>
            <p className="mt-1 max-w-2xl text-sm text-gray-500">
              Satu lembar untuk laci toko. Penjualan dan pelunasan kasir masuk sendiri. Uang masuk lain memakai akun kas atau pendapatan. Uang keluar memakai akun kas, beban, atau biaya. Beli barang dicatat di menu Pembelian. Isi Dari dan Sampai untuk melihat riwayat beberapa hari.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm text-gray-600">
              Dari
              <input
                type="date"
                value={dari}
                onChange={(e) => setDari(e.target.value)}
                className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-sm text-gray-600">
              Sampai
              <input
                type="date"
                value={sampai}
                onChange={(e) => setSampai(e.target.value)}
                className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            <TombolCetak disabled={!tampil} />
          </div>
        </div>

        {error ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        {pesan ? <p className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{pesan}</p> : null}
        {!rentangValid ? <p className="mb-4 text-sm text-red-700">Tanggal Dari harus sama atau lebih awal dari Sampai.</p> : null}
        {rentangValid && !error && (memuat || !buku) ? <p className="text-sm text-gray-500">Memuat lembar kas...</p> : null}

        {tampil && buku && (
          <>
            {!satuHari ? <p className="mb-4 text-sm text-gray-500">Riwayat {teksPeriode}. Hitungan fisik dan tambah uang tetap lewat satu hari: samakan tanggal Dari dan Sampai.</p> : null}
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Kartu label="Uang awal" nilai={formatRp(buku.awal)} catatan={catatanAwal(satuHari)} />
              <Kartu label="Uang masuk" nilai={formatRp(buku.masukTotal)} />
              <Kartu label="Uang keluar" nilai={formatRp(buku.keluarTotal)} />
              <Kartu label="Uang yang harus ada" nilai={formatRp(harus)} catatan={satuHari ? undefined : "Saldo buku pada akhir rentang"} />
              {satuHari && lembar ? <Kartu label="Uang dihitung" nilai={lembar.uang_hitung == null ? "—" : formatRp(lembar.uang_hitung)} /> : null}
              {satuHari && lembar ? <Kartu label="Selisih" nilai={selisih == null ? "—" : formatRp(Math.abs(selisih))} catatan={catatanSelisih} /> : null}
            </div>

            {satuHari && lembar ? <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-3 font-semibold text-gray-800">Hitungan</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-gray-600">
                  Uang awal
                  <input
                    value={awal === "" ? "" : formatRp(Number(awal))}
                    onChange={(e) => {
                      const negatif = e.target.value.includes("-");
                      const digit = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
                      setAwal(digit ? `${negatif ? "-" : ""}${digit}` : "");
                    }}
                    inputMode="decimal"
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                  />
                </label>
                <label className="text-sm text-gray-600">
                  Uang dihitung
                  <InputUang value={hitung} onChange={setHitung} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
                </label>
              </div>
              <p className="mt-2 text-xs text-gray-500">Uang awal, uang masuk, dan uang keluar mengikuti buku besar Kas kasir. Uang dihitung adalah uang fisik saat tutup kas.</p>
              <button
                type="button"
                onClick={simpanHitung}
                disabled={sibuk}
                className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              >
                Simpan hitungan
              </button>
            </section> : null}

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-1 font-semibold text-gray-800">Uang masuk</h2>
              <p className="mb-2 text-sm text-gray-500">Penjualan dan pelunasan kasir muncul sendiri. Uang lain yang masuk ke laci memakai akun kas atau pendapatan dari Akun Perkiraan.</p>
              {masukBuku.length === 0 ? <p className="text-sm text-gray-500">{satuHari ? "Belum ada uang masuk ke kasir pada tanggal ini." : "Belum ada uang masuk pada rentang ini."}</p> : masukBuku.map((row, i) => (
                <BarisKas
                  key={`${row.tanggal}-${row.nomor}-${row.id}-${i}`}
                  tanggal={satuHari ? undefined : row.tanggal}
                  nomor={row.nomor}
                  keterangan={row.keterangan}
                  akun={row.manual ? row.akun : ""}
                  jumlah={row.jumlah}
                  sibuk={sibuk}
                  onHapus={row.manual && row.id ? () => hapus(row.id) : undefined}
                />
              ))}
              {satuHari ? <FormManual
                grup={[{ label: "Kas", akun: kasLawan }, { label: "Pendapatan", akun: pendapatan }]}
                kode={kodeMasuk}
                onKode={setKodeMasuk}
                ket={ketMasuk}
                jumlah={jumlahMasuk}
                onKet={setKetMasuk}
                onJumlah={setJumlahMasuk}
                onSimpan={() => catat("masuk")}
                sibuk={sibuk}
                tombol="Tambah masuk"
                kosong="Belum ada akun kas atau pendapatan. Tambah dulu di menu Akun Perkiraan."
              /> : null}
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-1 font-semibold text-gray-800">Uang keluar</h2>
              <p className="mb-2 text-sm text-gray-500">Retur tunai muncul sendiri. Lawan akun mengikuti Akun Perkiraan: kas, beban, atau biaya. Beli barang dicatat di menu Pembelian.</p>
              {keluarBuku.length === 0 ? (
                <p className="text-sm text-gray-500">{satuHari ? "Belum ada uang keluar." : "Belum ada uang keluar pada rentang ini."}</p>
              ) : keluarBuku.map((row, i) => (
                <BarisKas
                  key={`${row.tanggal}-${row.nomor}-${row.id}-${i}`}
                  tanggal={satuHari ? undefined : row.tanggal}
                  nomor={row.nomor}
                  keterangan={row.keterangan}
                  akun={row.manual ? row.akun : ""}
                  jumlah={row.jumlah}
                  sibuk={sibuk}
                  onHapus={row.manual && row.id ? () => hapus(row.id) : undefined}
                />
              ))}
              {satuHari ? <FormManual
                grup={[{ label: "Kas", akun: kasLawan }, { label: "Beban", akun: beban }, { label: "Biaya", akun: biaya }]}
                kode={kodeKeluar}
                onKode={setKodeKeluar}
                ket={ketKeluar}
                jumlah={jumlahKeluar}
                onKet={setKetKeluar}
                onJumlah={setJumlahKeluar}
                onSimpan={() => catat("keluar")}
                sibuk={sibuk}
                tombol="Tambah keluar"
                kosong="Belum ada akun kas, beban, atau biaya. Tambah dulu di menu Akun Perkiraan."
              /> : null}
            </section>
          </>
        )}
      </div>

      {tampil && buku && (
        <article className="rekap-cetak text-gray-900">
          <style>{`@media print { @page { size: A4; margin: 12mm; } }`}</style>
          <header className="mb-4 border-b border-gray-400 pb-3">
            <p className="text-sm font-semibold">Toko Bekon</p>
            <h1 className="text-xl font-bold">Pertanggungjawaban Kas Kasir</h1>
            <p className="mt-1 text-sm">{satuHari ? "Tanggal" : "Periode"}: {teksPeriode}</p>
            {satuHari && lembar ? <p className="text-sm">Dihitung oleh: {lembar.dicatat_oleh || user?.nama || "—"}</p> : null}
          </header>
          <table className="w-full border-collapse text-sm">
            <tbody>
              <tr className="border-b border-gray-200"><td className="py-1">Uang awal</td><td className="py-1 text-right">{formatRp(buku.awal)}</td></tr>
              <tr className="border-b border-gray-200"><td className="py-1">Uang masuk</td><td className="py-1 text-right">{formatRp(buku.masukTotal)}</td></tr>
              {masukBuku.map((row, i) => (
                <tr key={`m-${i}`} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{satuHari ? "" : `${teksTanggal(row.tanggal)} `}{row.nomor} {row.keterangan}{row.manual && row.akun ? ` · ${row.akun}` : ""}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              <tr className="border-b border-gray-200"><td className="py-1">Uang keluar</td><td className="py-1 text-right">{formatRp(buku.keluarTotal)}</td></tr>
              {keluarBuku.map((row, i) => (
                <tr key={`k-${i}`} className="border-b border-gray-100">
                  <td className="py-1 pl-4">{satuHari ? "" : `${teksTanggal(row.tanggal)} `}{row.nomor} {row.keterangan}{row.manual && row.akun ? ` · ${row.akun}` : ""}</td>
                  <td className="py-1 text-right">{formatRp(row.jumlah)}</td>
                </tr>
              ))}
              <tr className="border-y border-gray-400 font-semibold"><td className="py-2">Uang yang harus ada</td><td className="py-2 text-right">{formatRp(harus)}</td></tr>
              {satuHari && lembar ? <tr><td className="py-1">Uang dihitung</td><td className="py-1 text-right">{lembar.uang_hitung == null ? "—" : formatRp(lembar.uang_hitung)}</td></tr> : null}
              {satuHari && lembar ? <tr className="font-semibold"><td className="py-1">Selisih ({catatanSelisih})</td><td className="py-1 text-right">{selisih == null ? "—" : formatRp(Math.abs(selisih))}</td></tr> : null}
            </tbody>
          </table>
        </article>
      )}
    </div>
  );
}
