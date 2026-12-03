-- Kepala toko boleh mengubah pesanan yang sudah diajukan, dan menghapus dengan PIN khusus.
-- PIN hapus terpisah dari kata sandi masuk. Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

alter table toko.pengguna add column if not exists pin_hapus_hash text;

create or replace function toko.simpan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_item jsonb;
  v_produk toko.produk%rowtype;
  v_qty numeric;
  v_konv numeric;
  v_harga numeric;
  v_stok_fisik numeric;
  v_total numeric := 0;
  v_status text;
  v_persetujuan text;
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
begin
  if v_supplier is null then
    raise exception 'Supplier wajib diisi';
  end if;
  if payload->'items' is null or jsonb_array_length(payload->'items') = 0 then
    raise exception 'Pesanan belum punya barang';
  end if;

  if v_id is null then
    insert into toko.pesanan_pembelian (nomor_pb, tanggal, supplier_id, catatan, dicatat_oleh, status, persetujuan)
    values (
      toko.nomor_baru('PB'),
      coalesce((payload->>'tanggal')::date, current_date),
      v_supplier,
      nullif(payload->>'catatan', ''),
      nullif(payload->>'dicatat_oleh', ''),
      'menunggu',
      'belum'
    )
    returning id into v_id;
  else
    select status, persetujuan into v_status, v_persetujuan
    from toko.pesanan_pembelian where id = v_id for update;
    if not found then
      raise exception 'Pesanan tidak ditemukan';
    end if;
    if v_status <> 'menunggu' then
      raise exception 'Pesanan ini sudah tidak bisa diubah';
    end if;
    if v_persetujuan <> 'belum' and coalesce(payload->>'peran', '') <> 'admin' then
      raise exception 'Pesanan yang sudah diajukan tidak bisa diubah';
    end if;
    update toko.pesanan_pembelian
    set tanggal = coalesce((payload->>'tanggal')::date, tanggal),
        supplier_id = v_supplier,
        catatan = nullif(payload->>'catatan', ''),
        dicatat_oleh = coalesce(nullif(payload->>'dicatat_oleh', ''), dicatat_oleh),
        updated_at = now()
    where id = v_id;
    delete from toko.pesanan_pembelian_item where pesanan_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(payload->'items')
  loop
    v_qty := (v_item->>'qty')::numeric;
    v_konv := coalesce(nullif(v_item->>'konversi', '')::numeric, 1);
    if v_qty is null or v_qty <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol';
    end if;
    if v_konv <= 0 then
      raise exception 'Konversi satuan tidak valid';
    end if;
    v_stok_fisik := nullif(v_item->>'stok_fisik', '')::numeric;
    if v_stok_fisik is not null and v_stok_fisik < 0 then
      raise exception 'Stok fisik tidak boleh minus';
    end if;
    select * into v_produk from toko.produk where id = (v_item->>'produk_id')::uuid;
    if not found then
      raise exception 'Produk tidak ditemukan';
    end if;
    v_harga := coalesce(nullif(v_item->>'harga_satuan', '')::numeric, v_produk.harga_beli);
    insert into toko.pesanan_pembelian_item (
      pesanan_id, produk_id, qty, satuan, konversi, harga_satuan, subtotal, stok_program, stok_fisik
    )
    values (
      v_id,
      v_produk.id,
      v_qty,
      nullif(v_item->>'satuan', ''),
      v_konv,
      v_harga,
      round(v_qty * v_harga, 2),
      round(v_produk.stok / v_konv, 2),
      v_stok_fisik
    );
    v_total := v_total + round(v_qty * v_harga, 2);
  end loop;

  update toko.pesanan_pembelian set total = v_total, updated_at = now() where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.hapus_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
  v_pin text;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menghapus';
  end if;
  select pin_hapus_hash into v_pin
  from toko.pengguna
  where id = nullif(payload->>'pengguna_id', '')::uuid
    and peran = 'admin'
    and coalesce(aktif, true);
  if not found then
    raise exception 'Hanya kepala toko yang bisa menghapus';
  end if;
  if v_pin is null or v_pin = '' then
    raise exception 'PIN hapus belum diatur. Atur di menu Akses & Akun.';
  end if;
  if v_pin <> nullif(payload->>'pin_hapus_hash', '') then
    raise exception 'PIN salah';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.status <> 'menunggu' or v_po.pembelian_id is not null then
    raise exception 'Pesanan yang sudah masuk pembelian tidak bisa dihapus';
  end if;
  delete from toko.pesanan_pembelian where id = v_id;
  return v_id;
end;
$$;

grant execute on function toko.hapus_pesanan_pembelian(jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
