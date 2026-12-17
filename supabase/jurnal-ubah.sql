-- Ubah dan hapus jurnal. Hanya Admin (kepala toko), wajib PIN hapus.
-- Hapus jurnal pembayaran ikut mengurangi status bayar nota.
-- Jurnal iPOS tidak diubah dari sini.
-- Aman dijalankan ulang.

create or replace function toko.pastikan_pin_kepala(payload jsonb)
returns void
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_pin text;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa mengubah jurnal';
  end if;
  select pin_hapus_hash into v_pin
  from toko.pengguna
  where id = nullif(payload->>'pengguna_id', '')::uuid
    and peran = 'admin'
    and coalesce(aktif, true);
  if not found then
    raise exception 'Hanya kepala toko yang bisa mengubah jurnal';
  end if;
  if v_pin is null or v_pin = '' then
    raise exception 'PIN hapus belum diatur. Atur di menu Akses & Akun.';
  end if;
  if v_pin <> nullif(payload->>'pin_hapus_hash', '') then
    raise exception 'PIN salah';
  end if;
end;
$$;

create or replace function toko.jurnal_kas_manual(p_id uuid)
returns toko.jurnal
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_j toko.jurnal%rowtype;
begin
  select * into v_j from toko.jurnal where id = p_id for update;
  if not found then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  if v_j.jenis is distinct from 'kas_keluar'
     or v_j.keterangan is null
     or v_j.keterangan !~ '^(Kas masuk: |Kas keluar: |Transfer kas: )' then
    raise exception 'Jurnal ini mengikuti nota. Ubah dari menu penjualan, pembelian, atau pelunasan.';
  end if;
  if exists (select 1 from toko.pelunasan_piutang where jurnal_id = p_id)
     or exists (select 1 from toko.pelunasan_hutang where jurnal_id = p_id)
     or exists (
       select 1 from toko.kas_keluar
       where jurnal_id = p_id
         and (pembelian_id is not null or retur_id is not null or jenis in ('biaya', 'barang', 'retur'))
     ) then
    raise exception 'Jurnal ini mengikuti nota. Ubah dari menu asalnya.';
  end if;
  return v_j;
end;
$$;

create or replace function toko.ubah_jurnal_kas(payload jsonb)
returns text
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_arah text := payload->>'arah';
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_ket text := nullif(trim(payload->>'keterangan'), '');
  v_jumlah numeric := round(coalesce((payload->>'jumlah')::numeric, 0), 2);
  v_kas text := nullif(trim(payload->>'kode_kas'), '');
  v_lawan text := nullif(trim(payload->>'kode_lawan'), '');
  v_j toko.jurnal%rowtype;
  v_nama_kas text;
  v_nama_lawan text;
  v_jenis text;
  v_aktif boolean;
  v_induk uuid;
  v_akar_kas text;
  v_akar_lawan text;
  v_judul text;
begin
  perform toko.pastikan_pin_kepala(payload);
  if v_id is null then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  v_j := toko.jurnal_kas_manual(v_id);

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

  update toko.jurnal
  set tanggal = v_tgl,
      keterangan = v_judul
  where id = v_id;
  delete from toko.jurnal_baris where jurnal_id = v_id;
  if v_arah = 'keluar' or v_arah = 'transfer' then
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

  delete from toko.kas_keluar
  where jurnal_id = v_id
    and pembelian_id is null
    and retur_id is null
    and jenis in ('masuk', 'keluar');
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
      v_j.dicatat_oleh
    );
  end if;
  return v_j.nomor;
end;
$$;

create or replace function toko.hapus_jurnal_kas(payload jsonb)
returns text
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_j toko.jurnal%rowtype;
begin
  perform toko.pastikan_pin_kepala(payload);
  if v_id is null then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  v_j := toko.jurnal_kas_manual(v_id);
  delete from toko.kas_keluar
  where jurnal_id = v_id
    and pembelian_id is null
    and retur_id is null
    and jenis in ('masuk', 'keluar');
  delete from toko.jurnal where id = v_id;
  return v_j.nomor;
end;
$$;

