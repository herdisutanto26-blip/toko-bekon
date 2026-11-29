import { db, semua } from "@/lib/api";
import { sisaTagihan } from "@/lib/format";
import { asetTetap, ekuitasBuku, hutangRinci, kasBank, kewajibanLain, persediaanBuku, piutangBuku, piutangLain, potonganBeli, sisaPiutangAwal, nilaiStokAwal, type SaldoAkun } from "@/lib/saldo-akun";
import { langkahSaldo, saldoAwalIpos } from "@/lib/saldo-awal-ipos";

export { asetTetap, ekuitasBuku, hutangRinci, kasBank, kewajibanLain, persediaanBuku, piutangBuku, piutangLain, potonganBeli, sisaPiutangAwal, nilaiStokAwal };
export { langkahSaldo, saldoAwalIpos };
export type { SaldoAkun };

export const kodePersediaan = "1-1320";

export const akunTagihan: SaldoAkun[] = [
  { kode: "1-1300", nama: "Piutang umum", saldo: 0 },
  { kode: "1-1310", nama: "Piutang Bekon", saldo: 0 },
  { kode: "2-2100", nama: "Hutang usaha", saldo: 0 },
];

export function labelJenis(jenis: string) {
  if (jenis === "pelunasan_piutang") return "Pelunasan piutang";
  if (jenis === "pelunasan_hutang") return "Pelunasan hutang";
  if (jenis === "kas_keluar") return "Kas kasir";
  return jenis;
}

export function namaAkun(kode: string) {
  return (
    kasBank.find((a) => a.kode === kode)?.nama ??
    akunTagihan.find((a) => a.kode === kode)?.nama ??
    asetTetap.find((a) => a.kode === kode)?.nama ??
    kewajibanLain.find((a) => a.kode === kode)?.nama ??
    kode
  );
}

export function jenisAkun(kode: string): "kas" | "tagihan" | "tetap" | "kewajiban" | "lain" {
  if (kasBank.some((a) => a.kode === kode)) return "kas";
  if (akunTagihan.some((a) => a.kode === kode)) return "tagihan";
  if (asetTetap.some((a) => a.kode === kode)) return "tetap";
  if (kewajibanLain.some((a) => a.kode === kode)) return "kewajiban";
  return "lain";
}

export type BarisJurnal = {
  kode: string;
  nama: string;
  debit: number;
  kredit: number;
  urutan: number;
};

export type EntriJurnal = {
  id: string;
  nomor: string;
  tanggal: string;
  jenis: string;
  keterangan: string | null;
  dicatat_oleh: string | null;
  baris: BarisJurnal[];
};

export type Mutasi = {
  tanggal: string;
  nomor: string;
  keterangan: string | null;
  debit: number;
  kredit: number;
};

type MentahJurnal = {
  id: string;
  nomor: string;
  tanggal: string;
  jenis: string;
  keterangan: string | null;
  dicatat_oleh: string | null;
  jurnal_baris: BarisJurnal[] | BarisJurnal | null;
};

function daftarBaris(rel: BarisJurnal[] | BarisJurnal | null | undefined) {
  const list = Array.isArray(rel) ? rel : rel ? [rel] : [];
  return [...list].sort((a, b) => Number(a.urutan) - Number(b.urutan));
}

export async function muatJurnal(dari?: string, sampai?: string, selainIpos = false) {
  const rows = await semua<MentahJurnal>((from, to) => {
    let q = db()
      .from("jurnal")
      .select("id,nomor,tanggal,jenis,keterangan,dicatat_oleh,jurnal_baris(kode,nama,debit,kredit,urutan)")
      .order("id", { ascending: true });
    if (dari) q = q.gte("tanggal", dari);
    if (sampai) q = q.lte("tanggal", sampai);
    if (selainIpos) q = q.or('keterangan.is.null,keterangan.not.like."Mutasi iPOS*"');
    return q.range(from, to);
  });
  return rows
    .map((row) => ({
      id: row.id,
      nomor: row.nomor,
      tanggal: row.tanggal,
      jenis: row.jenis,
      keterangan: row.keterangan,
      dicatat_oleh: row.dicatat_oleh,
      baris: daftarBaris(row.jurnal_baris).map((b) => ({
        kode: b.kode,
        nama: b.nama,
        debit: Number(b.debit) || 0,
        kredit: Number(b.kredit) || 0,
        urutan: Number(b.urutan) || 0,
      })),
    }))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.nomor.localeCompare(b.nomor));
}

