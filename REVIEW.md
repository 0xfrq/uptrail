# Uptrail

**Model sudah menjawab. Koneksi putus sebelum penerima sempat membalas. Apakah pengguna akan ditagih lagi?**

[Tonton uji 30 detik](demo/recovery.mp4) · [Periksa bukti JSON](demo/recovery/evidence.json) · [Lihat arsitektur](docs/arsitektur.md) · [Ulangi pengujian](docs/pemulihan.md)

Uptrail adalah prototipe cloud untuk seleksi magang SumoPod. Pengguna bisa mendaftar, mengisi saldo rupiah, menjalankan container, dan membeli respons AI. Saya berfokus pada pekerjaan otomatis yang terhenti saat layanan AI atau aplikasi penerima bermasalah.

Dalam [rekaman ini](demo/recovery.mp4), jalur utama mendapat simulasi HTTP 503 sebelum pemrosesan. Model cadangan memberikan jawaban asli. Kotak masuk menyimpan hasil, lalu sengaja memutus koneksi. Setelah memuat ulang halaman, pengguna mengirim kembali hasil yang tersimpan. Penerima mengenali ID job dan mengembalikan tanda terima yang sama. Jurnal mencatat satu debit uji Rp500.

## Jalankan secara lokal

Gunakan Docker Engine Linux dengan API minimal 1.45, socket di `/var/run/docker.sock`, Compose dan koneksi internet untuk build awal. Mode demo bawaan memakai dua provider AI serta QRIS simulasi tanpa kredensial eksternal.

```sh
docker compose up -d --build
```

1. Buka [Uptrail](http://localhost:8787) dan pilih **ID** untuk mengikuti label di panduan ini. Daftar, isi saldo Rp1.000, cek status menunggu, lalu klik **Simulasikan pembayaran**.
2. Buka **Pemulihan AI** dari menu utama dan pilih **Konfirmasi terputus**. Jalankan uji, catat tanda terima dan muat ulang halaman.
3. Klik **Kirim ulang hasil · Rp0** lalu **Bandingkan isi kiriman**. Lihat kode HTTP 200 pada kiriman kedua, cek debit di Saldo dan unduh JSON.
4. Ulangi dengan **Penerima offline**. Pada percobaan pertama, kotak masuk menjawab HTTP 503 sebelum menyimpan. Setelah dikirim ulang, HTTP 201 menandai tanda terima baru. Saldo Rp0 tetap bisa dipakai untuk mengirim ulang.
5. Di **Deployments**, pilih Studio Palet, buat deployment, tunggu pemeriksaan kesehatan lalu buka URL dan buat palet dari kode warna. Hentikan container melalui konsol setelah selesai.

Skema diterapkan saat startup. Untuk menjalankan migrasi lagi gunakan `docker compose exec api /app migrate`. Akhiri dengan `docker compose down` setelah menghentikan container pengguna dari konsol.

![Dua percobaan AI dan dua pengiriman dengan satu debit](demo/recovery/match.png)

## Yang bisa diperiksa di kode

| Pertanyaan | Implementasi |
|---|---|
| Apa yang terjadi bila dua request berebut sisa saldo? | [Reservasi](backend/jobs.go) mengunci akun, mencocokkan Idempotency-Key dan memeriksa saldo tersedia. |
| Bagaimana jika webhook terkirim dua kali? | [Pembayaran](backend/payment.go) mengunci order. [Skema](backend/schema.sql) membatasi jurnal ke satu kredit per pembayaran. |
| Kapan provider boleh berganti? | [Adaptor](backend/provider.go) membedakan kegagalan sebelum pemrosesan dan hasil yang belum pasti. Timeout menahan reservasi untuk pemeriksaan operator. |
| Bagaimana bila worker mati? | [Worker](backend/worker.go) menyimpan hasil, debit dan antrean pengiriman dalam satu transaksi. [Pengirim](backend/delivery.go) mengambil antrean persisten. [Penerima](backend/inbox.go) menyimpan maksimal satu salinan per ID job. |
| Apa yang boleh dijalankan pengguna? | [Executor](backend/deploy.go) membatasi template, memori, CPU, PID dan mount. Hanya executor yang memegang Docker socket. |
| Bagaimana UI mengetahui perubahan? | [React dan TypeScript](web/src) membaca snapshot, lalu [SSE](backend/events.go) memberi sinyal saat PostgreSQL mencatat perubahan. Redis menyimpan sesi. |

## API dan batas demo

Isi saldo lagi untuk uji lanjutan. Buat API key dari **AI Playground**, simpan sementara sebagai `UPTRAIL_KEY` dan cabut setelah pengujian. Contoh Bash berikut memakai API sinkron.

```sh
curl -sS http://localhost:8787/v1/models -H "Authorization: Bearer $UPTRAIL_KEY"
curl -sS http://localhost:8787/v1/chat/completions \
  -H "Authorization: Bearer $UPTRAIL_KEY" -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: jadwal-1' \
  -d '{"model":"trail-text","messages":[{"role":"user","content":"Tulis cron untuk 09.00 WIB di server UTC."}]}'
```

Untuk pekerjaan asinkron, lihat [kontrak pengiriman dan pemulihan](docs/pemulihan.md). Harga uji berlaku per respons sukses. Dua model eksternal dalam klip memakai satu gateway dan berbagi kuota. Penerima contoh berjalan sebagai layanan HTTP internal yang berbagi PostgreSQL dengan aplikasi. Tujuannya tetap.

Konfigurasi opsional ada di [.env.example](.env.example). Mode AI `openai` menerima dua koneksi OpenAI-compatible. Mode `coding` memerlukan `CODING_API_KEY` di server privat. Pembayaran `sandbox` memakai kunci SumoPod dan token webhook di `/webhooks/sumopod`. Mode `midtrans` memakai Server Key Sandbox dan endpoint `/webhooks/midtrans`. Kedua sandbox pembayaran belum diuji dengan kredensial merchant. Gunakan mode demo untuk penilaian. Batasi akses ke komputer uji karena executor memegang Docker socket dan saldo simulasi dapat dibuat bebas.
