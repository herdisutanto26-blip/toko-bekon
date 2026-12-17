"use client";

import { useEffect, useState } from "react";
import InputUang from "@/components/InputUang";
import { db, rpc } from "@/lib/api";
import { muatJurnalTampil, type EntriJurnal } from "@/lib/akuntansi";
import { useAuth } from "@/lib/auth";
import { monthStartIso, todayIso } from "@/lib/format";
import { bandingKode, type AkunPerkiraan } from "@/lib/perkiraan";
import { Catatan, KepalaLaporan, Rentang, Status, Uang } from "../ui";

type ArahKas = "masuk" | "keluar" | "transfer";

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

function akunKas(daftar: AkunPerkiraan[]) {
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && akun.kode.startsWith("1-11"))
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

function akunLawan(daftar: AkunPerkiraan[], akar: string[]) {
  const tolak = new Set(["4-1020", "4-1030", "5-1000", "5-1010"]);
  return daftar
    .filter((akun) => akun.aktif && akun.jenis === "akun" && !tolak.has(akun.kode) && akar.includes(akarKode(daftar, akun)))
    .sort((a, b) => bandingKode(a.kode, b.kode));
}

export default function JurnalPage() {
  const { user } = useAuth();
  const [dari, setDari] = useState(monthStartIso());
  const [sampai, setSampai] = useState(todayIso());
  const [entri, setEntri] = useState<EntriJurnal[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");
  const [segar, setSegar] = useState(0);
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [arah, setArah] = useState<ArahKas>("masuk");
  const [tanggal, setTanggal] = useState(todayIso());
  const [kodeKas, setKodeKas] = useState("");
  const [kodeLawan, setKodeLawan] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [jumlah, setJumlah] = useState("");
  const [menyimpan, setMenyimpan] = useState(false);
  const [pesan, setPesan] = useState("");
  const [galat, setGalat] = useState("");

  useEffect(() => {
    void Promise.resolve(
      db().from("akun_perkiraan").select("id,kode,nama,jenis,induk_id,aktif").eq("aktif", true),
    )
      .then(({ data }) => setPerkiraan((data ?? []) as AkunPerkiraan[]))
      .catch(() => setPerkiraan([]));
  }, []);

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    muatJurnalTampil(dari, sampai)
      .then((hasil) => {
        if (!batal) setEntri(hasil);
      })
      .catch((err: unknown) => {
        if (!batal) {
          setEntri([]);
          setError(err instanceof Error ? err.message : "Gagal memuat jurnal");
        }
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, [dari, sampai, segar]);

  const kas = akunKas(perkiraan);
  const lawan = arah === "transfer" ? kas : akunLawan(perkiraan, arah === "masuk" ? ["4"] : ["5", "6"]);
  const judulKas = arah === "transfer" ? "Dari kas" : "Kas / bank";
  const judulLawan = arah === "transfer" ? "Ke kas" : arah === "masuk" ? "Pendapatan" : "Biaya";

  async function simpan() {
    setGalat("");
    setPesan("");
    if (user?.latihan) {
      setGalat("Mode latihan tidak menyimpan jurnal.");
      return;
    }
    if (!kodeKas || !kodeLawan) {
      setGalat("Pilih akun kas dan lawan akun.");
      return;
    }
    if (kodeKas === kodeLawan) {
      setGalat("Akun asal dan tujuan harus berbeda.");
      return;
    }
    if (!(Number(jumlah) > 0) || !keterangan.trim()) {
      setGalat("Keterangan dan jumlah wajib diisi.");
      return;
    }
    setMenyimpan(true);
    try {
      const nomor = await rpc("catat_jurnal_kas", {
        arah,
        tanggal,
        kode_kas: kodeKas,
        kode_lawan: kodeLawan,
        keterangan: keterangan.trim(),
        jumlah: Number(jumlah),
        dicatat_oleh: user?.nama ?? "",
      });
      setKeterangan("");
      setJumlah("");
      setPesan(`Jurnal ${nomor} tercatat.`);
      if (tanggal < dari) setDari(tanggal);
      if (tanggal > sampai) setSampai(tanggal);
      setSegar((n) => n + 1);
    } catch (err: unknown) {
      setGalat(err instanceof Error ? err.message : "Gagal mencatat jurnal kas");
    } finally {
      setMenyimpan(false);
    }
  }

  return (
    <div className="laporan-cetak">
      <KepalaLaporan
        judul="Jurnal"
        berkas={`Jurnal ${dari} sd ${sampai}`}
        dari={dari}
        sampai={sampai}
        nonaktif={memuat || Boolean(error) || entri.length === 0}
      >
        <p className="max-w-3xl text-sm text-gray-500">
          Jurnal iPOS sampai 16 November 2026, satu kartu untuk tiap nomor transaksi. Kas masuk, kas keluar, dan transfer antar kas dicatat di sini.
        </p>
      </KepalaLaporan>
      <div className="no-print">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void simpan();
        }}
        className="mb-6 max-w-3xl rounded-xl border border-gray-200 bg-white p-4"
      >
        <div className="mb-3 flex flex-wrap gap-2">
          {([
            ["masuk", "Kas masuk"],
            ["keluar", "Kas keluar"],
            ["transfer", "Transfer"],
          ] as const).map(([nilai, label]) => (
            <button
              key={nilai}
              type="button"
              onClick={() => {
                setArah(nilai);
                setKodeLawan("");
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${arah === nilai ? "bg-orange-600 text-white" : "border border-gray-300 bg-white text-gray-800"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-gray-600">
            Tanggal
            <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="text-sm text-gray-600">
            Jumlah
            <InputUang value={jumlah} onChange={setJumlah} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="text-sm text-gray-600">
            {judulKas}
            <select value={kodeKas} onChange={(e) => setKodeKas(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="">Pilih akun</option>
              {kas.map((akun) => <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-600">
            {judulLawan}
            <select value={kodeLawan} onChange={(e) => setKodeLawan(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="">Pilih akun</option>
              {lawan.filter((akun) => akun.kode !== kodeKas).map((akun) => (
                <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>
              ))}
            </select>
          </label>
          <label className="text-sm text-gray-600 sm:col-span-2">
            Keterangan
            <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
        </div>
        <button type="submit" disabled={menyimpan} className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50">
          Simpan jurnal
        </button>
        {pesan && <p className="mt-3 text-sm text-green-700">{pesan}</p>}
        {galat && <p className="mt-3 text-sm text-red-600">{galat}</p>}
      </form>
      <Rentang dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
      <Status memuat={memuat} error={error} />
      </div>
      {!memuat && !error && entri.length === 0 && (
        <p className="text-sm text-gray-500">Belum ada jurnal pada rentang ini.</p>
      )}
      {!memuat && !error && (
        <div className="max-w-3xl space-y-4">
          {entri.map((item) => {
            const debit = item.baris.reduce((s, b) => s + b.debit, 0);
            const kredit = item.baris.reduce((s, b) => s + b.kredit, 0);
            return (
              <section key={item.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
                  <div>
                    <p className="font-semibold text-gray-900">{item.nomor}</p>
                    <p className="text-sm text-gray-500">{item.tanggal}{item.keterangan ? ` · ${item.keterangan}` : ""}</p>
                  </div>
                  {item.dicatat_oleh && <p className="text-sm text-gray-500">{item.dicatat_oleh}</p>}
                </div>
                {item.dicatat_oleh && <p className="px-4 pt-3 text-sm text-gray-700">{item.dicatat_oleh}</p>}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-sm">
                    <thead className="text-left text-xs uppercase tracking-wider text-gray-500">
                      <tr>
                        <th className="px-4 py-2">Akun</th>
                        <th className="px-4 py-2 text-right">Debit</th>
                        <th className="px-4 py-2 text-right">Kredit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {item.baris.map((baris, index) => (
                        <tr key={`${item.id}-${index}`} className="border-t border-gray-100">
                          <td className="px-4 py-2">
                            <span className="text-gray-500">{baris.kode}</span> {baris.nama}
                          </td>
                          <td className="px-4 py-2 text-right"><Uang nilai={baris.debit} /></td>
                          <td className="px-4 py-2 text-right"><Uang nilai={baris.kredit} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-200 font-semibold">
                        <td className="px-4 py-2">Jumlah</td>
                        <td className="px-4 py-2 text-right"><Uang nilai={debit} /></td>
                        <td className="px-4 py-2 text-right"><Uang nilai={kredit} /></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {Math.abs(debit - kredit) > 1 && (
                  <p className="px-4 pb-3 text-sm text-red-600">Debit dan kredit jurnal ini tidak seimbang.</p>
                )}
              </section>
            );
          })}
        </div>
      )}
      <div className="no-print">
      <Catatan>
        Daftar ini mengikuti jurnal iPOS per nota. Ringkasan laba rugi bulanan tetap dipakai di laporan Rugi Laba, dan tidak masuk ke Kas Kasir.
      </Catatan>
      </div>
    </div>
  );
}