export async function muatJurnalTampil(dari: string, sampai: string) {
  const [detail, lain] = await Promise.all([
    muatKepalaJurnal(dari, sampai, true),
    muatKepalaJurnal(dari, sampai, false),
  ]);
  const kepala = [...detail, ...lain.filter((item) => !(item.keterangan ?? "").startsWith("Laba rugi iPOS"))];
  const baris = await muatBarisJurnal(kepala.map((item) => item.id));
  const perJurnal = new Map<string, BarisJurnal[]>();
  for (const item of baris) {
    const daftar = perJurnal.get(item.jurnal_id) ?? [];
    daftar.push({
      kode: item.kode,
      nama: item.nama,
      debit: Number(item.debit) || 0,
      kredit: Number(item.kredit) || 0,
      urutan: Number(item.urutan) || 0,
    });
    perJurnal.set(item.jurnal_id, daftar);
  }
  const entri = kepala.map((item) => ({
    ...item,
    baris: (perJurnal.get(item.id) ?? []).sort((a, b) => a.urutan - b.urutan),
  }));
  const operasional = entri.filter((item) => !item.nomor.startsWith("IP-"));
  return [...kelompokIpos(entri.filter((item) => item.nomor.startsWith("IP-"))), ...operasional].sort((a, b) =>
    a.tanggal.localeCompare(b.tanggal) || a.nomor.localeCompare(b.nomor, "id", { numeric: true })
  );
}

async function muatKepalaJurnal(dari: string, sampai: string, ipos: boolean) {
  return semua<Omit<EntriJurnal, "baris">>((from, to) => {
    let q = db()
      .from("jurnal")
      .select("id,nomor,tanggal,jenis,keterangan,dicatat_oleh")
      .gte("tanggal", dari)
      .lte("tanggal", sampai)
      .order("nomor", { ascending: true });
    q = ipos ? q.like("nomor", "IP-%") : q.not("nomor", "like", "IP-%");
    return q.range(from, to);
  });
}

async function muatBarisJurnal(ids: string[]) {
  const hasil: Array<BarisJurnal & { jurnal_id: string }> = [];
  const ukuran = 50;
  const lebar = 4;
  for (let i = 0; i < ids.length; i += ukuran * lebar) {
    const kumpulan = await Promise.all(
      Array.from({ length: lebar }, (_, geser) => {
        const potong = ids.slice(i + geser * ukuran, i + (geser + 1) * ukuran);
        if (potong.length === 0) return Promise.resolve({ data: [], error: null });
        return db().from("jurnal_baris").select("jurnal_id,kode,nama,debit,kredit,urutan").in("jurnal_id", potong);
      })
    );
    for (const jawab of kumpulan) {
      if (jawab.error) throw new Error(jawab.error.message);
      hasil.push(...((jawab.data ?? []) as Array<BarisJurnal & { jurnal_id: string }>));
    }
  }
  return hasil;
}

function kelompokIpos(entri: EntriJurnal[]) {
  const peta = new Map<string, EntriJurnal>();
  for (const item of entri) {
    const rinci = rinciMutasiIpos(item.keterangan);
    if (!rinci) continue;
    const kunci = `${item.tanggal}|${rinci.nomor}`;
    const baris = item.baris.map((b, index) => ({
      ...b,
      kode: b.kode.startsWith("i:") ? b.kode.slice(2) : b.kode,
      urutan: b.urutan || index + 1,
    }));
    const ada = peta.get(kunci);
    if (!ada) {
      peta.set(kunci, {
        id: kunci,
        nomor: rinci.nomor || item.nomor,
        tanggal: item.tanggal,
        jenis: item.jenis,
        keterangan: rinci.keterangan,
        dicatat_oleh: null,
        baris,
      });
    } else {
      ada.baris.push(...baris);
    }
  }
  return [...peta.values()];
}

