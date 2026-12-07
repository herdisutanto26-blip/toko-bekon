-- Mundur atau batalkan nota penjualan Bekon. Wajib PIN hapus kepala toko.
-- pesanan: nota dihapus, stok dan piutang kembali, pesanan masuk antrean cek lagi.
-- batal: sama, tetapi tidak masuk antrean karena pesanan Bekon Pro sudah tidak jadi.
-- PO di Bekon Pro tidak diubah. Aman dijalankan ulang.

drop function if exists public.batal_nota_bekon(uuid);
drop function if exists public.batal_nota_bekon(uuid, uuid, text);

create or replace function public.batal_nota_bekon(
  p_penjualan_id uuid,
  p_pengguna_id uuid,
  p_pin_hash text,
  p_tujuan text
)
returns text
language plpgsql
volatile
security definer
set search_path = toko, public
as $$
declare
  v_nota toko.penjualan%rowtype;
  v_item record;
  v_butuh numeric;
  v_unit text;
  v_konv numeric;
  v_dari_po numeric;
  v_pin text;
begin
  select pin_hapus_hash into v_pin
  from toko.pengguna
  where id = p_pengguna_id
    and peran = 'admin'
    and coalesce(aktif, true);
  if not found then
    raise exception 'Hanya kepala toko yang bisa membatalkan nota';
  end if;
  if v_pin is null or v_pin = '' then
    raise exception 'PIN hapus belum diatur. Atur di menu Akses & Akun.';
  end if;
  if v_pin <> nullif(trim(p_pin_hash), '') then
    raise exception 'PIN salah';
  end if;
  if p_tujuan is null or p_tujuan not in ('batal', 'pesanan') then
    raise exception 'Tujuan pembatalan tidak dikenal';
  end if;

  select * into v_nota from toko.penjualan where id = p_penjualan_id for update;
  if not found then
    raise exception 'Nota tidak ditemukan';
  end if;
  if v_nota.bekon_po_id is null then
    raise exception 'Ini bukan nota Bekon';
  end if;
  if exists (select 1 from toko.retur_penjualan where penjualan_id = v_nota.id) then
    raise exception 'Nota sudah ada retur, tidak bisa dibatalkan';
  end if;
  if coalesce(v_nota.dibayar, 0) > 0
     or exists (select 1 from toko.pelunasan_piutang where penjualan_id = v_nota.id) then
    raise exception 'Nota sudah ada pembayaran, tidak bisa dibatalkan';
  end if;
  if p_tujuan = 'pesanan' and not exists (
    select 1 from public.material_purchase_orders where id = v_nota.bekon_po_id
  ) then
    raise exception 'Pesanan di Bekon Pro sudah tidak ada. Pakai Batalkan.';
  end if;

  perform 1
  from toko.produk
  where id in (select produk_id from toko.penjualan_item where penjualan_id = v_nota.id)
  order by id
  for update;

  for v_item in
    select produk_id, qty, satuan, konversi, harga_beli
    from toko.penjualan_item
    where penjualan_id = v_nota.id
  loop
    v_butuh := round(v_item.qty * coalesce(nullif(v_item.konversi, 0), 1), 6);
    v_unit := null;
    v_dari_po := null;
    v_konv := null;

    -- Nota Bekon lama tidak menyimpan konversi. Ambil satuan dari PO bila PO-nya masih ada.
    if v_item.satuan is null and coalesce(v_item.konversi, 1) = 1 then
      select i.unit into v_unit
      from public.material_purchase_order_items i
      where i.po_id = v_nota.bekon_po_id
        and i.toko_produk_id = v_item.produk_id
        and i.qty_ordered = v_item.qty
      limit 1;
      if v_unit is not null then
        select c.butuh into v_dari_po
        from public.toko_cocok_barang(v_item.produk_id, null, v_unit, v_item.qty) c;
        if v_dari_po is not null and v_dari_po > 0 then
          v_butuh := v_dari_po;
        end if;
      elsif coalesce(v_item.harga_beli, 0) > 0 then
        select k.konversi into v_konv
        from toko.produk_kemasan k
        join toko.produk p on p.id = k.produk_id
        where k.produk_id = v_item.produk_id
          and p.harga_beli > 0
          and k.konversi > 1
          and abs(v_item.harga_beli - round(p.harga_beli * k.konversi, 2)) < 0.05
        order by abs(v_item.harga_beli - round(p.harga_beli * k.konversi, 2)), k.konversi
        limit 1;
        if v_konv is not null then
          v_butuh := round(v_item.qty * v_konv, 6);
        end if;
      end if;
    end if;

    update toko.produk
    set stok = stok + v_butuh, updated_at = now()
    where id = v_item.produk_id;
  end loop;

  update toko.pesanan_penjualan
  set penjualan_id = null
  where penjualan_id = v_nota.id;

  if p_tujuan = 'pesanan' then
    insert into toko.pesanan_bekon (bekon_po_id, status)
    values (v_nota.bekon_po_id, 'menunggu')
    on conflict (bekon_po_id) do update
      set penjualan_id = null,
          status = 'menunggu',
          updated_at = now();
  else
    update toko.pesanan_bekon
    set penjualan_id = null,
        status = 'dikembalikan',
        updated_at = now()
    where penjualan_id = v_nota.id or bekon_po_id = v_nota.bekon_po_id;
  end if;

  delete from toko.penjualan where id = v_nota.id;
  return v_nota.nomor_nota;
end;
$$;

grant execute on function public.batal_nota_bekon(uuid, uuid, text, text) to anon, authenticated, service_role;
