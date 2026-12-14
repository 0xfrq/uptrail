# Satu jawaban saat konfirmasi hilang

Bayangkan aplikasi penjadwalan sudah menerima jawaban AI. Koneksi putus sebelum aplikasi sempat membalas. Jika operator memanggil model lagi, ia membayar untuk jawaban yang sebenarnya sudah ada. Di Uptrail ia cukup mengirim ulang hasil lama. ID job tetap sama sehingga penerima bisa mengenali salinan kedua.

[Klip uji 30 detik](../demo/recovery.mp4) · [Bukti dari UI](../demo/recovery/evidence.json) · [Arsitektur sistem](arsitektur.md)

## Cara mencoba

Jalankan `docker compose up -d --build` pada Docker Engine Linux, lalu buka [Pusat pemulihan](http://localhost:8787/#ai/pemulihan). Pilih **ID** untuk mengikuti label di panduan ini. Daftar, buat top-up Rp1.000 dan tekan **Simulasikan pembayaran**. Klik **Uji pemulihan hasil AI** dan pilih gangguan. Menu **Pemulihan AI** selalu tersedia di konsol, termasuk saat belum ada pengiriman. Mode bawaan menggunakan AI dan saldo simulasi. Model yang dipakai terlihat pada jejak permintaan.

| Yang dipilih | Pengiriman awal | Sesudah klik **Kirim ulang hasil · Rp0** |
|---|---|---|
| Penerima offline | HTTP 503 sebelum penyimpanan. Belum ada tanda terima. | HTTP 201. Kotak masuk membuat tanda terima pertama. |
| Konfirmasi terputus | Kotak masuk melakukan commit lalu menutup koneksi tanpa respons. Tanda terima sudah ada. | HTTP 200. ID tanda terima sama. |
| Kirim hasil ke kotak masuk Uptrail di formulir biasa | Penerima aktif menyimpan satu hasil, lalu membalas HTTP 201. | Tombol kirim ulang tidak muncul untuk pengiriman terkonfirmasi. |

Pada dua uji pertama dalam mode `demo` dan `coding`, jalur AI utama mendapat simulasi 503 sebelum diproses. Model cadangan menyelesaikan job. Pada mode OpenAI-compatible, gangguan pengiriman tetap tersedia dan permintaan AI memakai routing normal. Pada semua mode, harga yang dilihat pelanggan adalah Rp500 untuk satu jawaban sukses. Harga provider sebenarnya dapat berbeda.

## Mekanisme

```mermaid
sequenceDiagram
  actor U as Pengguna
  participant A as API
  participant W as Worker
  participant P as PostgreSQL
  participant I as Inbox
  U->>A: Buat job dengan Idempotency-Key
  A->>P: Kunci akun dan cadangkan Rp500
  W->>P: Catat percobaan utama dan cadangan
  W->>P: Satu transaksi untuk hasil, debit dan antrean kirim
  W->>I: POST hasil dengan ID job tetap
  I->>P: Simpan satu salinan dan tanda terima
  I--xW: Putus koneksi setelah commit
  W->>P: Catat pengiriman belum terkonfirmasi
  U->>A: Kirim ulang percobaan 1
  A->>P: Antrekan ulang bila status dan nomor cocok
  W->>I: POST hasil dan ID yang sama
  I-->>W: HTTP 200, tanda terima yang sudah ada
  W->>P: Simpan status terkonfirmasi
  U->>A: Baca tanda terima dan cocokkan hasil
```

**Keputusan penting.** Penyelesaian AI dan pengiriman hasil mempunyai status terpisah. Job sukses telah ditagih walaupun kotak masuk belum bisa menerima hasil. Jurnal memiliki batas unik pada `job_id`. Pengiriman ulang melewati antrean pengiriman saja. Setiap percobaan punya nomor, waktu, status, alasan dan kode HTTP bila ada. Worker memakai batas waktu empat detik. Jika konfirmasi tidak lengkap, pengguna memutuskan kapan akan mengirim ulang.

Satu pengiriman dapat membutuhkan beberapa request HTTP. Satu efek di penerima bergantung pada primary key `inbox.job_id` dan verifikasi isi. Penerima contoh adalah container Go di jaringan Compose dengan tujuan tetap, tanpa port publik. Token acak berlaku untuk satu job. Pengguna tidak dapat memasukkan URL. Penerima dan pengirim berbagi basis data untuk demo. Integrasi sistem pihak ketiga memerlukan kesepakatan idempotensi penerima, otorisasi, retensi hasil, dan kebijakan retry masing-masing.

Jika worker mati saat meminta hasil AI, status model menjadi `review` dan dana ditahan sampai operator memeriksa hasil. Jika worker mati saat mengirim, job AI tetap `succeeded` dan pengiriman menjadi `unconfirmed`. Pada startup worker mengambil lagi baris `queued`. Layar menampilkan paling banyak 20 pengiriman dengan prioritas untuk yang perlu ditangani. Angka total dihitung dari semua kiriman akun.

## Kontrak API

Buat API key di Playground. Simpan pada variabel lingkungan `UPTRAIL_KEY`. Contoh Bash untuk instans demo baru.

```sh
BASE=http://localhost:8787
curl -sS "$BASE/api/jobs" \
  -H "Authorization: Bearer $UPTRAIL_KEY" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: jadwal-pagi-1' \
  -d '{"model":"trail-text","messages":[{"role":"user","content":"Tulis cron untuk 09.00 WIB di server UTC."}],"scenario":"fallback","delivery":"lost_ack"}'
```

Simpan nilai `id` dari respons ke variabel `JOB`. Tunggu sampai `delivery.status` bernilai `unconfirmed`. Catat `delivery.receipt`, `delivery.debit.id` dan `delivery.attempt`.

```sh
curl -sS "$BASE/api/jobs/$JOB" -H "Authorization: Bearer $UPTRAIL_KEY"
curl -sS "$BASE/api/jobs/$JOB/redeliver" -H "Authorization: Bearer $UPTRAIL_KEY" \
  -H 'Content-Type: application/json' -d '{"attempt":1}'
curl -sS "$BASE/api/jobs/$JOB/receipt" -H "Authorization: Bearer $UPTRAIL_KEY"
curl -sS "$BASE/api/jobs/$JOB" -H "Authorization: Bearer $UPTRAIL_KEY"
```

- `delivery` opsional. Pilihan yang diizinkan adalah `inbox`, `offline_once` atau `lost_ack` pada `POST /api/jobs`. Endpoint sinkron menolak opsi ini. Perubahan tujuan dengan key yang sama menghasilkan 409.
- `redeliver` menerima nomor percobaan yang terakhir dilihat. Kondisi UPDATE mencocokkan pemilik, nomor percobaan, dan status `blocked` atau `unconfirmed`. Permintaan kedaluwarsa mendapat 409. Pemilik lain mendapat 404. Keberhasilan POST menunjukkan permintaan diterima. Baca ulang job untuk status akhir.
- `receipt` mengembalikan salinan dari tabel penerima jika sudah ada. UI mencocokkan ID, teks dan SHA-256. Unduhan JSON merangkum jejak dan hash tanpa prompt, jawaban atau token. Berkas ini dapat diedit dan tidak memiliki tanda tangan digital.

## Bukti uji 14 Desember 2026

| Pemeriksaan | Hasil yang diamati |
|---|---|
| [Klip uji AI eksternal](../demo/recovery.mp4) | Jalur utama mendapat simulasi 503 dan model cadangan memberi jawaban asli. Satu debit Rp500, dua pengiriman, tanda terima sama sesudah reload dan pengiriman ulang. |
| [API pengiriman](../tests/recovery.mjs) | Pada setiap jenis gangguan, 8 POST bersamaan memberi 1 penerimaan dan 7 konflik. Hash, percobaan AI dan debit tetap. Akses akun kedua ditolak. |
| Compose khusus pengujian | Inbox dihentikan. Pengiriman ulang diantrekan saat worker mati dan saldo Rp0. Setelah restart hasil diterima. Uji lain menghentikan worker dengan SIGKILL saat HTTP berlangsung. Setelah restart status kiriman belum terkonfirmasi dan pengguna berhasil memulihkannya. |
| [Browser](../tests/recovery-browser.mjs) | Chrome membuka Pemulihan AI dari menu utama di desktop dan ponsel, lalu menguji kedua gangguan, filter, muat ulang, unduhan JSON, debit dan salinan. Respons uji dengan isi salah memicu pesan kesalahan. Empat keadaan pada 13 lebar layar, dua tema dan 16 pemindaian axe tanpa temuan. |
| [Regresi](../tests/api.mjs) dan [navigasi](../tests/quality.mjs) | Login, sesi, webhook ganda, harga, perebutan saldo, review setelah restart, Docker sehat dan gagal, SSE, pemulihan jaringan dan keyboard lulus di Compose terpisah. |
| VPS lewat penerusan port SSH | API dan browser lulus pada build akhir. Duplikasi, dua skenario penerima, filter, debit, unduhan, dan perbandingan diuji dengan QRIS dan AI simulasi. Uji mematikan layanan dibatasi ke Compose lokal terpisah. |

Untuk mengulang, siapkan Node 24, Chrome dan `npm --prefix web ci`. Gunakan mode demo, lalu jalankan `node tests/recovery.mjs` dan `node tests/recovery-browser.mjs`. Tes membuat akun dan data uji baru. Skenario yang mematikan layanan hanya berjalan pada Compose uji bernama `utrecovery` di localhost port 18794. Contoh untuk lingkungan Docker Linux bersih berikut memakai proyek dan volume terpisah.

```sh
export COMPOSE_PROJECT_NAME=utrecovery UPTRAIL_PORT=18794 PUBLIC_URL=http://localhost:18794
export AI_MODE=demo PAYMENT_MODE=demo
docker compose up -d --build
node tests/recovery.mjs
node tests/recovery-browser.mjs
docker compose down
```

Pada host uji Windows, Docker berada di distro WSL Uptrail. Build memakai kompiler lokal dan image minimal yang dimasukkan ke daemon Docker. Build multi-stage dari nol pada host Linux baru belum diuji pada putaran ini. Pembayaran SumoPod dan Midtrans Sandbox masih memerlukan kredensial. Tidak ada klaim perlindungan dari gangguan seluruh gateway karena kedua model memakai gateway yang sama.