export function mutasiAkun(entri: EntriJurnal[], kode: string, dari?: string, sampai?: string) {
  const hasil: Mutasi[] = [];
  for (const entriJurnal of entri) {
    if (dari && entriJurnal.tanggal < dari) continue;
    if (sampai && entriJurnal.tanggal > sampai) continue;
    for (const baris of entriJurnal.baris) {
      if (baris.kode !== kode) continue;
      hasil.push({
        tanggal: entriJurnal.tanggal,
        nomor: entriJurnal.nomor,
        keterangan: entriJurnal.keterangan,
        debit: baris.debit,
        kredit: baris.kredit,
      });
    }
  }
  return hasil;
}

export function jumlahMutasi(baris: Mutasi[]) {
  return baris.reduce((s, b) => s + b.debit - b.kredit, 0);
}

export function rinciMutasiIpos(keterangan: string | null) {
  if (!keterangan?.startsWith("Mutasi iPOS|") && !keterangan?.startsWith("Belum masuk buku iPOS|")) return null;
  const bagian = keterangan.split("|");
  return { nomor: bagian[1] || "", keterangan: bagian.slice(2).join("|") };
}

export function adaBukuIpos(entri: EntriJurnal[], kode: string) {
  if (Object.prototype.hasOwnProperty.call(saldoAwalIpos, kode)) return true;
  const sandi = `i:${kode}`;
  return entri.some((item) => item.baris.some((baris) => baris.kode === sandi));
}

export function mutasiBuku(entri: EntriJurnal[], kode: string, dari?: string, sampai?: string) {
  const hasil: Mutasi[] = [];
  const sandi = `i:${kode}`;
  for (const item of entri) {
    if (dari && item.tanggal < dari) continue;
    if (sampai && item.tanggal > sampai) continue;
    if ((item.keterangan ?? "").startsWith("Laba rugi iPOS")) continue;
    const rinci = rinciMutasiIpos(item.keterangan);
    for (const baris of item.baris) {
      if (baris.kode !== kode && baris.kode !== sandi) continue;
      hasil.push({
        tanggal: item.tanggal,
        nomor: rinci?.nomor || item.nomor,
        keterangan: rinci ? rinci.keterangan : item.keterangan,
        debit: baris.debit,
        kredit: baris.kredit,
      });
    }
  }
  return hasil;
}

type MentahMutasi = {
  debit: number;
  kredit: number;
  jurnal: { nomor: string; tanggal: string; keterangan: string | null } | { nomor: string; tanggal: string; keterangan: string | null }[] | null;
};

export async function muatMutasiAkun(kode: string) {
  const rows = await semua<MentahMutasi>((from, to) =>
    db()
      .from("jurnal_baris")
      .select("debit,kredit,jurnal!inner(nomor,tanggal,keterangan)")
      .in("kode", [kode, `i:${kode}`])
      .order("id", { ascending: true })
      .range(from, to)
  );
  return susunMutasi(rows);
}

type MentahBuku = MentahMutasi & { kode: string; nama: string };

export type BarisBuku = Mutasi & { kode: string; nama: string };

