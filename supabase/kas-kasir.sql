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

create table if not exists toko.kas_keluar (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  jenis text not null check (jenis in ('biaya', 'barang', 'retur')),
  keterangan text not null,
  jumlah numeric not null check (jumlah >= 0),
  jurnal_id uuid references toko.jurnal (id),
  pembelian_id uuid references toko.pembelian (id),
  retur_id uuid unique references toko.retur_penjualan (id),
  dicatat_oleh text,
  created_at timestamptz not null default now()
);

create index if not exists kas_keluar_tanggal_idx on toko.kas_keluar (tanggal);

create or replace function toko.nomor_jurnal(p_tanggal date)
returns text
language plpgsql
as $$
declare
  n int;
begin
  select count(*) + 1 into n from toko.jurnal
  where nomor like 'JU-' || to_char(p_tanggal, 'YYMMDD') || '-%';
  return 'JU-' || to_char(p_tanggal, 'YYMMDD') || '-' || lpad(n::text, 3, '0');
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
  v_lalu numeric;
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

  select uang_hitung into v_lalu
  from toko.kas_harian
  where tanggal < v_tgl and uang_hitung is not null
  order by tanggal desc
  limit 1;

  insert into toko.kas_harian (tanggal, uang_awal)
  values (v_tgl, coalesce(v_lalu, 0))
  on conflict (tanggal) do nothing;

  select uang_awal, uang_hitung, dicatat_oleh into v_awal, v_hitung, v_oleh
  from toko.kas_harian where tanggal = v_tgl;

  select coalesce(jsonb_agg(jsonb_build_object(
    'nomor', j.nomor,
    'keterangan', coalesce(j.keterangan, ''),
    'jumlah', b.debit
  ) order by j.nomor), '[]'::jsonb), coalesce(sum(b.debit), 0)
  into v_masuk, v_masuk_total
  from toko.jurnal j
  join toko.jurnal_baris b on b.jurnal_id = j.id and b.kode = '1-1110' and b.debit > 0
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
    'nomor_beli', p.nomor_po
  ) order by k.created_at), '[]'::jsonb)
  into v_keluar
  from toko.kas_keluar k
  left join toko.pembelian p on p.id = k.pembelian_id
  where k.tanggal = v_tgl and k.jenis in ('biaya', 'barang');

  v_keluar_total := v_keluar_total + coalesce((
    select sum(jumlah) from toko.kas_keluar where tanggal = v_tgl
  ), 0);

  return jsonb_build_object(
    'tanggal', v_tgl,
    'uang_awal', v_awal,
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
  if v_awal < 0 or (v_hitung is not null and v_hitung < 0) then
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
  delete from toko.kas_keluar where id = v_id;
  delete from toko.jurnal where id = v_jurnal;
  return v_id;
end;
$$;

grant select, insert, update, delete on toko.kas_harian to anon, authenticated, service_role;
grant select, insert, update, delete on toko.kas_keluar to anon, authenticated, service_role;
grant execute on function toko.nomor_jurnal(date) to anon, authenticated, service_role;
grant execute on function toko.jurnal_kas_keluar(date, text, text, text, numeric, text) to anon, authenticated, service_role;
grant execute on function toko.ubah_jumlah_jurnal(uuid, numeric) to anon, authenticated, service_role;
grant execute on function toko.selaraskan_retur_kas(date) to anon, authenticated, service_role;
grant execute on function toko.buka_kas_kasir(jsonb) to anon, authenticated, service_role;
grant execute on function toko.simpan_kas_harian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_biaya_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.catat_beli_kas(jsonb) to anon, authenticated, service_role;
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