create or replace function toko.ubah_jurnal(payload jsonb)
returns text
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_tgl date := coalesce((payload->>'tanggal')::date, current_date);
  v_ket text := nullif(trim(payload->>'keterangan'), '');
  v_j toko.jurnal%rowtype;
  v_item jsonb;
  v_kode text;
  v_nama text;
  v_jenis text;
  v_aktif boolean;
  v_deb numeric;
  v_kre numeric;
  v_debit numeric := 0;
  v_kredit numeric := 0;
  v_lama numeric;
  v_urut int := 0;
  v_baris jsonb := '[]'::jsonb;
  v_n_piutang int;
  v_n_hutang int;
  v_lun toko.pelunasan_piutang%rowtype;
  v_hut toko.pelunasan_hutang%rowtype;
  v_retur numeric;
  v_bayar numeric;
begin
  perform toko.pastikan_pin_kepala(payload);
  if v_id is null then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  select * into v_j from toko.jurnal where id = v_id for update;
  if not found then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  if v_j.nomor like 'IP-%' then
    raise exception 'Jurnal iPOS tidak diubah dari sini';
  end if;
  if v_ket is null then
    raise exception 'Keterangan wajib diisi';
  end if;
  if payload->'baris' is null or jsonb_typeof(payload->'baris') <> 'array' or jsonb_array_length(payload->'baris') < 2 then
    raise exception 'Jurnal minimal dua baris';
  end if;

  for v_item in select value from jsonb_array_elements(payload->'baris') loop
    v_kode := nullif(trim(v_item->>'kode'), '');
    v_deb := round(coalesce((v_item->>'debit')::numeric, 0), 2);
    v_kre := round(coalesce((v_item->>'kredit')::numeric, 0), 2);
    if v_kode is null then
      raise exception 'Pilih akun pada tiap baris';
    end if;
    if v_deb < 0 or v_kre < 0 or (v_deb > 0 and v_kre > 0) or (v_deb = 0 and v_kre = 0) then
      raise exception 'Setiap baris diisi debit atau kredit';
    end if;
    select nama, jenis, coalesce(aktif, false) into v_nama, v_jenis, v_aktif
    from toko.akun_perkiraan where kode = v_kode;
    if not found or v_jenis <> 'akun' or not v_aktif then
      raise exception 'Akun % tidak bisa dipakai', v_kode;
    end if;
    v_debit := v_debit + v_deb;
    v_kredit := v_kredit + v_kre;
    v_urut := v_urut + 1;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object(
      'kode', v_kode, 'nama', v_nama, 'debit', v_deb, 'kredit', v_kre, 'urutan', v_urut
    ));
  end loop;
  if v_debit <= 0 or v_debit <> v_kredit then
    raise exception 'Debit dan kredit harus seimbang';
  end if;

  select count(*) into v_n_piutang from toko.pelunasan_piutang where jurnal_id = v_id;
  select count(*) into v_n_hutang from toko.pelunasan_hutang where jurnal_id = v_id;
  select coalesce(sum(debit), 0) into v_lama from toko.jurnal_baris where jurnal_id = v_id;
  if v_n_piutang + v_n_hutang > 1 and v_debit is distinct from v_lama then
    raise exception 'Nominal jurnal beberapa nota tidak diubah dari sini';
  end if;

  update toko.jurnal set tanggal = v_tgl, keterangan = v_ket where id = v_id;
  delete from toko.jurnal_baris where jurnal_id = v_id;
  insert into toko.jurnal_baris (jurnal_id, kode, nama, debit, kredit, urutan)
  select v_id, x.kode, x.nama, x.debit, x.kredit, x.urutan
  from jsonb_to_recordset(v_baris) as x(kode text, nama text, debit numeric, kredit numeric, urutan int);

  if v_n_piutang = 1 then
    select * into v_lun from toko.pelunasan_piutang where jurnal_id = v_id for update;
    select coalesce(sum(total), 0) into v_retur from toko.retur_penjualan where penjualan_id = v_lun.penjualan_id;
    select greatest(0, dibayar - v_lun.jumlah + v_debit) into v_bayar from toko.penjualan where id = v_lun.penjualan_id;
    update toko.pelunasan_piutang set jumlah = v_debit, tanggal = v_tgl where id = v_lun.id;
    update toko.penjualan
    set dibayar = v_bayar,
        status_bayar = toko.status_bayar(grand_total, v_bayar, v_retur)
    where id = v_lun.penjualan_id;
  elsif v_n_piutang > 1 then
    update toko.pelunasan_piutang set tanggal = v_tgl where jurnal_id = v_id;
  end if;

  if v_n_hutang = 1 then
    select * into v_hut from toko.pelunasan_hutang where jurnal_id = v_id for update;
    select coalesce(sum(total), 0) into v_retur from toko.retur_pembelian where pembelian_id = v_hut.pembelian_id;
    select greatest(0, dibayar - v_hut.jumlah + v_debit) into v_bayar from toko.pembelian where id = v_hut.pembelian_id;
    update toko.pelunasan_hutang set jumlah = v_debit, tanggal = v_tgl where id = v_hut.id;
    update toko.pembelian
    set dibayar = v_bayar,
        status_bayar = toko.status_bayar(total, v_bayar, v_retur)
    where id = v_hut.pembelian_id;
  elsif v_n_hutang > 1 then
    update toko.pelunasan_hutang set tanggal = v_tgl where jurnal_id = v_id;
  end if;

  if (select count(*) from toko.kas_keluar where jurnal_id = v_id) = 1 then
    update toko.kas_keluar set tanggal = v_tgl, jumlah = v_debit where jurnal_id = v_id;
  end if;
  return v_j.nomor;