export async function muatBukuLengkap(): Promise<BarisBuku[]> {
  const rows = await semua<MentahBuku>((from, to) =>
    db()
      .from("jurnal_baris")
      .select("kode,nama,debit,kredit,jurnal!inner(nomor,tanggal,keterangan)")
      .order("id", { ascending: true })
      .range(from, to)
  );
  const hasil: BarisBuku[] = [];
  for (const row of rows) {
    const jurnal = Array.isArray(row.jurnal) ? row.jurnal[0] : row.jurnal;
    if (!jurnal || (jurnal.keterangan ?? "").startsWith("Laba rugi iPOS")) continue;
    const rinci = rinciMutasiIpos(jurnal.keterangan);
    hasil.push({
      kode: row.kode.startsWith("i:") ? row.kode.slice(2) : row.kode,
      nama: row.nama,
      tanggal: jurnal.tanggal,
      nomor: rinci?.nomor || jurnal.nomor,
      keterangan: rinci ? rinci.keterangan : jurnal.keterangan,
      debit: Number(row.debit) || 0,
      kredit: Number(row.kredit) || 0,
    });
  }
  hasil.sort((a, b) => a.kode.localeCompare(b.kode) || a.tanggal.localeCompare(b.tanggal) || a.nomor.localeCompare(b.nomor));
  return hasil;
}

function susunMutasi(rows: MentahMutasi[]) {
  const hasil = rows.flatMap((row) => {
    const jurnal = Array.isArray(row.jurnal) ? row.jurnal[0] : row.jurnal;
    if (!jurnal || (jurnal.keterangan ?? "").startsWith("Laba rugi iPOS")) return [];
    const rinci = rinciMutasiIpos(jurnal.keterangan);
    return [{
      urut: jurnal.nomor,
      tanggal: jurnal.tanggal,
      nomor: rinci?.nomor || jurnal.nomor,
      keterangan: rinci ? rinci.keterangan : jurnal.keterangan,
      debit: Number(row.debit) || 0,
      kredit: Number(row.kredit) || 0,
    }];
  });
  hasil.sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.urut.localeCompare(b.urut));
  return hasil.map(({ urut: _urut, ...baris }) => baris);
}

export type AngkaRugi = {
  jualUmum: number;
  jualBekon: number;
  returUmum: number;
  returBekon: number;
  hppUmum: number;
  hppBekon: number;
};

export type AngkaNeraca = {
  piutangUmum: number;
  piutangBekon: number;
  hutang: number;
  stok: number;
  kasMutasi: Record<string, number>;
  susulanPersediaan: number;
  susulanLaba: number;
  susulanHutang: number;
};

function milikBekon(rel: { bekon_po_id: string | null } | { bekon_po_id: string | null }[] | null) {
  const row = Array.isArray(rel) ? rel[0] : rel;
  return Boolean(row?.bekon_po_id);
}

function fakturIpos(catatan: string | null | undefined) {
  return (catatan ?? "").startsWith("Faktur iPOS");
}

function jumlah(nilai: number[]) {
  return nilai.reduce((s, n) => s + Number(n || 0), 0);
}

export async function muatRugiLaba(dari: string, sampai: string): Promise<AngkaRugi> {
  const [nota, retur, item] = await Promise.all([
    semua<{ grand_total: number; bekon_po_id: string | null; catatan: string | null }>((from, to) =>
      db().from("penjualan").select("grand_total,bekon_po_id,catatan").gte("tanggal", dari).lte("tanggal", sampai).order("id").range(from, to)
    ),
    semua<{ total: number; penjualan: { bekon_po_id: string | null; catatan: string | null } | { bekon_po_id: string | null; catatan: string | null }[] | null }>((from, to) =>
      db().from("retur_penjualan").select("total,penjualan!inner(bekon_po_id,catatan)").gte("tanggal", dari).lte("tanggal", sampai).order("id").range(from, to)
    ),
    semua<{ qty: number; harga_beli: number; penjualan: { bekon_po_id: string | null; catatan: string | null } | { bekon_po_id: string | null; catatan: string | null }[] | null }>((from, to) =>
      db()
        .from("penjualan_item")
        .select("qty,harga_beli,penjualan!inner(tanggal,bekon_po_id,catatan)")
        .gte("penjualan.tanggal", dari)
        .lte("penjualan.tanggal", sampai)
        .order("id")
        .range(from, to)
    ),
  ]);
  const notaUsaha = nota.filter((r) => !fakturIpos(r.catatan));
  const returUsaha = retur.filter((r) => !fakturIpos(Array.isArray(r.penjualan) ? r.penjualan[0]?.catatan : r.penjualan?.catatan));
  const itemUsaha = item.filter((r) => !fakturIpos(Array.isArray(r.penjualan) ? r.penjualan[0]?.catatan : r.penjualan?.catatan));
  return {
    jualUmum: jumlah(notaUsaha.filter((r) => !r.bekon_po_id).map((r) => r.grand_total)),
    jualBekon: jumlah(notaUsaha.filter((r) => r.bekon_po_id).map((r) => r.grand_total)),
    returUmum: jumlah(returUsaha.filter((r) => !milikBekon(r.penjualan)).map((r) => r.total)),
    returBekon: jumlah(returUsaha.filter((r) => milikBekon(r.penjualan)).map((r) => r.total)),
    hppUmum: jumlah(itemUsaha.filter((r) => !milikBekon(r.penjualan)).map((r) => Number(r.qty) * Number(r.harga_beli))),
    hppBekon: jumlah(itemUsaha.filter((r) => milikBekon(r.penjualan)).map((r) => Number(r.qty) * Number(r.harga_beli))),
  };
}

