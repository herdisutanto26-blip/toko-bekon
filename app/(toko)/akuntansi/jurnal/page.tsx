"use client";

import { useEffect, useState } from "react";
import InputUang from "@/components/InputUang";
import { db, hashPin, rpc } from "@/lib/api";
import { muatJurnalTampil, type EntriJurnal } from "@/lib/akuntansi";
import { useAuth } from "@/lib/auth";
import { angkaUang, monthStartIso, todayIso } from "@/lib/format";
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

function jurnalKasManual(item: EntriJurnal) {
  const judul = item.keterangan ?? "";
  let arah: ArahKas | null = null;
  let keterangan = "";
  if (judul.startsWith("Kas masuk: ")) {
    arah = "masuk";
    keterangan = judul.slice("Kas masuk: ".length);
  } else if (judul.startsWith("Kas keluar: ")) {
    arah = "keluar";
    keterangan = judul.slice("Kas keluar: ".length);
  } else if (judul.startsWith("Transfer kas: ")) {
    arah = "transfer";
    keterangan = judul.slice("Transfer kas: ".length);
  }
  if (!arah || item.jenis !== "kas_keluar" || item.nomor.startsWith("IP-")) return null;
  const debit = item.baris.find((baris) => baris.debit > 0);
  const kredit = item.baris.find((baris) => baris.kredit > 0);
  if (!debit || !kredit) return null;
  const kodeKas = arah === "masuk" ? debit.kode : kredit.kode;
  const kodeLawan = arah === "masuk" ? kredit.kode : debit.kode;
  if (!kodeKas.startsWith("1-11")) return null;
  return { arah, keterangan, kodeKas, kodeLawan, jumlah: debit.debit };
}

