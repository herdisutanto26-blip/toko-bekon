-- Nomor jurnal JU mengikuti nomor terbesar, lalu + 1.
-- Penjualan, ubah nota, dan kas memakai fungsi yang sama.
-- Dua simpan bersamaan menunggu giliran, jadi tidak mengambil nomor yang sama.
-- Aman dijalankan ulang.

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

do $patch$
declare
  r record;
  src text;
  baru text;
  jumlah int := 0;
begin
  for r in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'toko'
      and p.proname <> 'nomor_jurnal'
  loop
    src := pg_get_functiondef(r.oid);
    baru := src;

    if baru ~* 'JU-' and baru !~* 'nomor_jurnal\(' then
      baru := regexp_replace(
        baru,
        $re$select\s+count\(\*\)\s*\+\s*1\s+into\s+v_n\s+from\s+toko\.jurnal.*?lpad\(\s*v_n::text\s*,\s*3\s*,\s*'0'\s*\);$re$,
        $to$v_nomor_jurnal := toko.nomor_jurnal(coalesce((payload->>'tanggal')::date, current_date));$to$,
        'i'
      );
      baru := regexp_replace(
        baru,
        $re$select\s+coalesce\(\s*max\(\s*substring\(\s*nomor.*?into\s+v_n\s+from\s+toko\.jurnal.*?lpad\(\s*v_n::text\s*,\s*3\s*,\s*'0'\s*\);$re$,
        $to$v_nomor_jurnal := toko.nomor_jurnal(coalesce((payload->>'tanggal')::date, current_date));$to$,
        'i'
      );
    end if;

    if baru ~* 'from\s+toko\.penyesuaian_stok' and baru ~* 'count\(\*\)\s*\+\s*1' then
      baru := regexp_replace(
        baru,
        $re$select\s+count\(\*\)\s*\+\s*1\s+into\s+v_n\s+from\s+toko\.penyesuaian_stok\s+where\s+nomor\s+like\s+v_awalan\s*\|\|\s*'-'\s*\|\|\s*to_char\(\s*v_tanggal\s*,\s*'YYMMDD'\s*\)\s*\|\|\s*'-%'\s*;$re$,
        $to$perform pg_advisory_xact_lock(hashtext(v_awalan || '-' || to_char(v_tanggal, 'YYMMDD')));
  select coalesce(max(substring(nomor from '([0-9]+)$')::int), 0) + 1 into v_n
  from toko.penyesuaian_stok
  where nomor like v_awalan || '-' || to_char(v_tanggal, 'YYMMDD') || '-%';$to$,
        'i'
      );
    end if;

    if baru = src then
      continue;
    end if;
    execute baru;
    jumlah := jumlah + 1;
    raise notice 'nomor diperbarui: %', r.proname;
  end loop;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'toko'
      and p.proname = 'simpan_penjualan'
      and pg_get_functiondef(p.oid) ~* 'count\(\*\)\s*\+\s*1'
      and pg_get_functiondef(p.oid) ~* 'JU-'
  ) then
    raise exception 'simpan_penjualan masih menghitung jumlah jurnal. Nomor penjualan belum berubah.';
  end if;

  if jumlah = 0 then
    raise notice 'Penjualan sudah memakai nomor_jurnal.';
  end if;
end
$patch$;

grant execute on function toko.nomor_jurnal(date) to anon, authenticated, service_role;
notify pgrst, 'reload schema';

create or replace function toko.nomor_baru(prefix text)
returns text
language plpgsql
as $$
declare
  n int;
  hari text := to_char(current_date, 'YYMMDD');
begin
  perform pg_advisory_xact_lock(hashtext(prefix || '-' || hari));
  if prefix = 'JL' then
    select coalesce(max(substring(nomor_nota from '([0-9]+)$')::int), 0) + 1 into n
      from toko.penjualan
      where nomor_nota like 'JL-' || hari || '-%'
         or nomor_nota like 'KSR-' || hari || '-%';
  elsif prefix = 'BL' then
    select coalesce(max(substring(nomor_po from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pembelian
      where nomor_po like 'BL-' || hari || '-%';
  elsif prefix = 'RJ' then
    select coalesce(max(substring(nomor_retur from '([0-9]+)$')::int), 0) + 1 into n
      from toko.retur_penjualan
      where nomor_retur like 'RJ-' || hari || '-%';
  elsif prefix = 'SO' then
    select coalesce(max(substring(nomor_so from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pesanan_penjualan
      where nomor_so like 'SO-' || hari || '-%';
  elsif prefix = 'PB' then
    select coalesce(max(substring(nomor_pb from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pesanan_pembelian
      where nomor_pb like 'PB-' || hari || '-%';
  else
    select coalesce(max(substring(nomor_retur from '([0-9]+)$')::int), 0) + 1 into n
      from toko.retur_pembelian
      where nomor_retur like prefix || '-' || hari || '-%';
  end if;
  return prefix || '-' || hari || '-' || lpad(n::text, 3, '0');
end;
$$;

grant execute on function toko.nomor_baru(text) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
