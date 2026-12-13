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

Dokumentasi provider mencakup [pembuatan pembayaran SumoPod](https://docs.sumopod.com/guides/managed-payment/create-managed-payment), [webhook SumoPod](https://docs.sumopod.com/guides/managed-payment/integrate-managed-payment), [QRIS Midtrans](https://docs.midtrans.com/reference/qris) dan [notifikasi Midtrans](https://docs.midtrans.com/docs/https-notification-webhooks).

## Model AI

- `AI_MODE=demo` menghasilkan jawaban lokal deterministik. Gunakan ini saat menilai alur tanpa mengonsumsi kuota.
- `AI_MODE=opencode` memerlukan `OPENCODE_TOKEN` untuk penggunaan coding privat. Lihat [pengaturan model](../backend/models.go). Pada uji fallback, pemrosesan utama sengaja dilewati dan model cadangan memakai kuota provider. Periksa [ketentuan dan penggunaan OpenCode Go](https://opencode.ai/docs/console/go/) sebelum mengaktifkannya.
- `AI_MODE=openai` memakai dua koneksi OpenAI-compatible. Isi `PRIMARY_URL`, `PRIMARY_MODEL`, `PRIMARY_API_KEY` serta pasangan `BACKUP_URL`, `BACKUP_MODEL`, `BACKUP_API_KEY`. Pakai base URL HTTPS tanpa akhiran `/chat/completions`. Kedua model harus mendukung percakapan teks non-streaming.

Permintaan sinkron dibatasi 20 detik. Jika klien mendapat HTTP 504, gunakan ID dari header `X-Uptrail-Job` di `GET /api/jobs/{id}`. Worker masih bisa menyelesaikan permintaan yang sama. Lihat [contoh klien](../REVIEW.md#api-dan-batas-demo) dan [alur asinkron](pemulihan.md).

## Pemulihan operator

| Status | Tindakan |
|---|---|
| AI `failed` | Reservasi sudah dilepas. Pengguna dapat membuat job pengganti dengan **Jalankan ulang**. |
| AI `review` | Dana masih dicadangkan. Periksa riwayat upstream sebelum memutuskan tindakan. |
| Pengiriman `blocked` atau `unconfirmed` | Gunakan **Kirim ulang hasil**. Status AI tetap sukses dan ID job tetap sama. |

Jika operator memastikan provider gagal, jalankan `docker compose exec worker /app confirm-failed JOB_ID`. Jika pemeriksaan mengizinkan pengulangan eksplisit, jalankan `docker compose exec worker /app retry JOB_ID`. Perintah kedua memindahkan reservasi ke job pengganti. Pengulangan pemrosesan berisiko mengonsumsi kuota tambahan jika provider sudah menyelesaikan permintaan sebelumnya.