end;
$$;

create or replace function toko.hapus_jurnal(payload jsonb)
returns text
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_j toko.jurnal%rowtype;
  v_lun toko.pelunasan_piutang%rowtype;
  v_hut toko.pelunasan_hutang%rowtype;
  v_retur numeric;
  v_bayar numeric;
begin
  perform toko.pastikan_pin_kepala(payload);
  if v_id is null then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  select * into v_j from toko.jurnal where id = v_id for update;
  if not found then
    raise exception 'Jurnal tidak ditemukan';
  end if;
  if v_j.nomor like 'IP-%' then
    raise exception 'Jurnal iPOS tidak dihapus dari sini';
  end if;

  for v_lun in select * from toko.pelunasan_piutang where jurnal_id = v_id for update loop
    select coalesce(sum(total), 0) into v_retur from toko.retur_penjualan where penjualan_id = v_lun.penjualan_id;
    select greatest(0, dibayar - v_lun.jumlah) into v_bayar from toko.penjualan where id = v_lun.penjualan_id;
    update toko.penjualan
    set dibayar = v_bayar,
        status_bayar = toko.status_bayar(grand_total, v_bayar, v_retur)
    where id = v_lun.penjualan_id;
  end loop;
  delete from toko.pelunasan_piutang where jurnal_id = v_id;

  for v_hut in select * from toko.pelunasan_hutang where jurnal_id = v_id for update loop
    select coalesce(sum(total), 0) into v_retur from toko.retur_pembelian where pembelian_id = v_hut.pembelian_id;
    select greatest(0, dibayar - v_hut.jumlah) into v_bayar from toko.pembelian where id = v_hut.pembelian_id;
    update toko.pembelian
    set dibayar = v_bayar,
        status_bayar = toko.status_bayar(total, v_bayar, v_retur)
    where id = v_hut.pembelian_id;
  end loop;
  delete from toko.pelunasan_hutang where jurnal_id = v_id;

  delete from toko.kas_keluar where jurnal_id = v_id;
  delete from toko.jurnal where id = v_id;
  return v_j.nomor;
end;
$$;

grant execute on function toko.pastikan_pin_kepala(jsonb) to anon, authenticated, service_role;
grant execute on function toko.jurnal_kas_manual(uuid) to anon, authenticated, service_role;
grant execute on function toko.ubah_jurnal_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.hapus_jurnal_kas(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ubah_jurnal(jsonb) to anon, authenticated, service_role;
grant execute on function toko.hapus_jurnal(jsonb) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
