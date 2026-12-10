--
-- PostgreSQL database dump
--

-- Dumped from database version 9.5.3
-- Dumped by pg_dump version 9.5.3

SET statement_timeout = 0;
SET lock_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET client_min_messages = warning;
SET row_security = off;

SET search_path = public, pg_catalog;

SET default_tablespace = '';

SET default_with_oids = false;

--
-- Name: tbl_imdt; Type: TABLE; Schema: public; Owner: admin
--

CREATE TABLE tbl_imdt (
    iddetail character varying(150) NOT NULL,
    nobaris integer DEFAULT 0,
    notransaksi character varying(50),
    kodeitem character varying(100),
    jumlah numeric(20,3) DEFAULT 0,
    jmlpesan numeric(20,3) DEFAULT 0,
    satuan character varying(50),
    harga numeric(20,3) DEFAULT 0,
    potongan numeric(35,20) DEFAULT 0,
    total numeric(20,3) DEFAULT 0,
    pajak numeric(20,3) DEFAULT 0,
    jmlrmasuk numeric(20,3) DEFAULT 0,
    jmlkeluar numeric(20,3) DEFAULT 0,
    jmlrkeluar numeric(20,3) DEFAULT 0,
    jmlsisa numeric(20,3) DEFAULT 0,
    jmlkonsibayar numeric(20,3) DEFAULT 0,
    tglexp timestamp without time zone,
    kodeprod character varying(100),
    idorder character varying(150),
    dateupd timestamp without time zone,
    sakantor character varying(50),
    idtrsretur character varying(150),
    jmlretur numeric(20,3) DEFAULT 0,
    detinfo text
);


ALTER TABLE tbl_imdt OWNER TO admin;

--
-- Name: tbl_imhd; Type: TABLE; Schema: public; Owner: admin
--

CREATE TABLE tbl_imhd (
    notransaksi character varying(50) NOT NULL,
    kodekantor character varying(50),
    kantortujuan character varying(50),
    tanggal timestamp without time zone,
    tipe character varying(20),
    notrsorder character varying(50),
    kodesupel character varying(50),
    matauang character varying(50),
    rate numeric(35,20) DEFAULT 0,
    keterangan text,
    totalitem numeric(20,3) DEFAULT 0,
    totalitempesan numeric(20,3) DEFAULT 0,
    subtotal numeric(20,3) DEFAULT 0,
    potfaktur numeric(25,10) DEFAULT 0,
    pajak numeric(20,3) DEFAULT 0,
    biayalain numeric(20,3) DEFAULT 0,
    totalakhir numeric(20,3) DEFAULT 0,
    carabayar character varying(20),
    jmltunai numeric(20,3) DEFAULT 0,
    jmlkredit numeric(20,3) DEFAULT 0,
    acc_potongan character varying(30),
    acc_pajak character varying(30),
    acc_biayalain character varying(30),
    acc_tunai character varying(30),
    acc_kredit character varying(30),
    acc_hpp character varying(30),
    byr_krd_jt timestamp without time zone,
    byr_krd_no character varying(30),
    krd_jml_pot numeric(20,3) DEFAULT 0,
    krd_jml_byr numeric(20,3) DEFAULT 0,
    user1 character varying(50),
    user2 character varying(50),
    dateupd timestamp without time zone,
    tanggal_sa date,
    biaya_msk_total boolean,
    potnomfaktur numeric(20,3) DEFAULT 0,
    compname character varying(255),
    shiftkerja character varying(20),
    acc_biaya_pot character varying(30),
    prpajak numeric(10,3) DEFAULT 0,
    dppesanan numeric(20,3) DEFAULT 0,
    acc_dppesanan character varying(30),
    notrsretur character varying(100),
    jmldeposit numeric(20,3) DEFAULT 0,
    acc_deposit character varying(30),
    jenis_pajak character varying(10)
);


ALTER TABLE tbl_imhd OWNER TO admin;

--
-- Name: tbl_item; Type: TABLE; Schema: public; Owner: admin
--

CREATE TABLE tbl_item (
    kodeitem character varying(100) NOT NULL,
    namaitem text,
    jenis character varying(50),
    tipe character varying(15) DEFAULT 'Y'::character varying,
    matauang character varying(50),
    serial character varying(15) DEFAULT 'N'::character varying,
    konsinyasi character varying(15) DEFAULT 'N'::character varying,
    stokmin numeric(20,3) DEFAULT 0,
    sistemhargajual character varying(1) DEFAULT 'J'::character varying,
    opsihargajual boolean DEFAULT true,
    rak character varying(100),
    satuan character varying(50),
    hargapokok numeric(20,3) DEFAULT 0,
    prhargajual1 numeric(20,3) DEFAULT 0,
    hargajual1 numeric(20,3) DEFAULT 0,
    keterangan text,
    supplier1 character varying(50),
    gambar bytea,
    statusjual character varying(15),
    acc_hpp character varying(30),
    acc_pendapatan character varying(30),
    acc_persediaan character varying(30),
    acc_jasa character varying(30),
    acc_noninventory character varying(30),
    statushapus character varying(15),
    tmphp numeric(20,3) DEFAULT 0,
    tmpjml numeric(20,3) DEFAULT 0,
    tmpnilai numeric(20,3) DEFAULT 0,
    dateupd timestamp without time zone,
    dept character varying(50),
    stok numeric(20,3) DEFAULT 0,
    merek character varying(50),
    nonpoint character varying(15) DEFAULT 'N'::character varying,
    opt character varying(10),
    brgjasa_refcode character varying(10)
);


ALTER TABLE tbl_item OWNER TO admin;

--
-- Name: tbl_supel; Type: TABLE; Schema: public; Owner: admin
--

CREATE TABLE tbl_supel (
    kode character varying(50) NOT NULL,
    tipe character varying(2) NOT NULL,
    nama character varying(150),
    alamat text,
    kota character varying(100),
    provinsi character varying(100),
    kodepos character varying(20),
    negara character varying(100),
    telepon character varying(200),
    fax character varying(200),
    kontak character varying(200),
    email character varying(200),
    matauang character varying(50),
    norek character varying(100),
    atasnama character varying(100),
    bank character varying(100),
    keterangan text,
    limitjmlhupi numeric(20,3) DEFAULT 0,
    limitharihupi integer DEFAULT 0,
    tipepot character varying(5),
    kgrup character varying(20),
    pilkomisi integer DEFAULT 1,
    piljmlkomisi integer DEFAULT 1,
    komisipr numeric(20,3) DEFAULT 0,
    komisinom numeric(20,3) DEFAULT 0,
    npwp character varying(100),
    harijt integer DEFAULT 0,
    kdwilayah character varying(50),
    kdsubwil character varying(50),
    kdsales character varying(50),
    kdsales_kordinator character varying(50),
    nik character varying(50),
    nama_npwp character varying(150),
    alamat_npwp text,
    tgl_lahir timestamp without time zone,
    opsi_doc character varying(10),
    paspor character varying(100),
    other_id character varying(100),
    email_pajak character varying(100),
    idtku character varying(100),
    buyercountry character varying(10)
);


ALTER TABLE tbl_supel OWNER TO admin;

--
-- PostgreSQL database dump complete
--