export async function muatBebanJurnal(dari: string, sampai: string) {
  const rows = await semua<{ tanggal: string; keterangan: string | null; jurnal_baris: { kode: string; debit: number; kredit: number }[] | { kode: string; debit: number; kredit: number } | null }>((from, to) =>
    db()
      .from("jurnal")
      .select("tanggal,keterangan,jurnal_baris(kode,debit,kredit)")
      .gte("tanggal", dari)
      .lte("tanggal", sampai)
      .or('keterangan.is.null,keterangan.not.like."Mutasi iPOS*"')
      .order("id")
      .range(from, to)
  );
  const peta: Record<string, number> = {};
  for (const row of rows) {
    const daftar = Array.isArray(row.jurnal_baris) ? row.jurnal_baris : row.jurnal_baris ? [row.jurnal_baris] : [];
    for (const baris of daftar) {
      if (baris.kode === "4-1020" || baris.kode === "4-1030" || baris.kode === "5-1000" || baris.kode === "5-1010") continue;
      const kode = (row.keterangan ?? "").startsWith("Belum masuk buku iPOS") && baris.kode.startsWith("i:") ? baris.kode.slice(2) : baris.kode;
      if (kode.startsWith("4-") || kode.startsWith("7-")) {
        peta[kode] = (peta[kode] ?? 0) + Number(baris.kredit) - Number(baris.debit);
      } else if (kode.startsWith("5-") || kode.startsWith("6-") || kode.startsWith("8-")) {
        peta[kode] = (peta[kode] ?? 0) + Number(baris.debit) - Number(baris.kredit);
      }
    }
  }
  return peta;
}

export async function nilaiPersediaan() {
  const stok = await semua<{ stok: number; harga_beli: number }>((from, to) =>
    db().from("produk").select("stok,harga_beli").eq("aktif", true).order("id").range(from, to)
  );
  return stok.reduce((s, row) => s + Number(row.stok) * Number(row.harga_beli), 0);
}

export async function muatSusulanBuku() {
  const rows = await semua<{ keterangan: string | null; jurnal_baris: { kode: string; debit: number; kredit: number }[] | { kode: string; debit: number; kredit: number } | null }>((from, to) =>
    db()
      .from("jurnal")
      .select("keterangan,jurnal_baris(kode,debit,kredit)")
      .like("keterangan", "Belum masuk buku iPOS%")
      .order("id")
      .range(from, to)
  );
  let persediaan = 0;
  let laba = 0;
  let hutang = 0;
  const kas: Record<string, number> = {};
  for (const row of rows) {
    if (!(row.keterangan ?? "").startsWith("Belum masuk buku iPOS")) continue;
    const daftar = Array.isArray(row.jurnal_baris) ? row.jurnal_baris : row.jurnal_baris ? [row.jurnal_baris] : [];
    for (const baris of daftar) {
      const kode = baris.kode.startsWith("i:") ? baris.kode.slice(2) : baris.kode;
      const debit = Number(baris.debit) || 0;
      const kredit = Number(baris.kredit) || 0;
      if (kode === "1-1320") persediaan += debit - kredit;
      else if (kode === "2-2100") hutang += debit - kredit;
      else if (kode.startsWith("1-11")) kas[kode] = (kas[kode] ?? 0) + debit - kredit;
      else if (kode.startsWith("4-") || kode.startsWith("7-")) laba += kredit - debit;
      else if (kode.startsWith("5-") || kode.startsWith("6-") || kode.startsWith("8-")) laba -= debit - kredit;
    }
  }
  return { persediaan, laba, hutang, kas };
}

