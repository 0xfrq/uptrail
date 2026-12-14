# Arsitektur Uptrail

Uptrail menjalankan API Go, worker AI, penerima HTTP dan executor Docker. Keempatnya memakai satu binary dengan argumen peran yang berbeda. Di laptop, antarmuka dan API tersedia di [localhost:8787](http://localhost:8787).

## Komponen dan batas kepercayaan

```mermaid
flowchart LR
  U["Browser<br/>React dan Vite"] -->|Cookie sesi| A["API Go<br/>127.0.0.1:8787"]
  C["Klien coding"] -->|Bearer Uptrail| A
  A -->|Sesi 24 jam| R[(Redis)]
  A -->|Akun, order, saldo, job| P[(PostgreSQL)]
  P -->|NOTIFY sesudah commit| A
  A -->|SSE untuk akun aktif| U
  Q["QRIS simulasi<br/>atau SumoPod sandbox"] -->|Webhook bertoken| A
  M["Midtrans Sandbox"] <-->|QRIS, notifikasi dan verifikasi status| A
  A -->|Buat payment link| Q
  P <--> W["Worker AI"]
  W -->|HTTP, ID job tetap| I["Kotak masuk internal"]
  I -->|Tanda terima unik| P
  W -->|HTTPS, kunci server| O["Gateway AI<br/>4 model coding"]
  P <--> E["Executor"]
  E -->|Docker socket| D["Docker Engine"]
  D -->|Image tetap| S["Container template<br/>jaringan internal"]
  A -->|Proxy GET terbatas| S
  E -->|GET /health| S
```

| Proses | Data dan hak akses |
|---|---|
| API | Menyajikan UI dan JSON, memverifikasi sesi atau key pelanggan, menerima konfigurasi pembayaran. Memeriksa kepemilikan mutasi dan data privat. |
| Worker | Membaca model dari job, membuat request upstream dan menyelesaikan jurnal. Hanya service ini yang menerima `CODING_API_KEY`. |
| Inbox | Menerima salinan hasil melalui HTTP internal di port 8788. Memeriksa token per job dan isi, lalu menyimpan satu salinan per ID. Tidak menerima key AI atau akses Docker. |
| Executor | Satu-satunya service dengan Docker socket. Nama container diturunkan dari ID acak. Pengguna tidak dapat menentukan image, perintah, port host, environment bebas atau volume. |
| Redis | Pemetaan hash cookie ke akun. Hilangnya sesi memerlukan login ulang. |
| PostgreSQL | Sumber status order, antrean, job, attempt, deployment, akun dan jurnal. Volume persisten pgdata. |
| Container pengguna | Proses Go non-root dalam jaringan internal. Aplikasi template hanya menerima GET untuk rute terbatas. Tidak menerima secret atau mount host. |

Akses Docker socket setara dengan hak administratif pada daemon demo. Di produksi, pisahkan host executor dan ganti credential database bersama dengan role per layanan. Jangan memublikasikan mode pembayaran simulasi yang memberi saldo gratis jika ada provider berbayar.

## Bahasa dan sesi

Di alamat utama, hasil `/api/bootstrap` menentukan apakah pengunjung melihat beranda publik atau Saldo. Simulasi di beranda memakai harga dari konfigurasi tanpa membuat job. Tautan langsung seperti `#ai/pemulihan` membuka halaman tujuan setelah autentikasi.

Pilihan **ID** atau **EN** disimpan selama setahun di cookie `uptrail_lang` dengan cakupan host Uptrail, `Path=/`, `SameSite=Lax` dan `Secure` pada HTTPS. Cookie sesi `uptrail` tetap HttpOnly. Setelah preferensi Uptrail, aplikasi memeriksa cookie bahasa yang valid dan tersedia di domain ini (`lang`, `language`, `locale`, `NEXT_LOCALE`, `i18next`). Bagi pengunjung tanpa preferensi yang tersimpan, bahasa awalnya adalah Inggris. Cookie domain lain tidak dapat dibaca. Jika browser menolak cookie, tombol tetap mengubah tampilan tab saat ini.

Proxy template meneruskan satu kode `id` atau `en` melalui `Accept-Language`. Cookie dan kredensial pengguna tidak diteruskan. Saat pengguna memilih bahasa Inggris, Playground meminta jawaban baru dalam bahasa itu. Teks job lama, isi kotak masuk dan bukti JSON tetap sesuai data sumber agar pemeriksaan SHA-256 bisa diulang.

Jalankan `node tests/language.mjs` dengan Chrome dan dependensi web terpasang. Setel `PUBLIC_URL` untuk menguji instans lain. Mode simulasi mencakup pengujian sampai kirim ulang dan pemeriksaan debit.

## Pembaruan data konsol

Browser mengambil konfigurasi dan data awal sekaligus dari `/api/bootstrap`. API menyetel `no-store` untuk respons pengguna. Berkas JS dan CSS dengan hash nama memakai cache immutable satu tahun dan Brotli bila diterima browser. Untuk data akun mulai 1.536 byte, API mendukung gzip berkecepatan tinggi. Menu **Pemulihan AI** membuka `#ai/pemulihan`. Browser memuat kode halaman itu saat pertama kali dibuka. Video disimpan terpisah dari aplikasi.

Trigger PostgreSQL mengirim `ut_changed` setelah transaksi pembayaran, deployment, key atau job berhasil. Satu listener API membagi sinyal menurut pemilik. `/api/events` menerima cookie sesi dan mengirim angka penanda saja. Beberapa sinyal dalam 70 ms digabung sebelum konsol membaca `/api/state`. Saat SSE terhubung, klien mengambil satu snapshot untuk menutup celah antara pemuatan awal dan pendaftaran listener. API memeriksa ulang sesi setiap 24 detik. Tab tersembunyi menutup sambungan dan menyinkronkan ulang saat terlihat. Gangguan SSE memicu pengambilan berkala setiap 4,5 detik sampai tersambung lagi.

Sinyal `ut_jobs`, `ut_deliveries` dan `ut_deployments` membangunkan proses terkait. Worker tetap memeriksa antrean saat startup dan sesudah paling lama lima detik menunggu sinyal. Indeks per pemilik membantu pembacaan riwayat terbaru. Setiap penyegaran mengambil snapshot penuh dengan batas jumlah baris dan satu koneksi SSE dipakai per tab aktif.

## Pengiriman hasil

Untuk job dengan tujuan kotak masuk, worker membuat baris `deliveries` dalam transaksi yang menyimpan hasil dan satu debit. Ini pola transactional outbox. Setelah commit, goroutine pengirim yang terpisah dari pemrosesan AI mengklaim tugas, mencatat percobaan lalu memanggil layanan inbox. Ia tidak menahan transaksi PostgreSQL selama request HTTP. Penerima memeriksa token per job, ID dan isi kiriman. Primary key `inbox.job_id` mencegah hasil ganda.

Jika worker berhenti di tengah pengiriman, penerusnya menandai `sending` sebagai `unconfirmed`. Jika worker berhenti ketika memanggil AI, job masuk `review` dan dana masih dicadangkan. Lihat [kontrak, diagram dan pengujian pemulihan](pemulihan.md).

## Satu job, satu tagihan

```mermaid
sequenceDiagram
  participant B as Klien
  participant A as API
  participant P as PostgreSQL
  participant W as Worker
  participant O as Gateway AI
  B->>A: POST job + Idempotency-Key
  A->>P: Kunci akun, cek payload dan dana
  P-->>A: Commit reserved +500 dan job queued
  A-->>B: ID job
  W->>P: Klaim job dan catat percobaan pertama
  alt Jalur normal
    W->>O: Model utama, sesi sesuai ID job
    O-->>W: Jawaban
  else Uji gangguan sebelum kirim
    W->>P: Tandai 503 simulasi dan catat percobaan kedua
    W->>O: Model cadangan, ID job tetap
    O-->>W: Jawaban asli
  end
  W->>P: Commit hasil, debit 500 dan reserved -500
  A-->>B: SSE perubahan akun
  B->>A: GET /api/state
  A-->>B: Jawaban, timeline, biaya dan provider
```

Model pilihan dan skenario masuk ke hash idempotensi. Pengulangan permintaan yang sama pada akun yang sama mengembalikan ID semula. Pemakaian ulang key dengan payload berbeda menghasilkan HTTP 409. Endpoint sinkron memakai antrean yang sama dengan Playground. Batas tunggu HTTP 20 detik. Jika habis, periksa X-Uptrail-Job lewat GET /api/jobs/{id}. Worker masih bisa menyelesaikan job.

### Pemilihan model dalam mode `coding`

| Nama dari GET /v1/models | Utama | Jika aman dicoba lagi |
|---|---|---|
| trail-text | GLM 5.3 Flash | MiMo V2.6 Flash |
| glm-5.3-flash | GLM 5.3 Flash | MiMo V2.6 Flash |
| mimo-v2.6-flash | MiMo V2.6 Flash | GLM 5.3 Flash |
| kimi-k3 | Kimi K3 | MiMo V2.6 Flash |
| minimax-m3.1-flash | MiniMax M3.1 Flash | MiMo V2.6 Flash |

[Katalog lokal](../backend/models.go) membatasi pilihan model. Worker menyertakan ID job pada permintaan ke gateway. Batas setiap respons adalah 2.048 token dengan waktu tunggu 45 detik. Setiap job coding adalah satu percakapan mandiri. Jangan masukkan data rahasia ke dalam pesan. Uptrail menyimpan permintaan dan jawaban di PostgreSQL.

Rute bawaan memakai satu gateway dan kuota langganan. Alias `trail-text` bisa memakai gateway OpenAI-compatible terpisah sebagai jalur cadangan, dengan kredensialnya sendiri. Uji 503 terjadi di adaptor sebelum pengiriman. Di luar fixture, percobaan cadangan hanya dilakukan setelah gagal membuka koneksi atau setelah upstream secara eksplisit mengonfirmasi bahwa HTTP 503 terjadi sebelum pemrosesan. Kesalahan autentikasi, input dan kuota tidak dirutekan ulang. [Pengaturan cadangan](konfigurasi.md#cadangan-dengan-gateway-terpisah)

### Keadaan dan pemulihan

| Kondisi | Dampak terhadap dana | Aksi |
|---|---|---|
| queued | Rp500 dicadangkan | Tetap ditemukan setelah restart dari antrean PostgreSQL |
| processing | Cadangan tetap | Tunggu attempt aktif |
| succeeded | Satu debit Rp500, reservasi dilepas | Periksa hasil atau buka debit di Saldo |
| failed | Rp0, reservasi dilepas | Buat satu job pengganti dari tombol ulang |
| review | Belum ada debit, reservasi tetap | Operator cek status upstream, lalu retry atau confirm-failed |
| replaced | Riwayat asli tetap ada | Reservasi yang sama dipindahkan ke pengganti |

Singleton memakai PostgreSQL advisory lock per peran. Koneksi yang memegang lock juga menjalankan transaksi worker. Saat koneksi hilang, worker berhenti. Saat proses berikutnya mulai, pekerjaan yang mungkin sudah terkirim ke upstream masuk review. Ini mencegah pengiriman ulang otomatis saat hasilnya meragukan. Debit hanya terjadi ketika status terminal, hasil, attempt, saldo dan jurnal bisa di-commit bersamaan.

## Pembayaran

API membuat ID order unik dan baris pending sebelum memanggil adaptor. Handler webhook memverifikasi token, mode, referensi, order dan nominal bruto dalam rupiah. Dalam satu transaksi, handler mengunci pembayaran, memeriksa status terminal, lalu mengkredit akun dan mencatat jurnal. UNIQUE(payment_id) dan UNIQUE(job_id) menjaga satu entri per transaksi bisnis. Saldo tersedia = balance − reserved. Saldo cadangan tidak muncul sebagai debit sampai ada jawaban sukses.

## Tiga template container

Satu image kecil `uptrail-site:1` menyajikan tiga aplikasi yang dipilih executor dengan variabel SITE_TEMPLATE dari daftar tetap. Setiap deployment mendapat container sendiri. URL publik lokal memakai pola `/sites/{id}/`. Proxy membuang cookie dan header pengguna, lalu membuat request baru ke hostname internal. Hanya query color pada template palet yang diteruskan.

| ID | Aplikasi | Rute tambahan |
|---|---|---|
| web | Web mini Go dengan identitas host container | /health |
| palette | Studio Palet. Masukkan enam digit HEX untuk mendapatkan lima warna. | /api/palette?color=E75B28 |
| clock | Waktu server pada WIB, WITA, WIT dan UTC | /api/time |

Batas tiap container adalah 32 MiB, 0,2 CPU dan 32 PID. Root filesystem read-only, tanpa capability tambahan dan tanpa host mount. Executor baru menetapkan running saat /health mengembalikan 200 dan teks ok. Pemeriksaan ulang berlangsung sekitar setiap 20 detik. Restart mengganti container sambil mempertahankan ID deployment dan URL. Stop menghapus container. Deployment tetap dapat dilihat pemilik di konsol.

## Peta kode

- [HTTP, cookie, API key dan snapshot](../backend/main.go) · [Skema](../backend/schema.sql) · [Pembayaran](../backend/payment.go)
- [Reservasi dan retry](../backend/jobs.go) · [Worker](../backend/worker.go) · [Model](../backend/models.go) · [Adaptor](../backend/provider.go)
- [Pengiriman](../backend/delivery.go) · [Penerima](../backend/inbox.go) · [Pusat pemulihan](../web/src/recovery.tsx) · [QRIS Midtrans](../backend/midtrans.go)
- [Executor dan proxy](../backend/deploy.go) · [Aplikasi template](../backend/site/templates.go) · [Compose](../compose.yaml)
- [Notifikasi](../backend/events.go) · [Penyajian aset](../backend/static.go) · [Konsol](../web/src/console.tsx) · [Studio video](../demo/README.md)
