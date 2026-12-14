# Konfigurasi Uptrail

Untuk menjalankan demo tanpa koneksi ke provider, biarkan konfigurasi bawaan. Untuk memakai provider eksternal, salin [.env.example](../.env.example) ke `.env` jika belum ada. Masukkan kredensial pada mesin yang menjalankan aplikasi. Selesaikan pekerjaan yang mengantre sebelum mengganti mode, lalu jalankan kembali `docker compose up -d --build`.

Tetapkan `PUBLIC_URL` sesuai origin browser tanpa garis miring akhir. Gunakan HTTPS untuk cookie Secure. Nilai `auto` ditujukan untuk origin loopback di belakang proxy tepercaya yang meneruskan Host dan mengatur X-Forwarded-Proto. Ganti `DB_PASSWORD` sebelum membuat volume database baru di mesin bersama. Simpan `DEMO_WEBHOOK_TOKEN` acak jika ingin menguji callback manual dengan [tes API](../tests/api.mjs).

## Pembayaran

| Mode | Konfigurasi dan verifikasi |
|---|---|
| `PAYMENT_MODE=demo` | Tombol simulasi menggunakan handler pembayaran dengan token server. Saldo adalah kredit uji. |
| `PAYMENT_MODE=sandbox` | Isi `SUMOPOD_API_KEY` dan `SUMOPOD_WEBHOOK_TOKEN` dari proyek sandbox yang sama. Daftarkan URL HTTPS yang berakhir dengan `/webhooks/sumopod`. Pertahankan header X-Webhook-Token. Gunakan biaya ditanggung merchant. |
| `PAYMENT_MODE=midtrans` | Isi `MIDTRANS_SERVER_KEY` untuk Sandbox. Daftarkan URL HTTPS yang berakhir dengan `/webhooks/midtrans`. Buka QRIS di [simulator Midtrans](https://simulator.sandbox.midtrans.com/v2/qris/index). Tombol **Periksa status di Midtrans** juga dapat meminta verifikasi server. |

Uptrail memeriksa referensi, status dan nominal dalam rupiah. Adaptor Midtrans memverifikasi tanda tangan notifikasi dan membaca status transaksi langsung dari Midtrans. Pengulangan webhook untuk pembayaran yang telah dikreditkan tidak menambah saldo. Kedua integrasi sandbox memerlukan pengujian menyeluruh dengan kredensial merchant.

Di `PAYMENT_MODE=sandbox`, setel `SUMOPOD_SANDBOX_AUTO_APPROVE=true` untuk mengisi saldo uji setelah SumoPod mengembalikan referensi dan link checkout valid. Status selesai di Uptrail diberi penanda kredit uji dan status penyelesaian di SumoPod mengikuti gateway. Saldo dan jurnal tetap berubah satu kali per order. Order lama yang masih pending tidak disetujui secara retroaktif. Untuk uji webhook pelunasan, setel kembali ke `false` lalu buat ulang layanan API sebelum membuat order baru.

Dokumentasi provider mencakup [pembuatan pembayaran SumoPod](https://docs.sumopod.com/guides/managed-payment/create-managed-payment), [webhook SumoPod](https://docs.sumopod.com/guides/managed-payment/integrate-managed-payment), [QRIS Midtrans](https://docs.midtrans.com/reference/qris) dan [notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks).

## Model AI

- `AI_MODE=demo` menghasilkan jawaban lokal deterministik. Gunakan ini saat menilai alur tanpa mengonsumsi kuota.
- `AI_MODE=coding` memakai `CODING_API_KEY` pada worker di lingkungan privat. Lihat [katalog model dan tujuan pengiriman](../backend/models.go). Pastikan izin penggunaan dan kuota mencukupi. Saat menguji gangguan 503, hanya model cadangan yang menerima pesan dan memakai kuota.
- `AI_MODE=openai` memakai dua koneksi OpenAI-compatible. Isi `PRIMARY_URL`, `PRIMARY_MODEL`, `PRIMARY_API_KEY` serta pasangan `BACKUP_URL`, `BACKUP_MODEL`, `BACKUP_API_KEY`. Pakai base URL HTTPS tanpa akhiran `/chat/completions`. Kedua model harus mendukung percakapan teks non-streaming.

### Batas penggunaan demo

Isi `AI_DEMO_CODE` dengan kode acak minimal 16 byte jika demo memakai kuota eksternal. Bagikan kode hanya kepada orang yang perlu mencoba AI. Pengunjung dapat membuka simulasi di beranda tanpa kode. Di konsol, mereka memasukkan kode di **AI Playground** atau **AI Recovery** sebelum bisa menjalankan job.

`AI_DEMO_ACCOUNT_DAILY` mengatur jatah job per akun dan `AI_DEMO_TOTAL_DAILY` jatah semua akun pada instans ini. Nilai awalnya 8 dan 40 job. Jatah kembali tersedia pada tengah malam UTC. Dua batas dihitung dalam transaksi yang sama dengan reservasi saldo dan pembuatan job, termasuk saat memakai API atau menjalankan ulang. Job gagal tetap memakai satu jatah. Satu job bisa membuat hingga dua panggilan model. Pengiriman ulang jawaban tersimpan tidak mengurangi jatah. Ganti kode di `.env` lalu buat ulang API dan worker untuk mencabut akses kode sebelumnya.

```sh
docker compose up -d --no-deps --no-build api worker
```

### Cadangan dengan gateway terpisah

Pertahankan `AI_MODE=coding` dan kunci jalur utama. Isi ketiga variabel ini menggunakan layanan OpenAI-compatible yang terpisah dari gateway utama.

| Variabel | Nilai |
|---|---|
| `BACKUP_URL` | Base URL HTTPS, misalnya `https://api.example.com/v1` |
| `BACKUP_MODEL` | ID model yang mendukung chat teks non-streaming untuk tugas coding |
| `BACKUP_API_KEY` | API key milik koneksi cadangan |

Jalankan `docker compose up -d --no-deps --no-build worker`. Pilih model **Automatic** (`trail-text`) dan **Simulate primary 503** di Playground. Timeline harus berpindah ke **External backup** dan jurnal mencatat satu debit. Untuk konfigurasi ini, kegagalan koneksi saat membuka koneksi TCP atau HTTP 503 yang menyatakan permintaan belum diproses mengizinkan satu percobaan cadangan. Putus setelah pengiriman, timeout yang ambigu, dan HTTP 503 tanpa konfirmasi masuk status **Needs review**. Jika tiga variabel kosong, alias memakai cadangan di gateway utama.

### Membuktikan transaksi sandbox

1. Untuk **Midtrans**, isi `PAYMENT_MODE=midtrans` dan `MIDTRANS_SERVER_KEY` dengan Server Key dari dashboard **Sandbox**. Atur **Payment Notification URL** ke `https://<domain>/webhooks/midtrans`. Gunakan **Open Midtrans simulator** dari order pending. [QRIS Midtrans](https://docs.midtrans.com/reference/qris) · [Notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks)
2. Untuk **SumoPod**, isi `PAYMENT_MODE=sandbox`, `SUMOPOD_API_KEY`, dan `SUMOPOD_WEBHOOK_TOKEN` dari proyek Sandbox. Atur webhook ke `https://<domain>/webhooks/sumopod` pada **Managed Payment → Settings → Webhook**. Gunakan link pembayaran dari order pending. [Managed Payment Sandbox](https://docs.sumopod.com/guides/managed-payment/create-managed-payment) · [Webhook SumoPod](https://docs.sumopod.com/guides/managed-payment/integrate-managed-payment)
3. Setelah memilih salah satu mode, buat ulang API dengan `docker compose up -d --no-deps --no-build api`. Buat order baru dan salin ID serta referensinya. Catat saldo awal, selesaikan transaksi sandbox, dan cek satu baris kredit pada **Balance**. Kirim ulang event sukses yang sama dari riwayat pengiriman webhook, atau putar ulang payload notifikasi asli beserta autentikasinya dari lingkungan privat. Pastikan status tetap **Completed**, referensi tetap sama, dan saldo serta jumlah transaksi tetap.

Mode pembayaran berlaku per instans. Selesaikan order uji sebelum mengganti mode. Tes Go memverifikasi kontrak request dan webhook dengan data simulasi. Untuk menjalankan verifikasi PostgreSQL kedua adaptor, setel `PAYMENT_TEST_DATABASE_URL` ke database PostgreSQL kosong yang dikhususkan untuk pengujian, lalu jalankan `cd backend && go test -v ./...`.

## Uji domain publik

Sambungkan Cloudflare Tunnel ke `http://127.0.0.1:8787` pada server dan gunakan `PUBLIC_URL=auto` agar aplikasi membuat tautan berdasarkan host HTTPS publik. Dengan pembayaran simulasi, AI eksternal, dan batas demo aktif, jalankan `node tests/smoke-public.mjs` dengan `PUBLIC_URL` berisi origin HTTPS dan `AI_DEMO_CODE` berisi kode demo. Tes membuat akun uji, menghabiskan dua slot AI, mencabut API key uji, dan menghentikan container yang dibuatnya.

Untuk mengulang uji kuota dan operator tanpa pembelian AI, siapkan Chrome serta `npm --prefix web ci`. Gunakan database kosong pada proyek Compose `utguard`. Contoh shell Linux berikut memakai matriks kuota 4 per akun dan 5 untuk semua akun agar dua kondisi batas mudah diuji.

```sh
export COMPOSE_PROJECT_NAME=utguard UPTRAIL_PORT=18794 PUBLIC_URL=http://localhost:18794
export PAYMENT_MODE=demo AI_MODE=demo AI_DEMO_CODE=uptrail-local-test-only
export AI_DEMO_ACCOUNT_DAILY=4 AI_DEMO_TOTAL_DAILY=5
docker compose up -d --build
node tests/public-demo.mjs
```

Permintaan sinkron dibatasi 20 detik. Jika klien mendapat HTTP 504, gunakan ID dari header `X-Uptrail-Job` di `GET /api/jobs/{id}`. Worker masih bisa menyelesaikan permintaan yang sama. Lihat [contoh klien](../REVIEW.md#api-dan-batas-demo) dan [alur asinkron](pemulihan.md).

## Pemulihan operator

Daftarkan akun yang akan menjadi operator dan pastikan kamu menguasai kredensial akunnya. Beri hak akses dari VPS atau host Compose.

```sh
docker compose exec -T api /app grant-operator email@example.com
```

Buka **AI Recovery → Operator queue** atau kunjungi `/#operator` setelah masuk dengan akun tersebut. Antrean menampilkan nominal yang dicadangkan, jejak percobaan, dan keputusan terbaru. Isi catatan pemeriksaan untuk mengonfirmasi kegagalan atau membuat job pengganti. Keputusan tersimpan dalam transaksi yang sama dengan pelepasan atau pemindahan cadangan. Untuk mencabut akses, jalankan perintah yang sama dengan `revoke-operator`.

| Status | Tindakan |
|---|---|
| AI `failed` | Reservasi sudah dilepas. Pengguna dapat membuat job pengganti dengan **Jalankan ulang**. |
| AI `review` | Dana masih dicadangkan. Periksa riwayat upstream sebelum memutuskan tindakan. |
| Pengiriman `blocked` atau `unconfirmed` | Gunakan **Kirim ulang hasil**. Status AI tetap sukses dan ID job tetap sama. |

Jika operator memastikan provider gagal, jalankan `docker compose exec worker /app confirm-failed JOB_ID`. Jika pemeriksaan mengizinkan pengulangan eksplisit, jalankan `docker compose exec worker /app retry JOB_ID`. Perintah kedua memindahkan reservasi ke job pengganti. Pengulangan pemrosesan berisiko mengonsumsi kuota tambahan jika provider sudah menyelesaikan permintaan sebelumnya.