export async function muatNeraca(): Promise<AngkaNeraca> {
  const [piutang, hutang, stok, jurnalKas, susulan] = await Promise.all([
    semua<{ grand_total: number; dibayar: number; bekon_po_id: string | null; retur_penjualan: { total: number }[] | null }>((from, to) =>
      db().from("penjualan").select("grand_total,dibayar,bekon_po_id,retur_penjualan(total)").neq("status_bayar", "lunas").order("id").range(from, to)
    ),
    semua<{ total: number; dibayar: number; retur_pembelian: { total: number }[] | null }>((from, to) =>
      db().from("pembelian").select("total,dibayar,retur_pembelian(total)").neq("status_bayar", "lunas").order("id").range(from, to)
    ),
    semua<{ stok: number; harga_beli: number }>((from, to) =>
      db().from("produk").select("stok,harga_beli").eq("aktif", true).order("id").range(from, to)
    ),
    kodeJurnalKas().then((kode) => semua<{ kode: string; debit: number; kredit: number }>((from, to) =>
      db().from("jurnal_baris").select("kode,debit,kredit").in("kode", kode).order("id").range(from, to)
    )),
    muatSusulanBuku(),
  ]);
  const sisa = (r: { grand_total: number; dibayar: number; retur_penjualan: { total: number }[] | null }) =>
    sisaTagihan(r.grand_total, r.dibayar, jumlah((r.retur_penjualan ?? []).map((x) => x.total)));
  const kasMutasi: Record<string, number> = {};
  for (const baris of jurnalKas) {
    kasMutasi[baris.kode] = (kasMutasi[baris.kode] ?? 0) + Number(baris.debit) - Number(baris.kredit);
  }
  for (const [kode, nilai] of Object.entries(susulan.kas)) {
    kasMutasi[kode] = (kasMutasi[kode] ?? 0) + nilai;
  }
  return {
    piutangUmum: jumlah(piutang.filter((r) => !r.bekon_po_id).map(sisa)),
    piutangBekon: jumlah(piutang.filter((r) => r.bekon_po_id).map(sisa)),
    hutang: jumlah(hutang.map((r) => sisaTagihan(r.total, r.dibayar, jumlah((r.retur_pembelian ?? []).map((x) => x.total))))),
    stok: jumlah(stok.map((r) => Number(r.stok) * Number(r.harga_beli))),
    kasMutasi,
    susulanPersediaan: susulan.persediaan,
    susulanLaba: susulan.laba,
    susulanHutang: susulan.hutang,
  };
}

export function saldoKas(kode: string, saldoAwal: number, kasMutasi: Record<string, number>) {
  return saldoAwal + (kasMutasi[kode] ?? 0);
}

export function kasLancar(kode: string) {
  return kode.startsWith("1-11");
}

async function kodeJurnalKas() {
  const { data } = await db().from("akun_perkiraan").select("kode").eq("aktif", true).eq("jenis", "akun");
  const lain = ((data ?? []) as { kode: string }[])
    .map((akun) => akun.kode)
    .filter((kode) => kasLancar(kode) && !kasBank.some((akun) => akun.kode === kode));
  return [...new Set([...kasBank.map((akun) => akun.kode), ...lain])];
}