function denganAkun(daftar: AkunPerkiraan[], kode: string, nama: string) {
  if (!kode || daftar.some((akun) => akun.kode === kode)) return daftar;
  return [...daftar, { id: kode, kode, nama, jenis: "akun" as const, induk_id: null, aktif: true }];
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
  const [editId, setEditId] = useState<string | null>(null);
  const [editNomor, setEditNomor] = useState("");
  const [umum, setUmum] = useState(false);
  const [barisEdit, setBarisEdit] = useState<{ kode: string; debit: string; kredit: string }[]>([]);
  const [pin, setPin] = useState("");
  const [hapusTarget, setHapusTarget] = useState<EntriJurnal | null>(null);
  const [pinHapus, setPinHapus] = useState("");
  const [pinError, setPinError] = useState("");
  const [menghapus, setMenghapus] = useState(false);
  const [formBuka, setFormBuka] = useState(false);
  const bolehUbah = user?.peran === "admin" && !user.latihan;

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
  const namaKas = perkiraan.find((akun) => akun.kode === kodeKas)?.nama ?? entri.flatMap((item) => item.baris).find((baris) => baris.kode === kodeKas)?.nama ?? kodeKas;
  const namaLawan = perkiraan.find((akun) => akun.kode === kodeLawan)?.nama ?? entri.flatMap((item) => item.baris).find((baris) => baris.kode === kodeLawan)?.nama ?? kodeLawan;
  const pilihanKas = denganAkun(kas, kodeKas, namaKas);
  const pilihanLawan = denganAkun(lawan.filter((akun) => akun.kode !== kodeKas), kodeLawan, namaLawan);
  const akunSemua = perkiraan.filter((akun) => akun.jenis === "akun" && akun.aktif).sort((a, b) => bandingKode(a.kode, b.kode));
  const pilihanUmum = barisEdit.reduce((daftar, baris) => {
    const nama = perkiraan.find((akun) => akun.kode === baris.kode)?.nama
      ?? entri.flatMap((item) => item.baris).find((item) => item.kode === baris.kode)?.nama
      ?? baris.kode;
    return denganAkun(daftar, baris.kode, nama);
  }, akunSemua);

  function kosongkanForm() {
    setFormBuka(false);
    setEditId(null);
    setEditNomor("");
    setUmum(false);
    setBarisEdit([]);
    setKeterangan("");
    setJumlah("");
    setPin("");
    setGalat("");
  }

  function bukaBaru() {
    setEditId(null);
    setEditNomor("");
    setUmum(false);
    setBarisEdit([]);
    setArah("masuk");
    setTanggal(todayIso());
    setKodeKas("");
    setKodeLawan("");
    setKeterangan("");
    setJumlah("");
    setPin("");
    setGalat("");
    setPesan("");
    setFormBuka(true);
  }

  function mulaiUbah(item: EntriJurnal) {
    if (!bolehUbah || item.id.includes("|") || item.nomor.startsWith("IP-")) return;
    const manual = jurnalKasManual(item);
    setTanggal(item.tanggal);
    setEditId(item.id);
    setEditNomor(item.nomor);
    setPin("");
    setGalat("");
    setPesan("");
    if (manual) {
      setUmum(false);
      setBarisEdit([]);
      setArah(manual.arah);
      setKodeKas(manual.kodeKas);
      setKodeLawan(manual.kodeLawan);
      setKeterangan(manual.keterangan);
      setJumlah(String(manual.jumlah));
    } else {
      setUmum(true);
      setKeterangan(item.keterangan ?? "");
      setBarisEdit(item.baris.map((baris) => ({
        kode: baris.kode,
        debit: baris.debit ? String(baris.debit) : "",
        kredit: baris.kredit ? String(baris.kredit) : "",
      })));
    }
    setFormBuka(true);
  }

  async function pinKepala(mentah: string) {
    if (!user) throw new Error("Masuk dulu sebelum mengubah jurnal.");
    if (!mentah.trim()) throw new Error("PIN wajib diisi");
    const pinHash = await hashPin(mentah.trim());
    const cek = await db().from("pengguna").select("pin_hapus_hash").eq("id", user.id).eq("peran", "admin").maybeSingle();
    if (cek.error) throw new Error(cek.error.message);
    const tersimpan = (cek.data as { pin_hapus_hash?: string | null } | null)?.pin_hapus_hash;
    if (!tersimpan) throw new Error("PIN hapus belum diatur. Atur di menu Akses & Akun.");
    if (tersimpan !== pinHash) throw new Error("PIN salah");
    return pinHash;
  }

  async function simpan() {
    setGalat("");
    setPesan("");
    if (user?.latihan) {
      setGalat("Mode latihan tidak menyimpan jurnal.");
      return;
    }
    if (editId && umum) {
      if (!keterangan.trim()) {
        setGalat("Keterangan wajib diisi.");
        return;
      }
      if (!pin.trim()) {
        setGalat("PIN hapus wajib diisi.");
        return;
      }
      const debit = barisEdit.reduce((s, baris) => s + angkaUang(baris.debit), 0);
      const kredit = barisEdit.reduce((s, baris) => s + angkaUang(baris.kredit), 0);
      if (barisEdit.length < 2 || barisEdit.some((baris) => !baris.kode || (angkaUang(baris.debit) > 0 && angkaUang(baris.kredit) > 0) || (angkaUang(baris.debit) <= 0 && angkaUang(baris.kredit) <= 0))) {
        setGalat("Setiap baris wajib punya akun, lalu debit atau kredit.");
        return;
      }
      if (debit <= 0 || Math.abs(debit - kredit) > 0.009) {
        setGalat("Debit dan kredit harus seimbang.");
        return;
      }
      setMenyimpan(true);
      try {
        const pinHash = await pinKepala(pin);
        const nomor = await rpc("ubah_jurnal", {
          id: editId,
          tanggal,
          keterangan: keterangan.trim(),
          baris: barisEdit.map((baris) => ({
            kode: baris.kode,
            debit: angkaUang(baris.debit),
            kredit: angkaUang(baris.kredit),
          })),
          peran: user?.peran ?? "",
          pengguna_id: user?.id ?? "",
          pin_hapus_hash: pinHash,
        });
        kosongkanForm();
        setPesan(`Jurnal ${nomor} diperbarui.`);
        if (tanggal < dari) setDari(tanggal);
        if (tanggal > sampai) setSampai(tanggal);
        setSegar((n) => n + 1);
      } catch (err: unknown) {
        setGalat(err instanceof Error ? err.message : "Gagal mengubah jurnal");
      } finally {
        setMenyimpan(false);
      }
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
    if (editId && !pin.trim()) {
      setGalat("PIN hapus wajib diisi.");
      return;
    }
    setMenyimpan(true);
    try {
      if (editId) {
        const pinHash = await pinKepala(pin);
        const nomor = await rpc("ubah_jurnal_kas", {
          id: editId,
          arah,
          tanggal,
          kode_kas: kodeKas,
          kode_lawan: kodeLawan,
          keterangan: keterangan.trim(),
          jumlah: Number(jumlah),
          peran: user?.peran ?? "",
          pengguna_id: user?.id ?? "",
          pin_hapus_hash: pinHash,
        });
        kosongkanForm();
        setPesan(`Jurnal ${nomor} diperbarui.`);
      } else {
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
      }
      if (tanggal < dari) setDari(tanggal);
      if (tanggal > sampai) setSampai(tanggal);
      setSegar((n) => n + 1);
    } catch (err: unknown) {
      setGalat(err instanceof Error ? err.message : "Gagal mencatat jurnal kas");
    } finally {
      setMenyimpan(false);
    }
  }

  async function hapus() {
    if (!hapusTarget || !user || menghapus || user.latihan) return;
    if (!pinHapus.trim()) {
      setPinError("PIN wajib diisi");
      return;
    }
    setMenghapus(true);
    setPinError("");
    try {
      const pinHash = await hashPin(pinHapus.trim());
      const cek = await db().from("pengguna").select("pin_hapus_hash").eq("id", user.id).eq("peran", "admin").maybeSingle();
      if (cek.error) throw new Error(cek.error.message);
      const tersimpan = (cek.data as { pin_hapus_hash?: string | null } | null)?.pin_hapus_hash;
      if (!tersimpan) throw new Error("PIN hapus belum diatur. Atur di menu Akses & Akun.");
      if (tersimpan !== pinHash) throw new Error("PIN salah");
      const nomor = await rpc("hapus_jurnal", {
        id: hapusTarget.id,
        peran: user.peran,
        pengguna_id: user.id,
        pin_hapus_hash: pinHash,
      });
      if (editId === hapusTarget.id) kosongkanForm();
      setHapusTarget(null);
      setPinHapus("");
      setPesan(`Jurnal ${nomor} dihapus.`);
      setGalat("");
      setSegar((n) => n + 1);
    } catch (err: unknown) {
      setPinError(err instanceof Error ? err.message : "Gagal menghapus jurnal");
    } finally {
      setMenghapus(false);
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
          Jurnal iPOS sampai 16 November 2026, satu kartu untuk tiap nomor transaksi. Kas masuk, kas keluar, dan transfer antar kas dicatat di sini. Admin (kepala toko) dapat mengubah atau menghapus jurnal dengan PIN hapus.
        </p>
      </KepalaLaporan>
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={bukaBaru} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700">
          Jurnal baru
        </button>
        {pesan && <p className="text-sm text-green-700">{pesan}</p>}
      </div>
      {formBuka && (
      <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
      <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
        <div>
          <h2 className="font-semibold text-gray-900">{editId ? `Ubah ${editNomor}` : "Jurnal baru"}</h2>
          {editId && <p className="mt-1 text-sm text-gray-500">Nomor jurnal tetap. Simpan memakai PIN hapus, bukan kata sandi masuk.</p>}
        </div>
        <button type="button" onClick={kosongkanForm} disabled={menyimpan} className="inline-flex h-10 w-10 items-center justify-center text-2xl leading-none text-gray-900 disabled:opacity-50" aria-label="Tutup">&times;</button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void simpan();
        }}
        className="overflow-y-auto px-5 py-5"
      >
        {!umum && <div className="mb-3 flex flex-wrap gap-2">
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
        </div>}
        {umum ? (
          <div className="space-y-3">
            <label className="block text-sm text-gray-600">
              Tanggal
              <input type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
            </label>
            <label className="block text-sm text-gray-600">
              Keterangan
              <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
            </label>
            <div className="space-y-2">
              {barisEdit.map((baris, index) => (
                <div key={`${editId}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem]">
                  <label className="text-sm text-gray-600">
                    Akun
                    <select
                      value={baris.kode}
                      onChange={(e) => setBarisEdit((daftar) => daftar.map((item, i) => i === index ? { ...item, kode: e.target.value } : item))}
                      className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2"
                    >
                      <option value="">Pilih akun</option>
                      {pilihanUmum.map((akun) => <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>)}
                    </select>
                  </label>
                  <label className="text-sm text-gray-600">
                    Debit
                    <InputUang
                      value={baris.debit}
                      onChange={(nilai) => setBarisEdit((daftar) => daftar.map((item, i) => i === index ? { ...item, debit: nilai, kredit: angkaUang(nilai) > 0 ? "" : item.kredit } : item))}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                    />
                  </label>
                  <label className="text-sm text-gray-600">
                    Kredit
                    <InputUang
                      value={baris.kredit}
                      onChange={(nilai) => setBarisEdit((daftar) => daftar.map((item, i) => i === index ? { ...item, kredit: nilai, debit: angkaUang(nilai) > 0 ? "" : item.debit } : item))}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        ) : (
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
              {pilihanKas.map((akun) => <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>)}
            </select>
          </label>
          <label className="text-sm text-gray-600">
            {judulLawan}
            <select value={kodeLawan} onChange={(e) => setKodeLawan(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="">Pilih akun</option>
              {pilihanLawan.map((akun) => (
                <option key={akun.id} value={akun.kode}>{akun.kode} {akun.nama}</option>
              ))}
            </select>
          </label>
          <label className="text-sm text-gray-600 sm:col-span-2">
            Keterangan
            <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
        </div>
        )}
        {editId && (
          <label className="mt-3 block text-sm text-gray-600">
            PIN hapus
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              autoComplete="off"
              placeholder="PIN hapus"
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 sm:max-w-xs"
            />
          </label>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="submit" disabled={menyimpan} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50">
            {menyimpan ? "Menyimpan..." : editId ? "Simpan perubahan" : "Simpan jurnal"}
          </button>
          <button type="button" onClick={kosongkanForm} disabled={menyimpan} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 disabled:opacity-50">
            Batal
          </button>
        </div>
        {galat && <p className="mt-3 text-sm text-red-600">{galat}</p>}
      </form>
      </div>
      </div>
      )}
      <div className="no-print">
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
            const bolehKartu = bolehUbah && !item.id.includes("|") && !item.nomor.startsWith("IP-");
            return (
              <section key={item.id} className={`overflow-hidden rounded-xl border bg-white ${editId === item.id ? "border-orange-400" : "border-gray-200"}`}>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
                  <div>
                    <p className="font-semibold text-gray-900">{item.nomor}</p>
                    <p className="text-sm text-gray-500">{item.tanggal}{item.keterangan ? ` · ${item.keterangan}` : ""}</p>
                  </div>
                  <div className="text-right">
                    {item.dicatat_oleh && <p className="text-sm text-gray-500">{item.dicatat_oleh}</p>}
                    {bolehKartu && (
                      <div className="no-print mt-1 flex justify-end gap-3 text-sm">
                        <button type="button" onClick={() => mulaiUbah(item)} className="text-orange-700 hover:underline">Ubah</button>
                        <button type="button" onClick={() => { setHapusTarget(item); setPinHapus(""); setPinError(""); }} className="text-red-600 hover:underline">Hapus</button>
                      </div>
                    )}
                  </div>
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
        Daftar ini mengikuti jurnal iPOS per nota. Ringkasan laba rugi bulanan tetap dipakai di laporan Rugi Laba, dan tidak masuk ke Kas Kasir. Menghapus jurnal pembayaran mengurangi status bayar nota.
      </Catatan>
      </div>
      {hapusTarget && (
        <div className="no-print fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="font-semibold text-gray-900">Hapus {hapusTarget.nomor}</h2>
            <p className="mt-2 text-sm text-gray-600">Jurnal dihapus dari buku. Jika jurnal ini pembayaran nota, status bayar nota ikut berkurang.</p>
            <p className="mt-3 text-xs text-gray-500">PIN hapus, bukan kata sandi masuk. Atur di Akses & Akun.</p>
            {pinError && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{pinError}</p>}
            <input
              type="password"
              value={pinHapus}
              onChange={(e) => setPinHapus(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void hapus(); } }}
              autoFocus
              autoComplete="off"
              placeholder="PIN hapus"
              className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { if (!menghapus) { setHapusTarget(null); setPinHapus(""); setPinError(""); } }} disabled={menghapus} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                Batal
              </button>
              <button type="button" onClick={() => { void hapus(); }} disabled={menghapus || !pinHapus.trim()} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                {menghapus ? "Menghapus..." : "Hapus jurnal"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
