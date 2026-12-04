-- Tutup kas kasir harian: uang masuk dari jurnal kas, biaya, pembelian tunai, dan retur tunai.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

insert into toko.akun_perkiraan (kode, nama, jenis)
values ('5', 'Beban', 'kelompok')
on conflict (kode) do nothing;

insert into toko.akun_perkiraan (kode, nama, jenis, induk_id)
select '5-1100', 'Beban operasional', 'akun', p.id
from toko.akun_perkiraan p
where p.kode = '5'
on conflict (kode) do nothing;

insert into toko.akun_perkiraan (kode, nama, jenis, induk_id)
select '4-1100', 'Penerimaan lain-lain', 'akun', p.id
from toko.akun_perkiraan p
where p.kode = '4'
on conflict (kode) do nothing;

insert into toko.akun_perkiraan (kode, nama, jenis, induk_id)
select '1-1140', 'Kas kecil', 'akun', p.id
from toko.akun_perkiraan p
where p.kode = '1-1'
on conflict (kode) do nothing;

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'toko' and rel.relname = 'jurnal' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%jenis%'
  loop
    execute format('alter table toko.jurnal drop constraint %I', r.conname);
  end loop;
end $$;

alter table toko.jurnal add constraint jurnal_jenis_check
  check (jenis in ('pelunasan_hutang', 'pelunasan_piutang', 'kas_keluar'));

create table if not exists toko.kas_harian (
  tanggal date primary key,
  uang_awal numeric not null default 0 check (uang_awal >= 0),
  uang_hitung numeric check (uang_hitung is null or uang_hitung >= 0),
  dicatat_oleh text,
  updated_at timestamptz not null default now()
);

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'toko' and rel.relname = 'kas_harian' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%uang_awal%'
  loop
    execute format('alter table toko.kas_harian drop constraint %I', r.conname);
  end loop;
end $$;

create table if not exists toko.kas_keluar (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  jenis text not null check (jenis in ('biaya', 'barang', 'retur', 'masuk', 'keluar')),
  keterangan text not null,
  jumlah numeric not null check (jumlah >= 0),
  jurnal_id uuid references toko.jurnal (id),
  pembelian_id uuid references toko.pembelian (id),
  retur_id uuid unique references toko.retur_penjualan (id),
  dicatat_oleh text,
  created_at timestamptz not null default now()
);

create index if not exists kas_keluar_tanggal_idx on toko.kas_keluar (tanggal);

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'toko' and rel.relname = 'kas_keluar' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%jenis%'
  loop
    execute format('alter table toko.kas_keluar drop constraint %I', r.conname);
  end loop;
end $$;

alter table toko.kas_keluar add constraint kas_keluar_jenis_check
  check (jenis in ('biaya', 'barang', 'retur', 'masuk', 'keluar'));

create or replace function toko.nomor_jurnal(p_tanggal date)
returns text
language plpgsql
as $$
declare
  n int;
  kunci text;
begin
  kunci := 'JU-' || to_char(p_tanggal, 'YYMMDD');
  perform pg_advisory_xact_lock(hashtext(kunci));
  select coalesce(max(substring(nomor from '([0-9]+)$')::int), 0) + 1 into n
  from toko.jurnal
  where nomor like kunci || '-%';
  return kunci || '-' || lpad(n::text, 3, '0');
end;
$$;

