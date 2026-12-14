# Studio video Uptrail

## Klip pemulihan 30 detik

[Lihat klip](recovery.mp4) dan [bukti yang diunduh dari aplikasi](recovery/evidence.json). Pada contoh ini, jalur utama mendapat simulasi 503 sebelum mengirim permintaan dan model cadangan memberikan jawaban asli. Penerima menutup koneksi setelah commit. Chrome memuat ulang halaman lalu meminta pengiriman ulang. Perbandingan ID tanda terima, percobaan AI dan jurnal harus lolos sebelum berkas bukti disimpan.

Setelah menjalankan `npm --prefix demo ci`, jalankan `node demo/recovery.mjs --render` dari root untuk merender ulang materi yang tersedia. Perintah memakai Node, Skia dan FFmpeg. Enam adegan masing-masing berdurasi lima detik. Sorotan mengambil posisi elemen dari Chrome. Waktu tayang disusun untuk membaca bukti dan tidak mengukur latensi.

Untuk merekam ulang, pasang dependensi web, siapkan Chrome dan instans dengan pembayaran demo, lalu jalankan `node demo/recovery.mjs --capture --render`. Perintah menimpa materi di `demo/recovery/` dan klip. Mode demo memakai jawaban lokal. Mode `coding` memakai satu permintaan coding ke model cadangan.

## Tur awal 90 detik

Rekaman Uptrail memakai instans uji terpisah. Atur `PUBLIC_URL` untuk merekam dari alamat selain `http://localhost:8787`. Koordinat sorotan dan kursor diambil dari elemen yang diklik di Chrome.

[MP4 final](demo.mp4)

Tur 90 detik dibangun dari awal dengan Node, Three.js, Skia dan FFmpeg. Chrome merekam keadaan aplikasi saat tugas nyata dijalankan. Kamera, ilustrasi 3D, penunjuk, animasi teks dan musik dibuat secara programatis. Beberapa jeda saat menunggu request dipadatkan. Video berisi teks Indonesia dan musik instrumental, tanpa narasi suara.

| Berkas | Fungsi |
|---|---|
| capture.mjs | Menjalankan Chrome dengan Playwright, menguji demo dan merekam tampilan serta koordinat klik. Menutupi API key sebelum capture dan mencabutnya sesudah tes. |
| shots/ | Bahan render dengan akun uji. Tidak memerlukan token atau layanan aktif saat dirender ulang. |
| stack.mjs | Kamera perspektif dan geometri Three.js yang diproyeksikan ke kanvas. |
| render.mjs | Urutan adegan, transisi, tipografi, klik, angka saldo dan encoding. |
| music.mjs | Sintesis musik instrumental orisinal 96 BPM, melodi, perkusi dan efek antarmuka. |

Dari root proyek, siapkan Node 24 dan FFmpeg pada PATH. Gunakan perintah berikut untuk merender ulang dari bahan yang disertakan. Output menimpa demo/demo.mp4 dan demo/poster.jpg.

```sh
npm --prefix demo ci
node demo/render.mjs --preview
node demo/render.mjs
```

Opsi `--nvenc` pada perintah terakhir memakai GPU NVIDIA. Versi CPU menggunakan libx264 dua thread. Frame diproses berurutan tanpa menyimpan ribuan gambar perantara.

Untuk merekam ulang UI, instal dependensi web dan sediakan Chrome. Mulai Uptrail pada localhost:8787 dengan `AI_MODE=coding` dan `PAYMENT_MODE=demo`. Jalankan `node demo/capture.mjs` sebelum render. Tindakan ini menggunakan kuota langganan untuk dua jawaban coding, membuat akun uji dan menimpa bahan di shots. Periksa komposisi dan posisi target di demo/work sesudah preview karena isi respons nyata bisa berubah. MP4 bisa diputar langsung dari disk.
