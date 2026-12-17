"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/api";
import { muatBebanJurnal, muatRugiLaba, type AngkaRugi } from "@/lib/akuntansi";
import { monthStartIso, pesanError, todayIso } from "@/lib/format";
import type { AkunPerkiraan } from "@/lib/perkiraan";
import { jumlahKelompok, Susunan } from "../susunan";
import { Baris, Catatan, KepalaLaporan, Rentang, Status } from "../ui";

const kosong: AngkaRugi = {
  jualUmum: 0,
  jualBekon: 0,
  returUmum: 0,
  returBekon: 0,
  hppUmum: 0,
  hppBekon: 0,
};

const kodeRugi: Record<string, keyof AngkaRugi> = {
  "4-1000": "jualUmum",
  "4-1010": "jualBekon",
  "4-1020": "returUmum",
  "4-1030": "returBekon",
  "5-1000": "hppUmum",
  "5-1010": "hppBekon",
};

const kodePengurang = new Set(["4-1020", "4-1030"]);

export default function RugiLabaPage() {
  const [dari, setDari] = useState(monthStartIso());
  const [sampai, setSampai] = useState(todayIso());
  const [angka, setAngka] = useState<AngkaRugi>(kosong);
  const [bebanJurnal, setBebanJurnal] = useState<Record<string, number>>({});
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    Promise.all([
      muatRugiLaba(dari, sampai),
      muatBebanJurnal(dari, sampai),
      db().from("akun_perkiraan").select("id,kode,nama,jenis,induk_id,aktif").eq("aktif", true),
    ])
      .then(([hasil, beban, akun]) => {
        if (batal) return;
        if (akun.error) throw new Error(pesanError(akun.error.message));
        setAngka(hasil);
        setBebanJurnal(beban);
        setPerkiraan((akun.data ?? []) as AkunPerkiraan[]);
      })
      .catch((err: unknown) => {
        if (!batal) {
          setAngka(kosong);
          setBebanJurnal({});
          setPerkiraan([]);
          setError(err instanceof Error ? err.message : "Gagal memuat rugi laba");
        }
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, [dari, sampai]);

  const nilai = (kode: string) => {
    const jurnal = bebanJurnal[kode] ?? 0;
    const kolom = kodeRugi[kode];
    if (kolom) {
      const jumlah = angka[kolom];
      const dasar = kodePengurang.has(kode) ? -jumlah : jumlah;
      return dasar + jurnal;
    }
    return jurnal;
  };
  const tampil = perkiraanBerisi(perkiraan, nilai);
  const pendapatan = jumlahKelompok(perkiraan, "4", nilai);
  const kodeHpp = new Set(["5-1000", "5-1010", "5-1110", "5-1200", "5-2300", "5-2400"]);
  const hpp = perkiraan
    .filter((akun) => kodeHpp.has(akun.kode))
    .reduce((sum, akun) => sum + nilai(akun.kode), 0);
  const biayaOperasi = jumlahKelompok(perkiraan, "6", nilai) + perkiraan
    .filter((akun) => akun.jenis === "akun" && akun.kode.startsWith("5-") && !kodeHpp.has(akun.kode))
    .reduce((sum, akun) => sum + nilai(akun.kode), 0);
  const pendapatanLain = jumlahKelompok(perkiraan, "7", nilai);
  const biayaLain = jumlahKelompok(perkiraan, "8", nilai);
  const labaKotor = pendapatan - hpp;
  const labaUsaha = labaKotor - biayaOperasi;
  const labaRugi = labaUsaha + pendapatanLain - biayaLain;

  return (
    <div className="laporan-cetak">
      <KepalaLaporan
        judul="Rugi Laba"
        berkas={`Rugi Laba ${dari} sd ${sampai}`}
        dari={dari}
        sampai={sampai}
        nonaktif={memuat || Boolean(error)}
      />
      <div className="no-print">
      <Rentang dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
      <Status memuat={memuat} error={error} />
      </div>
      {!memuat && !error && (
        <section className="max-w-2xl rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-gray-800">Laba rugi</h2>
          <p className="mb-3 text-xs text-gray-400">{dari} s/d {sampai}</p>
          <Susunan daftar={tampil} kodeAkar={["4", "5"]} nilai={nilai} />
          <Baris label="Laba kotor" nilai={labaKotor} tebal garis />
          <Susunan daftar={tampil} kodeAkar={["6"]} nilai={nilai} />
          <Baris label="Laba usaha" nilai={labaUsaha} tebal garis />
          <Susunan daftar={tampil} kodeAkar={["7", "8"]} nilai={nilai} />
          <Baris label="Laba rugi" nilai={labaRugi} tebal garis />
        </section>
      )}
      <div className="no-print">
      <Catatan>
        Penjualan dan retur nota baru dihitung dari nota pada tanggal di atas. Faktur iPOS yang masih terbuka tidak dihitung lagi sebagai penjualan, karena laba rugi iPOS sampai 16 November 2026 sudah masuk dari buku besar. Harga pokok nota baru memakai harga beli pada baris nota.
      </Catatan>
      </div>
    </div>
  );
}

function perkiraanBerisi(daftar: AkunPerkiraan[], nilai: (kode: string) => number) {
  const hidup = new Set<string>();
  for (const akun of daftar) {
    if (akun.jenis === "akun" && Math.abs(nilai(akun.kode)) >= 0.5) hidup.add(akun.id);
  }
  let tambah = true;
  while (tambah) {
    tambah = false;
    for (const akun of daftar) {
      if (hidup.has(akun.id) || !daftar.some((anak) => anak.induk_id === akun.id && hidup.has(anak.id))) continue;
      hidup.add(akun.id);
      tambah = true;
    }
  }
  return daftar.filter((akun) => hidup.has(akun.id));
}
