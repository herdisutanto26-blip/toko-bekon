"use client";

import { useEffect, useState } from "react";
import { TombolCetak } from "@/components/Cetak";
import InputUang from "@/components/InputUang";
import { db, rpc } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRp, todayIso } from "@/lib/format";
import { bandingKode, type AkunPerkiraan } from "@/lib/perkiraan";

type BarisUang = { id: string; nomor: string; keterangan: string; jumlah: number; manual: boolean; akun: string };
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

function akunLawan(daftar: AkunPerkiraan[], akar: "4" | "5") {
  const tolak = new Set(akar === "4" ? ["4-1020", "4-1030"] : ["5-1000", "5-1010"]);
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && !tolak.has(akun.kode) && akarKode(daftar, akun) === akar)
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

function akunKasLain(daftar: AkunPerkiraan[]) {
  const tolak = new Set(["1-1110", "1-1300", "1-1310", "1-1320"]);
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && akun.kode.startsWith("1-1") && !tolak.has(akun.kode))
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

function teksTanggal(iso: string) {
  const [tahun, bulan, hari] = iso.split("-");
  return hari && bulan && tahun ? `${hari}/${bulan}/${tahun}` : iso;
}

function catatanAwal(asal: string, awal: number) {
  if (asal === "simpanan") return "Diisi manual";
  if (asal === "hitungan") return "Dari hitungan kas sebelumnya";
  if (asal === "jurnal") return "Dari saldo Kas kasir sebelum tanggal ini";
  return awal === 0 ? "Belum ada hitungan hari sebelumnya" : undefined;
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
  nomor,
  keterangan,
  akun,
  jumlah,
  onHapus,
  sibuk,
}: {
  nomor: string;
  keterangan: string;
  akun?: string;
  jumlah: number;
  onHapus?: () => void;
  sibuk: boolean;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-gray-100 py-2 text-sm">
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
  const [tanggal, setTanggal] = useState(todayIso());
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

  const kasLain = akunKasLain(perkiraan);
  const pendapatan = akunLawan(perkiraan, "4");
  const biaya = akunLawan(perkiraan, "5");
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

  function catat(arah: "masuk" | "keluar") {
    const keterangan = arah === "masuk" ? ketMasuk : ketKeluar;
    const jumlah = arah === "masuk" ? jumlahMasuk : jumlahKeluar;
    const kodeLawan = arah === "masuk" ? kodeMasuk : kodeKeluar;
    void jalankan(async () => {
      if (!kodeLawan) throw new Error(arah === "masuk" ? "Pilih akun kas atau pendapatan" : "Pilih akun kas atau biaya");
      await rpc("catat_mutasi_kas", {
        tanggal,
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
              Satu lembar untuk laci toko. Penjualan dan pelunasan kasir masuk sendiri. Uang lain bisa dicatat sebagai pendapatan, biaya, atau transfer ke kas lain. Beli barang dicatat di menu Pembelian.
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
              <Kartu label="Uang awal" nilai={formatRp(lembar.uang_awal)} catatan={catatanAwal(lembar.asal_awal, lembar.uang_awal)} />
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
              <p className="mt-2 text-xs text-gray-500">Uang awal terisi dari hitungan kas terakhir. Kalau belum pernah dihitung, dipakai saldo jurnal Kas kasir sebelum tanggal ini. Angka itu bisa diubah, lalu disimpan. Uang dihitung adalah uang fisik saat tutup kas.</p>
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
              <h2 className="mb-1 font-semibold text-gray-800">Uang masuk</h2>
              <p className="mb-2 text-sm text-gray-500">Penjualan dan pelunasan kasir muncul sendiri. Uang lain yang masuk ke laci bisa dari kas lain atau akun pendapatan.</p>
              {lembar.masuk.length === 0 ? <p className="text-sm text-gray-500">Belum ada uang masuk ke kasir pada tanggal ini.</p> : lembar.masuk.map((row, i) => (
                <BarisKas
                  key={`${row.nomor}-${row.id}-${i}`}
                  nomor={row.nomor}
                  keterangan={row.keterangan}
                  akun={row.manual ? row.akun : ""}
                  jumlah={row.jumlah}
                  sibuk={sibuk}
                  onHapus={row.manual && row.id ? () => hapus(row.id) : undefined}
                />
              ))}
              <FormManual
                grup={[{ label: "Transfer dari kas lain", akun: kasLain }, { label: "Pendapatan", akun: pendapatan }]}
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
              />
            </section>

            <section className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="mb-1 font-semibold text-gray-800">Uang keluar</h2>
              <p className="mb-2 text-sm text-gray-500">Retur tunai muncul sendiri. Uang yang diambil dari laci ke kas kecil atau kas lain pilih akun kas. Bensin, gaji, dan sewa pilih akun biaya. Beli barang dicatat di menu Pembelian.</p>
              {lembar.retur.length === 0 && lembar.pengeluaran.length === 0 && lembar.keluar_lain.length === 0 ? (
                <p className="text-sm text-gray-500">Belum ada uang keluar.</p>
              ) : (
                <>
                  {lembar.retur.map((row, i) => (
                    <BarisKas key={`retur-${i}`} nomor={row.nomor || "Retur"} keterangan={row.keterangan} jumlah={row.jumlah} sibuk={sibuk} />
                  ))}
                  {lembar.pengeluaran.map((row) => (
                    <BarisKas
                      key={row.id}
                      nomor={row.nomor_beli || (row.jenis === "barang" ? "Beli" : "Keluar")}
                      keterangan={row.keterangan}
                      akun={row.akun}
                      jumlah={row.jumlah}
                      sibuk={sibuk}
                      onHapus={row.jenis === "keluar" || row.jenis === "biaya" ? () => hapus(row.id) : undefined}
                    />
                  ))}
                  {lembar.keluar_lain.map((row, i) => (
                    <BarisKas key={`lain-${i}`} nomor={row.nomor} keterangan={row.keterangan} jumlah={row.jumlah} sibuk={sibuk} />
                  ))}
                </>
              )}
              <FormManual
                grup={[{ label: "Transfer ke kas lain", akun: kasLain }, { label: "Biaya", akun: biaya }]}
                kode={kodeKeluar}
                onKode={setKodeKeluar}
                ket={ketKeluar}
                jumlah={jumlahKeluar}
                onKet={setKetKeluar}
                onJumlah={setJumlahKeluar}
                onSimpan={() => catat("keluar")}
                sibuk={sibuk}
                tombol="Tambah keluar"
                kosong="Belum ada akun kas atau biaya. Tambah dulu di menu Akun Perkiraan."
              />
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
                  <td className="py-1 pl-4">{row.nomor} {row.keterangan}{row.manual && row.akun ? ` · ${row.akun}` : ""}</td>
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
                  <td className="py-1 pl-4">{row.keterangan}{row.akun ? ` · ${row.akun}` : ""}{row.nomor_beli ? ` (${row.nomor_beli})` : ""}</td>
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
