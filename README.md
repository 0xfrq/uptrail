# Uptrail v2

Uptrail adalah prototipe cloud untuk seleksi magang SumoPod. Pengguna bisa membuat akun, mengisi saldo rupiah, menjalankan container Docker, dan membeli respons AI lewat Playground atau API.

**Apa yang terjadi ketika jawaban AI sudah sampai, tetapi koneksi putus sebelum penerima sempat membalas?** Uptrail menyimpan jawaban dan mengirim ulang dengan ID job yang sama. Penerima mengenali kiriman kedua, lalu mengembalikan tanda terima semula. Pengguna membayar satu kali.

[Coba di laptop](#jalankan-secara-lokal) · [Arsitektur](docs/arsitektur.md) · [Panduan API](REVIEW.md#api-dan-batas-demo) · [Hasil pengujian](docs/pemulihan.md)

## Demo pemulihan · 30 detik

Dalam rekaman ini, jalur utama mendapat simulasi HTTP 503 sebelum pemrosesan. MiMo V2.6 Flash menjawab melalui OpenCode Go. Kotak masuk menyimpan jawaban lalu memutus koneksi. Setelah pengguna memuat ulang halaman dan mengirim ulang, jurnal tetap mencatat **satu debit Rp500**.

https://github.com/user-attachments/assets/6baa59f6-b77d-4eb6-841e-8c13de5b6ebd

[Bukti transaksi JSON](film/recovery/evidence.json) · [Lihat hasil dan tanda terima](film/recovery/match.png) · [MP4 asli](film/recovery.mp4)

## Tur produk · 90 detik

Ikuti satu akun dari pendaftaran dan top-up QRIS simulasi sampai deployment Studio Palet, pembuatan API key, permintaan AI, dan pengecekan biaya di jurnal.

https://github.com/user-attachments/assets/c998ac6c-6b4f-491f-b963-3c82042d0504

[MP4 asli 1080p](film/demo.mp4) · [Kode dan cara membuat video](film/README.md)

## Jalankan secara lokal

Siapkan Docker Engine Linux dengan API minimal 1.45, Docker Compose v2, dan socket di `/var/run/docker.sock`. Build pertama membutuhkan internet. Mode demo bawaan bisa berjalan tanpa akun provider atau API key eksternal.

```sh
git clone https://github.com/0xfrq/uptrail.git
cd uptrail
docker compose up -d --build
```

1. Buka [Uptrail](http://localhost:8787), daftar, lalu buat top-up Rp1.000. Periksa status menunggu dan pilih **Simulasikan pembayaran**.
2. Di **Deployments**, jalankan **Studio Palet**. Buka URL setelah status berubah menjadi **Berjalan**. Masukkan kode warna dan periksa hasilnya.
3. Di **AI Playground**, buat API key atau langsung kirim satu pesan. Setiap respons sukses menggunakan Rp500 dari saldo uji.
4. Buka [Pusat pemulihan](http://localhost:8787/#ai/pemulihan), pilih **Konfirmasi terputus**, lalu **Jalankan uji · Rp500**. Catat ID tanda terima dan muat ulang halaman.
5. Saat saldo Rp0, klik **Kirim ulang hasil · Rp0**. Pilih **Bandingkan isi kiriman**, lalu **Lihat debit** untuk mencocokkan hasil dengan transaksi.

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

Pada [uji pengiriman paralel](tests/recovery.mjs), delapan permintaan kirim ulang untuk percobaan yang sama menghasilkan satu penerimaan dan tujuh konflik. [Tes browser](tests/recovery-browser.mjs) juga memeriksa isi kiriman, tanda terima, nominal debit, tema dan layar kecil. [Panduan pengujian](docs/pemulihan.md) menjelaskan cara mengulang skenario saat penerima atau worker berhenti.

Demo bawaan memakai Aruna dan Banyu sebagai provider simulasi. Rekaman OpenCode Go menggunakan dua model pada gateway yang sama. Gangguan seluruh gateway tetap dapat berdampak pada keduanya. Kotak masuk demo menggunakan layanan HTTP internal dan berbagi PostgreSQL dengan aplikasi.

Pembayaran SumoPod dan Midtrans Sandbox masih menunggu pengujian dengan kredensial merchant. Lihat [konfigurasi provider dan pemulihan operator](docs/konfigurasi.md) serta [.env.example](.env.example). Gunakan lingkungan privat untuk provider berbayar karena saldo simulasi dapat dibuat bebas dan executor memiliki akses ke Docker socket.