create or replace function toko.jurnal_kas_keluar(
  p_tanggal date,
  p_ket text,
  p_lawan_kode text,
  p_lawan_nama text,
  p_jumlah numeric,
  p_oleh text
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  if p_jumlah <= 0 then
    raise exception 'Jumlah kas tidak valid';
  end if;
  insert into toko.jurnal (id, nomor, tanggal, jenis, keterangan, dicatat_oleh)
  values (v_id, toko.nomor_jurnal(p_tanggal), p_tanggal, 'kas_keluar', p_ket, nullif(p_oleh, ''));
  insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
  values
    (v_id, p_lawan_kode, p_lawan_nama, p_jumlah, 0, 1),
    (v_id, '1-1110', 'Kas kasir', 0, p_jumlah, 2);
  return v_id;
end;
$$;

create or replace function toko.jurnal_kas_masuk(
  p_tanggal date,
  p_ket text,
  p_lawan_kode text,
  p_lawan_nama text,
  p_jumlah numeric,
  p_oleh text
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  if p_jumlah <= 0 then
    raise exception 'Jumlah kas tidak valid';
  end if;
  insert into toko.jurnal (id, nomor, tanggal, jenis, keterangan, dicatat_oleh)
  values (v_id, toko.nomor_jurnal(p_tanggal), p_tanggal, 'kas_keluar', p_ket, nullif(p_oleh, ''));
  insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
  values
    (v_id, '1-1110', 'Kas kasir', p_jumlah, 0, 1),
    (v_id, p_lawan_kode, p_lawan_nama, 0, p_jumlah, 2);
  return v_id;
end;
$$;

create or replace function toko.ubah_jumlah_jurnal(p_jurnal uuid, p_jumlah numeric)
returns void
language plpgsql
as $$
begin
  update toko.jurnal_baris set debit = p_jumlah where jurnal_id = p_jurnal and urutan = 1;
  update toko.jurnal_baris set kredit = p_jumlah where jurnal_id = p_jurnal and urutan = 2;
end;
$$;

create or replace function toko.selaraskan_retur_kas(p_tanggal date)
returns void
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_retur record;
  v_kas_masuk numeric;
  v_sudah numeric;
  v_jumlah numeric;
  v_ada_id uuid;
  v_jurnal_ada uuid;
  v_jurnal uuid;
  v_ket text;
  v_kode text;
  v_nama text;
begin
  for v_retur in
    select r.id, r.nomor_retur, r.total, r.penjualan_id, p.nomor_nota, p.bekon_po_id
    from toko.retur_penjualan r
    join toko.penjualan p on p.id = r.penjualan_id
    where r.tanggal = p_tanggal
    order by r.created_at, r.id
  loop
    select coalesce(sum(pp.jumlah), 0) into v_kas_masuk
    from toko.pelunasan_piutang pp
    join toko.jurnal_baris jb on jb.jurnal_id = pp.jurnal_id and jb.kode = '1-1110' and jb.debit > 0
    where pp.penjualan_id = v_retur.penjualan_id;

    select coalesce(sum(k.jumlah), 0) into v_sudah
    from toko.kas_keluar k
    join toko.retur_penjualan r on r.id = k.retur_id
    where r.penjualan_id = v_retur.penjualan_id
      and k.retur_id <> v_retur.id;

    v_jumlah := round(least(v_retur.total, greatest(v_kas_masuk - v_sudah, 0)), 2);
    v_ket := 'Retur tunai ' || v_retur.nomor_retur || ' · ' || v_retur.nomor_nota;
    select k.id, k.jurnal_id into v_ada_id, v_jurnal_ada
    from toko.kas_keluar k
    where k.retur_id = v_retur.id;
    if not found then
      v_ada_id := null;
      v_jurnal_ada := null;
    end if;

    if v_jumlah <= 0 then
      if v_ada_id is not null then
        delete from toko.kas_keluar where id = v_ada_id;
        delete from toko.jurnal where id = v_jurnal_ada;
      end if;
    elsif v_ada_id is null then
      if v_retur.bekon_po_id is null then
        v_kode := '4-1020';
        v_nama := 'Retur penjualan umum';
      else
        v_kode := '4-1030';
        v_nama := 'Retur penjualan Bekon';
      end if;
      v_jurnal := toko.jurnal_kas_keluar(p_tanggal, v_ket, v_kode, v_nama, v_jumlah, '');
      insert into toko.kas_keluar (tanggal, jenis, keterangan, jumlah, jurnal_id, retur_id)
      values (p_tanggal, 'retur', v_ket, v_jumlah, v_jurnal, v_retur.id);
    else
      update toko.kas_keluar
      set tanggal = p_tanggal, keterangan = v_ket, jumlah = v_jumlah
      where id = v_ada_id;
      perform toko.ubah_jumlah_jurnal(v_jurnal_ada, v_jumlah);
      update toko.jurnal set tanggal = p_tanggal, keterangan = v_ket where id = v_jurnal_ada;
    end if;
  end loop;
end;
$$;

create or replace function toko.buka_kas_kasir(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_sejak date;
  v_dasar numeric;
  v_awal_baru numeric := 0;
  v_asal text := 'jurnal';
  v_awal numeric;
  v_hitung numeric;
  v_oleh text;
  v_masuk jsonb;
  v_lain jsonb;
  v_retur jsonb;
  v_keluar jsonb;
  v_masuk_total numeric := 0;
  v_keluar_total numeric := 0;
begin
  perform toko.selaraskan_retur_kas(v_tgl);

  select tanggal, uang_hitung into v_sejak, v_dasar
  from toko.kas_harian
  where tanggal < v_tgl and uang_hitung is not null
  order by tanggal desc
  limit 1;

  if v_dasar is not null then
    select v_dasar + coalesce(sum(b.debit - b.kredit), 0) into v_awal_baru
    from toko.jurnal j
    join toko.jurnal_baris b on b.jurnal_id = j.id and b.kode = '1-1110'
    where j.tanggal > v_sejak and j.tanggal < v_tgl;
    v_asal := 'hitungan';
  else
    select coalesce(sum(b.debit - b.kredit), 0) into v_awal_baru
    from toko.jurnal j
    join toko.jurnal_baris b on b.jurnal_id = j.id and b.kode = '1-1110'
    where j.tanggal < v_tgl;
    v_asal := 'jurnal';
  end if;
  v_awal_baru := round(coalesce(v_awal_baru, 0), 2);

  insert into toko.kas_harian (tanggal, uang_awal)
  values (v_tgl, v_awal_baru)
  on conflict (tanggal) do nothing;

  select uang_awal, uang_hitung, dicatat_oleh into v_awal, v_hitung, v_oleh
  from toko.kas_harian where tanggal = v_tgl;

  if v_oleh is null or (v_awal = 0 and v_hitung is null) then
    update toko.kas_harian set uang_awal = v_awal_baru, updated_at = now() where tanggal = v_tgl;
    v_awal := v_awal_baru;
  else
    v_asal := 'simpanan';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id,
    'nomor', j.nomor,
    'keterangan', coalesce(nullif(k.keterangan, ''), j.keterangan, ''),
    'jumlah', b.debit,
    'manual', coalesce(k.jenis = 'masuk', false),
    'akun', (
      select jb.kode || ' ' || jb.nama
      from toko.jurnal_baris jb
      where jb.jurnal_id = j.id and jb.kode <> '1-1110'
      limit 1
    )
  ) order by j.nomor), '[]'::jsonb), coalesce(sum(b.debit), 0)
  into v_masuk, v_masuk_total
  from toko.jurnal j
  join toko.jurnal_baris b on b.jurnal_id = j.id and b.kode = '1-1110' and b.debit > 0
  left join toko.kas_keluar k on k.jurnal_id = j.id and k.jenis = 'masuk'
  where j.tanggal = v_tgl;

  select coalesce(jsonb_agg(jsonb_build_object(
    'nomor', j.nomor,
    'keterangan', coalesce(j.keterangan, ''),
    'jumlah', b.kredit
  ) order by j.nomor), '[]'::jsonb), coalesce(sum(b.kredit), 0)
  into v_lain, v_keluar_total
  from toko.jurnal j
  join toko.jurnal_baris b on b.jurnal_id = j.id and b.kode = '1-1110' and b.kredit > 0
  where j.tanggal = v_tgl
    and not exists (select 1 from toko.kas_keluar k where k.jurnal_id = j.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id,
    'nomor', '',
    'keterangan', k.keterangan,
    'jumlah', k.jumlah
  ) order by k.created_at), '[]'::jsonb)
  into v_retur
  from toko.kas_keluar k
  where k.tanggal = v_tgl and k.jenis = 'retur';

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id,
    'jenis', k.jenis,
    'keterangan', k.keterangan,
    'jumlah', k.jumlah,
    'nomor_beli', p.nomor_po,
    'akun', (
      select jb.kode || ' ' || jb.nama
      from toko.jurnal_baris jb
      where jb.jurnal_id = k.jurnal_id and jb.kode <> '1-1110'
      limit 1
    )
  ) order by k.created_at), '[]'::jsonb)
  into v_keluar
  from toko.kas_keluar k
  left join toko.pembelian p on p.id = k.pembelian_id
  where k.tanggal = v_tgl and k.jenis in ('biaya', 'barang', 'keluar');

  v_keluar_total := v_keluar_total + coalesce((
    select sum(jumlah) from toko.kas_keluar where tanggal = v_tgl and jenis <> 'masuk'
  ), 0);

  return jsonb_build_object(
    'tanggal', v_tgl,
    'uang_awal', v_awal,
    'asal_awal', v_asal,
    'uang_hitung', v_hitung,
    'dicatat_oleh', v_oleh,
    'masuk', v_masuk,
    'retur', v_retur,
    'pengeluaran', v_keluar,
    'keluar_lain', v_lain,
    'masuk_total', v_masuk_total,
    'keluar_total', v_keluar_total,
    'harus', round(v_awal + v_masuk_total - v_keluar_total, 2)
  );
