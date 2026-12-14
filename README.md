# Uptrail

**Pulihkan hasil AI yang gagal terkirim tanpa menjalankan model lagi atau menambah tagihan.**

Uptrail adalah prototipe cloud untuk seleksi magang tim platform SumoPod. Pembeda utamanya adalah **AI Recovery**. Operator dapat mengirim ulang jawaban yang sudah tersimpan, lalu mencocokkan tanda terima dengan satu debit.

[Buka demo publik](https://uptrail.fariqdoing.tech) · [Demo 30 detik](#demo-pemulihan--30-detik) · [Pembeda Uptrail](#pembeda-uptrail-dari-alur-sumopod) · [Coba di laptop](#jalankan-secara-lokal) · [Arsitektur](docs/arsitektur.md) · [Panduan API](REVIEW.md#api-dan-batas-demo)

## Empat alur seleksi

| Yang diminta | Yang sudah berjalan |
|---|---|
| **Daftar dan masuk** | Registrasi, login, logout, dan sesi dengan pemeriksaan kepemilikan akun. |
| **Top-up saldo** | Order pending, webhook terverifikasi, dan satu kredit meski webhook dikirim ulang. Alur lengkap lulus dalam mode demo. Di SumoPod Sandbox, checkout QRIS dan webhook tes sudah terverifikasi. Pelunasan dari gateway masih menunggu pengujian. |
| **Deploy container** | Template Docker berjalan di VPS dan URL aplikasi bisa dibuka setelah health check lulus. Tersedia restart dan stop. |
| **Jualan AI** | Playground dan API OpenAI-compatible memakai saldo rupiah, dengan Rp500 per jawaban sukses. AI sungguhan, failover dan pengiriman ulang sudah diuji di VPS. |

Backend memakai **Go**, frontend **React + Vite + TypeScript**, data dan antrean tersimpan di **PostgreSQL**, dan sesi memakai **Redis**.

Di situs publik, pilih **Try the simulation** untuk mencoba pemulihan tanpa akun. Untuk mengikuti seluruh alur dari daftar sampai saldo masuk dan AI menjawab tanpa kredensial eksternal atau uang sungguhan, jalankan mode demo bawaan lewat Compose. [Demo publik](https://uptrail.fariqdoing.tech) · [Panduan demo lengkap](#jalankan-secara-lokal)

## Demo pemulihan · 30 detik

Dalam rekaman ini, jalur utama mendapat simulasi HTTP 503 sebelum pemrosesan dan model cadangan memberi jawaban asli. Kotak masuk menerima jawaban, tetapi koneksi terputus sebelum konfirmasinya sampai. Setelah pengguna memuat ulang halaman, pengiriman ulang mengembalikan **tanda terima yang sama**. Bukti JSON mencatat **dua percobaan model, dua pengiriman, satu hasil di kotak masuk, dan satu debit Rp500**.

https://github.com/user-attachments/assets/b81142ba-4b85-4853-95a4-1751e94e40cb

[Bukti transaksi JSON](demo/recovery/evidence.json) · [Lihat hasil dan tanda terima](demo/recovery/match.png) · [MP4 asli](demo/recovery.mp4)

## Pembeda Uptrail dari alur SumoPod

Panduan publik SumoPod menunjukkan cara memakai AI melalui API OpenAI-compatible, menyiapkan anggaran per API key, dan mengonversi kredit utama ke saldo AI dalam USD. Uptrail berfokus pada pekerjaan otomatis yang harus tetap bisa dipulihkan saat model atau penerima bermasalah. Perbandingan ini memakai alur SumoPod yang terdokumentasi dan perilaku Uptrail yang bisa diperiksa lewat demo dan tes. [Panduan API SumoPod](https://docs.sumopod.com/guides/ai/openai-compatible-api) · [API key SumoPod](https://docs.sumopod.com/guides/ai/create-api-key) · [Saldo AI SumoPod](https://docs.sumopod.com/guides/ai/top-up-ai-balance)

| Pembeda | Manfaat yang bisa dibuktikan |
|---|---|
| **Kirim ulang hasil AI dengan biaya Rp0** | Setelah jawaban tersimpan, pengiriman ulang memakai ID job yang sama tanpa memanggil model. Kotak masuk demo mengenali duplikat dan mengembalikan tanda terima semula, bahkan ketika saldo sudah Rp0. [Bukti dan batas pengiriman](docs/pemulihan.md) |
| **Failover yang mempertahankan satu job** | Kegagalan sementara yang dipastikan terjadi sebelum pemrosesan memicu maksimal satu percobaan cadangan. Jika hasil upstream masih meragukan, operator mendapat status **Needs review** sebelum memutuskan langkah pemulihan. Job yang masih antre dapat diproses setelah worker menyala kembali. [Aturan worker](docs/arsitektur.md) |
| **Satu debit yang bisa ditelusuri sampai ke isi jawaban** | Uptrail mencadangkan Rp500 secara atomik, mencatat satu debit saat hasil tersimpan, dan melepas cadangan saat kegagalan dipastikan. Operator bisa menelusuri percobaan AI, pengiriman, debit, ID tanda terima, dan kecocokan SHA-256 dari satu job. [Bukti dari aplikasi](demo/recovery/evidence.json) · [Tes transaksi paralel](tests/api.mjs) |
| **Satu saldo rupiah dari top-up sampai pemakaian AI** | Pengguna bisa langsung memakai saldo top-up tanpa langkah konversi ke saldo AI dalam USD. Tarif demo **Rp500 per jawaban sukses** terlihat sebelum submit. Status pending, referensi order, saldo tersedia, dan saldo yang dicadangkan terlihat di satu konsol. Webhook terverifikasi yang dikirim ulang hanya mengkreditkan saldo sekali. [Tes pembayaran dan jurnal](tests/api.mjs) |
| **Status yang membantu menentukan tindakan** | Timeline menunjukkan model mana yang mencoba, apakah jawaban sudah tersimpan, serta apakah penerima mengonfirmasi. Deployment baru menampilkan status **Running** setelah health check berhasil. Jika gagal, konsol menampilkan hasil cek dan tindakan yang tersedia. [Uji pemulihan di browser](tests/recovery-browser.mjs) · [Uji container](tests/templates.mjs) |
| **Keputusan operator yang tercatat** | Di **Operator queue**, operator memeriksa jejak percobaan dan saldo yang tertahan. Konfirmasi gagal melepas cadangan. Opsi pengganti memindahkannya ke satu job baru. Keduanya menyimpan catatan keputusan. [Cara memberi akses operator](docs/konfigurasi.md#pemulihan-operator) |
| **Demo yang dapat diulang tanpa akun layanan eksternal** | Recruiter dapat mencoba simulasi di beranda, lalu menjalankan alur yang memakai database, antrean, jurnal, dan container sungguhan dengan satu perintah Compose. [Setup lokal](#jalankan-secara-lokal) |

## Tur produk · 90 detik

Ikuti satu akun dari pendaftaran dan top-up QRIS simulasi sampai deployment Studio Palet, pembuatan API key, permintaan AI, dan pengecekan biaya di jurnal.

https://github.com/user-attachments/assets/01eb55d9-3533-4437-927d-b397c56d3bde

[MP4 asli 1080p](demo/demo.mp4) · [Kode dan cara membuat video](demo/README.md)

## Jalankan secara lokal

Siapkan Docker Engine Linux dengan API minimal 1.45, Docker Compose, dan socket di `/var/run/docker.sock`. Build pertama membutuhkan internet. Mode demo bawaan bisa berjalan tanpa akun provider atau API key eksternal.

```sh
git clone https://github.com/0xfrq/uptrail.git
cd uptrail
docker compose up -d --build
```

1. Buka Uptrail dan klik **Create account**. Di **Balance**, buat top-up Rp1.000. Periksa status **Pending**, lalu klik **Simulate payment**. [Uptrail lokal](http://localhost:8787)
2. Di **Deployments**, jalankan **Palette Studio**. Buka URL setelah status menjadi **Running**, lalu masukkan kode warna.
3. Di **AI Playground**, kirim satu pesan. Setelah satu respons sukses, saldo tersisa Rp500. Kamu juga bisa membuat API key untuk mencoba API.
4. Buka **AI Recovery** dan pilih **Lost confirmation**. Klik **Run test · Rp500**, catat ID tanda terima, lalu muat ulang halaman. [AI Recovery lokal](http://localhost:8787/#ai/pemulihan)
5. Saat saldo Rp0, klik **Resend result · Rp0**. Pilih **Compare delivery contents**, lalu **View charge** untuk mencocokkan hasil dengan jurnal.

Kedua video memakai tampilan bahasa Indonesia. Pilih **ID** jika ingin mengikuti label seperti yang terlihat di rekaman.

Skema diterapkan otomatis saat startup. Untuk mengulang migrasi, jalankan `docker compose exec api /app migrate`. Hentikan deployment dari konsol sebelum menjalankan `docker compose down` agar container pengguna ikut berhenti. Volume PostgreSQL tetap tersimpan.

## Cara kerja

| Komponen | Tanggung jawab |
|---|---|
| [React, Vite dan TypeScript](web/src) | Menampilkan status berdasarkan data server. SSE memberi tahu browser ketika data akun berubah. |
| [API Go](backend/main.go) dan Redis | Mengelola sesi, API key, kepemilikan resource, top-up, dan permintaan AI. |
| [PostgreSQL](backend/schema.sql) | Menyimpan saldo, reservasi, jurnal, deployment, antrean, percobaan provider, dan tanda terima. |
| [Worker AI](backend/worker.go) | Beralih ke cadangan jika aman. Hasil, debit, dan tugas pengiriman disimpan dalam satu transaksi. |
| [Pengirim](backend/delivery.go) dan [kotak masuk](backend/inbox.go) | Mengirim salinan melalui HTTP dan mencegah duplikasi di penerima dengan ID job unik. |
| [Executor Docker](backend/deploy.go) | Menjalankan tiga template dengan batas CPU, RAM dan PID. Status berjalan memerlukan pemeriksaan kesehatan yang berhasil. |

## Pengujian dan batas demo

[Uji bahasa](tests/language.mjs) mencakup tampilan awal berbahasa Inggris pada browser yang memakai bahasa Indonesia, preferensi cookie, pergantian bahasa di tengah transaksi, dan aksesibilitas kedua tema. [Aturan bahasa dan sesi](docs/arsitektur.md#bahasa-dan-sesi)

Pada [uji pengiriman paralel](tests/recovery.mjs), delapan permintaan kirim ulang untuk percobaan yang sama menghasilkan satu penerimaan dan tujuh konflik. [Tes browser](tests/recovery-browser.mjs) juga memeriksa isi kiriman, tanda terima, nominal debit, tema dan layar kecil. [Panduan pengujian](docs/pemulihan.md) menjelaskan cara mengulang skenario saat penerima atau worker berhenti.

Mode Compose bawaan memakai dua model simulasi. Rekaman dan demo publik menggunakan dua model pada satu gateway. Alias `trail-text` mendukung gateway cadangan terpisah dengan konfigurasi tambahan yang sudah diuji memakai respons simulasi. Kotak masuk demo berbagi PostgreSQL dengan aplikasi. [Konfigurasi cadangan](docs/konfigurasi.md#cadangan-dengan-gateway-terpisah)

Webhook SumoPod Sandbox dan Midtrans Sandbox lulus uji dengan respons simulasi dan PostgreSQL, termasuk pengiriman paralel yang menghasilkan satu kredit. Di demo publik, SumoPod berhasil membuat order pending, menampilkan checkout QRIS, dan mengirim webhook tes yang mendapat HTTP 200. Verifikasi pelunasan transaksi dari SumoPod masih menunggu pengujian. Midtrans belum diuji dengan kredensial merchant eksternal. [Cara memverifikasi sandbox](docs/konfigurasi.md#membuktikan-transaksi-sandbox)

Uji kuota dan keputusan operator dapat diulang di Compose terpisah. Uji HTTPS memeriksa top-up simulasi, akses dengan kode, deployment, AI sungguhan dan kirim ulang hasil. [Uji kuota dan operator](tests/public-demo.mjs) · [Uji domain publik](tests/smoke-public.mjs)