end;
$$;

create or replace function toko.simpan_kas_harian(payload jsonb)
returns date
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_awal numeric := coalesce((payload->>'uang_awal')::numeric, 0);
  v_hitung numeric := nullif(payload->>'uang_hitung', '')::numeric;
begin
  if v_hitung is not null and v_hitung < 0 then
    raise exception 'Jumlah uang tidak valid';
  end if;
  insert into toko.kas_harian (tanggal, uang_awal, uang_hitung, dicatat_oleh)
  values (v_tgl, v_awal, v_hitung, nullif(payload->>'dicatat_oleh', ''))
  on conflict (tanggal) do update
  set uang_awal = excluded.uang_awal,
      uang_hitung = excluded.uang_hitung,
      dicatat_oleh = excluded.dicatat_oleh,
      updated_at = now();
  return v_tgl;
end;
$$;

create or replace function toko.catat_biaya_kas(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_ket text := nullif(trim(payload->>'keterangan'), '');
  v_jumlah numeric := round(coalesce((payload->>'jumlah')::numeric, 0), 2);
  v_jurnal uuid;
  v_id uuid;
begin
  if v_ket is null then
    raise exception 'Keterangan biaya wajib diisi';
  end if;
  if v_jumlah <= 0 then
    raise exception 'Jumlah biaya harus lebih dari nol';
  end if;
  v_jurnal := toko.jurnal_kas_keluar(
    v_tgl,
    'Biaya kas kasir: ' || v_ket,
    '5-1100',
    'Beban operasional',
    v_jumlah,
    coalesce(payload->>'dicatat_oleh', '')
  );
  insert into toko.kas_keluar (tanggal, jenis, keterangan, jumlah, jurnal_id, dicatat_oleh)
  values (v_tgl, 'biaya', v_ket, v_jumlah, v_jurnal, nullif(payload->>'dicatat_oleh', ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function toko.catat_beli_kas(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_ket text := nullif(trim(coalesce(payload->>'keterangan', '')), '');
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
  v_beli uuid;
  v_total numeric;
  v_nomor text;
  v_jurnal uuid;
  v_id uuid;
  v_catatan text;
begin
  if v_supplier is null then
    raise exception 'Supplier wajib diisi';
  end if;
  if payload->'items' is null or jsonb_array_length(payload->'items') = 0 then
    raise exception 'Pembelian belum punya barang';
  end if;
  v_catatan := nullif(trim(concat_ws(' · ', 'Kas kasir', v_ket)), '');
  v_beli := toko.simpan_pembelian(jsonb_build_object(
    'supplier_id', v_supplier,
    'tanggal', v_tgl,
    'catatan', v_catatan,
    'dicatat_oleh', nullif(payload->>'dicatat_oleh', ''),
    'dibayar', 0,
    'items', payload->'items'
  ));
  select total, nomor_po into v_total, v_nomor from toko.pembelian where id = v_beli;
  update toko.pembelian
  set dibayar = v_total,
      status_bayar = toko.status_bayar(v_total, v_total, 0)
  where id = v_beli;
  v_jurnal := toko.jurnal_kas_keluar(
    v_tgl,
    'Pembelian kas kasir ' || v_nomor,
    '1-1320',
    'Persediaan',
    v_total,
    coalesce(payload->>'dicatat_oleh', '')
  );
  insert into toko.kas_keluar (tanggal, jenis, keterangan, jumlah, jurnal_id, pembelian_id, dicatat_oleh)
  values (v_tgl, 'barang', coalesce(v_ket, v_nomor), v_total, v_jurnal, v_beli, nullif(payload->>'dicatat_oleh', ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function toko.catat_mutasi_kas(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_arah text := payload->>'arah';
  v_ket text := nullif(trim(payload->>'keterangan'), '');
  v_jumlah numeric := round(coalesce((payload->>'jumlah')::numeric, 0), 2);
  v_kode text := nullif(trim(payload->>'kode_lawan'), '');
  v_nama text;
  v_jenis text;
  v_aktif boolean;
  v_induk uuid;
  v_akar text;
  v_kas boolean := false;
  v_jurnal uuid;
  v_id uuid;
  v_oleh text := coalesce(payload->>'dicatat_oleh', '');
begin
  if v_arah not in ('masuk', 'keluar') then
    raise exception 'Arah kas tidak valid';
  end if;
  if v_ket is null then
    raise exception 'Keterangan wajib diisi';
  end if;
  if v_jumlah <= 0 then
    raise exception 'Jumlah harus lebih dari nol';
  end if;
  if v_kode is null then
    raise exception 'Pilih lawan akun';
  end if;
  select nama, jenis, aktif, induk_id into v_nama, v_jenis, v_aktif, v_induk
  from toko.akun_perkiraan
  where kode = v_kode;
  if not found or v_jenis <> 'akun' or not coalesce(v_aktif, false) then
    raise exception 'Lawan akun tidak bisa dipakai';
  end if;
  v_akar := v_kode;
  while v_induk is not null loop
    select kode, induk_id into v_akar, v_induk from toko.akun_perkiraan where id = v_induk;
  end loop;
  v_akar := split_part(v_akar, '-', 1);
  v_kas := v_kode like '1-1%' and v_kode not in ('1-1110', '1-1300', '1-1310', '1-1320');
  if v_arah = 'masuk' and not (v_kas or (v_akar = '4' and v_kode not in ('4-1020', '4-1030'))) then
    raise exception 'Uang masuk memakai akun kas lain atau akun pendapatan';
  end if;
  if v_arah = 'keluar' and not (v_kas or (v_akar = '5' and v_kode not in ('5-1000', '5-1010'))) then
    raise exception 'Uang keluar memakai akun kas lain atau akun biaya';
  end if;
  if v_arah = 'masuk' then
    v_jurnal := toko.jurnal_kas_masuk(
      v_tgl,
      case when v_kas then 'Transfer dari ' || v_nama || ': ' || v_ket else 'Kas masuk: ' || v_ket end,
      v_kode, v_nama, v_jumlah, v_oleh
    );
  else
    v_jurnal := toko.jurnal_kas_keluar(
      v_tgl,
      case when v_kas then 'Transfer ke ' || v_nama || ': ' || v_ket else 'Kas keluar: ' || v_ket end,
      v_kode, v_nama, v_jumlah, v_oleh
    );
  end if;
  insert into toko.kas_keluar (tanggal, jenis, keterangan, jumlah, jurnal_id, dicatat_oleh)
  values (v_tgl, v_arah, v_ket, v_jumlah, v_jurnal, nullif(v_oleh, ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function toko.hapus_mutasi_kas(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_jurnal uuid;
begin
  select jurnal_id into v_jurnal
  from toko.kas_keluar
  where id = v_id and jenis in ('masuk', 'keluar', 'biaya')
  for update;
  if not found then
    raise exception 'Catatan kas manual tidak ditemukan';
  end if;
  delete from toko.kas_keluar where id = v_id;
  delete from toko.jurnal where id = v_jurnal;
  return v_id;
end;
$$;

create or replace function toko.hapus_biaya_kas(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_jurnal uuid;
begin
  select jurnal_id into v_jurnal
  from toko.kas_keluar
  where id = v_id and jenis = 'biaya'
  for update;
  if not found then
    raise exception 'Biaya kas tidak ditemukan';
  end if;
  return toko.hapus_mutasi_kas(payload);
end;
$$;

create or replace function toko.catat_jurnal_kas(payload jsonb)
returns text
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_arah text := payload->>'arah';
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_ket text := nullif(trim(payload->>'keterangan'), '');
  v_jumlah numeric := round(coalesce((payload->>'jumlah')::numeric, 0), 2);
  v_kas text := nullif(trim(payload->>'kode_kas'), '');
  v_lawan text := nullif(trim(payload->>'kode_lawan'), '');
  v_oleh text := coalesce(payload->>'dicatat_oleh', '');
  v_nama_kas text;
  v_nama_lawan text;
  v_jenis text;
  v_aktif boolean;
  v_induk uuid;
  v_akar_kas text;
  v_akar_lawan text;
  v_judul text;
  v_id uuid := gen_random_uuid();
  v_nomor text;
begin
  if v_arah not in ('masuk', 'keluar', 'transfer') then
    raise exception 'Jenis kas tidak valid';
  end if;
  if v_ket is null then
    raise exception 'Keterangan wajib diisi';
  end if;
  if v_jumlah <= 0 then
    raise exception 'Jumlah harus lebih dari nol';
  end if;
  if v_kas is null or v_lawan is null or v_kas = v_lawan then
    raise exception 'Pilih dua akun yang berbeda';
  end if;

  select nama, jenis, aktif, induk_id into v_nama_kas, v_jenis, v_aktif, v_induk
  from toko.akun_perkiraan where kode = v_kas;
  if not found or v_jenis <> 'akun' or not coalesce(v_aktif, false) or v_kas not like '1-11%' then
    raise exception 'Akun kas tidak bisa dipakai';
  end if;
  v_akar_kas := v_kas;
  while v_induk is not null loop
    select kode, induk_id into v_akar_kas, v_induk from toko.akun_perkiraan where id = v_induk;
  end loop;

  select nama, jenis, aktif, induk_id into v_nama_lawan, v_jenis, v_aktif, v_induk
  from toko.akun_perkiraan where kode = v_lawan;
  if not found or v_jenis <> 'akun' or not coalesce(v_aktif, false) then
    raise exception 'Lawan akun tidak bisa dipakai';
  end if;
  v_akar_lawan := v_lawan;
  while v_induk is not null loop
    select kode, induk_id into v_akar_lawan, v_induk from toko.akun_perkiraan where id = v_induk;
  end loop;
  v_akar_lawan := split_part(v_akar_lawan, '-', 1);

  if v_arah = 'masuk' and not (v_akar_lawan = '4' and v_lawan not in ('4-1020', '4-1030')) then
    raise exception 'Kas masuk memakai akun pendapatan';
  end if;
  if v_arah = 'keluar' and not (v_akar_lawan in ('5', '6') and v_lawan not in ('5-1000', '5-1010')) then
    raise exception 'Kas keluar memakai akun biaya';
  end if;
  if v_arah = 'transfer' and v_lawan not like '1-11%' then
    raise exception 'Transfer memakai dua akun kas';
  end if;

  v_judul := case
    when v_arah = 'transfer' then 'Transfer kas: ' || v_ket
    when v_arah = 'masuk' then 'Kas masuk: ' || v_ket
    else 'Kas keluar: ' || v_ket
  end;
  v_nomor := toko.nomor_jurnal(v_tgl);
  insert into toko.jurnal (id, nomor, tanggal, jenis, keterangan, dicatat_oleh)
  values (v_id, v_nomor, v_tgl, 'kas_keluar', v_judul, nullif(v_oleh, ''));
  if v_arah = 'keluar' then
    insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
    values
      (v_id, v_lawan, v_nama_lawan, v_jumlah, 0, 1),
      (v_id, v_kas, v_nama_kas, 0, v_jumlah, 2);
  elsif v_arah = 'transfer' then
    insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
    values
      (v_id, v_lawan, v_nama_lawan, v_jumlah, 0, 1),
      (v_id, v_kas, v_nama_kas, 0, v_jumlah, 2);
  else
    insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
    values
      (v_id, v_kas, v_nama_kas, v_jumlah, 0, 1),
      (v_id, v_lawan, v_nama_lawan, 0, v_jumlah, 2);
  end if;

  if v_kas = '1-1110' or v_lawan = '1-1110' then
    insert into toko.kas_keluar (tanggal, jenis, keterangan, jumlah, jurnal_id, dicatat_oleh)
    values (
      v_tgl,
      case
        when v_arah = 'masuk' then 'masuk'
        when v_arah = 'transfer' and v_lawan = '1-1110' then 'masuk'
        else 'keluar'
      end,
      v_ket,
      v_jumlah,
      v_id,
      nullif(v_oleh, '')
    );
  end if;
  return v_nomor;
end;
$$;

grant select, insert, update, delete on toko.kas_harian to anon, authenticated, service_role;
grant select, insert, update, delete on toko.kas_keluar to anon, authenticated, service_role;
grant execute on function toko.nomor_jurnal(date) to anon, authenticated, service_role;
grant execute on function toko.jurnal_kas_keluar(date, text, text, text, numeric, text) to anon, authenticated, service_role;
grant execute on function toko.jurnal_kas_masuk(date, text, text, text, numeric, text) to anon, authenticated, service_role;
grant execute on function toko.ubah_jumlah_jurnal(uuid, numeric) to anon, authenticated, service_role;
grant execute on function toko.selaraskan_retur_kas(date) to anon, authenticated, service_role;
grant execute on function toko.buka_kas_kasir(jsonb) to anon, authenticated, service_role;
grant execute on function toko.simpan_kas_harian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_biaya_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_beli_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_mutasi_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_jurnal_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.hapus_mutasi_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.hapus_biaya_kas(jsonb) to anon, authenticated, service_role;

alter table toko.kas_harian enable row level security;
alter table toko.kas_keluar enable row level security;
drop policy if exists kas_harian_all on toko.kas_harian;
drop policy if exists kas_keluar_all on toko.kas_keluar;
create policy kas_harian_all on toko.kas_harian for all to anon, authenticated using (true) with check (true);
create policy kas_keluar_all on toko.kas_keluar for all to anon, authenticated using (true) with check (true);

update toko.pengguna
set menu_izin = menu_izin || array['/kas-kasir']
where menu_izin is not null
  and '/penjualan' = any(menu_izin)
  and not ('/kas-kasir' = any(menu_izin));

notify pgrst, 'reload schema';
