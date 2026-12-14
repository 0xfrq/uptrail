// Only translate application messages. Keep user input, answers and receipts verbatim.
const english: Record<string, string> = {
  'Masukkan kode akses demo untuk menjalankan AI.': 'Enter your demo access code to run AI.',
  'Kode akses demo tidak valid.': 'Invalid demo access code.',
  'Koneksi ke gateway gagal sebelum permintaan dikirim.': 'Could not connect to the gateway before sending the request.',
  'Jatah AI harian habis. Coba lagi setelah tengah malam UTC.':
    'The daily AI allowance is used up. Try again after midnight UTC.',
  'Isi alasan keputusan dalam 1–400 byte.': 'Enter a decision note of 1–400 bytes.',
  'Email atau kata sandi salah.': 'Incorrect email or password.',
  'Email sudah terdaftar. Silakan masuk.': 'Email already registered. Please sign in.',
  'Gunakan email valid dan kata sandi 8–72 byte.':
    'Use a valid email and a password of 8–72 bytes.',
  'Koneksi terputus. Periksa jaringan dan coba lagi.':
    'Connection lost. Check your network and try again.',
  'Permintaan terputus. Periksa status terakhir sebelum mencoba lagi.':
    'Connection lost. Check the latest status before retrying.',
  'Server tidak mengirim data. Periksa sambungan dan coba lagi.':
    'No data received. Check your connection and try again.',
  'Permintaan gagal.': 'Request failed.',
  'Data tidak ditemukan.': 'Record not found.',
  'Data tidak ditemukan. Periksa akun dan tautan.':
    'Record not found. Check your account and link.',
  'Referensi tidak dikenal.': 'Unknown reference.',
  'Alamat aplikasi tidak sesuai PUBLIC_URL.': 'The app address does not match PUBLIC_URL.',
  'Sesi atau API key tidak sah. Silakan masuk atau periksa key.':
    'Invalid session or API key. Sign in or check your key.',
  'Periksa data yang dikirim.': 'Check the submitted data.',
  'Status telah berubah. Periksa kembali riwayat.': 'The status changed. Check the history again.',
  'Layanan belum tersedia. Coba lagi sebentar lagi.': 'Service unavailable. Try again shortly.',
  'Saldo tersedia kurang. Isi saldo dulu untuk menjalankan AI.':
    'Insufficient balance. Top up before running AI.',
  'Masukkan Rp1.000 sampai Rp10.000.000.': 'Enter an amount from Rp1,000 to Rp10,000,000.',
  'Midtrans Sandbox belum bisa dikonfirmasi. Periksa status lagi sebentar.':
    'Midtrans Sandbox has not confirmed payment. Check again shortly.',
  'Tautan belum terkonfirmasi. Periksa referensi order di sandbox sebelum membuat order baru.':
    'Link unconfirmed. Check the reference in the sandbox before creating another order.',
  'Pakai 2–31 huruf kecil, angka, atau tanda hubung. Awali dengan huruf.':
    'Use 2–31 lowercase letters, digits or hyphens. Start with a letter.',
  'Belum diperiksa': 'Not checked yet',
  'Tidak terhubung': 'Disconnected',
  'HTTP 200 · sehat': 'HTTP 200 · healthy',
  'Belum terverifikasi': 'Unverified',
  Dihentikan: 'Stopped',
  'Batas demo': 'Demo limit',
  'Empat container aktif. Hentikan salah satu lalu mulai ulang.':
    'Four containers are active. Stop one and try again.',
  'Container tidak sehat. Periksa Docker lalu mulai ulang.':
    'Container unhealthy. Check Docker and restart.',
  'Periksa Docker dan image template bersama operator, lalu mulai ulang.':
    'Ask an operator to check Docker and the template image, then restart.',
  'Pemeriksaan /health gagal. Mulai ulang untuk membuat container baru.':
    'The /health check failed. Restart to create a fresh container.',
  'Pilih model yang tersedia dan kirim 1–16 pesan teks tanpa streaming.':
    'Choose an available model and send 1–16 text messages without streaming.',
  'Idempotency-Key sudah digunakan untuk input lain.':
    'This idempotency key was used with different input.',
  'Uji 503 sebelum pengiriman ke model.': 'Simulated 503 before sending to the model.',
  'HTTP 503 sebelum pemrosesan.': 'HTTP 503 before processing.',
  'Provider menolak masukan. Periksa teks dan coba kembali.':
    'The model rejected the input. Check your text and try again.',
  'Jawaban melewati batas. Minta potongan kode yang lebih singkat.':
    'The answer exceeded the limit. Ask for a shorter code sample.',
  'Autentikasi provider ditolak. Hubungi operator.':
    'Provider authentication failed. Contact an operator.',
  'Kuota atau batas permintaan tercapai. Periksa kuota provider sebelum mencoba lagi.':
    'Quota or rate limit reached. Check the provider quota before retrying.',
  'Kedua provider tidak tersedia. Saldo sudah dilepas. Jalankan ulang saat siap.':
    'Both providers are unavailable. Funds released. Retry when ready.',
  'Hasil belum terkonfirmasi. Minta operator memeriksa job sebelum mengulang.':
    'Result unconfirmed. Ask an operator to review the job before retrying.',
  'Operator memindahkan cadangan ke job pengganti.':
    'The operator transferred the reserved funds to the replacement job.',
  'Operator mengonfirmasi kegagalan. Saldo sudah dilepas.':
    'The operator confirmed the failure and released the funds.',
  'Worker berhenti sebelum konfirmasi. Kirim ulang dengan ID yang sama.':
    'The worker stopped before confirmation. Resend with the same ID.',
  'Periksa konfigurasi penerima.': 'Check the recipient configuration.',
  'Penerima belum mengonfirmasi pengiriman.': 'The recipient has not confirmed delivery.',
  'Kotak masuk belum tersedia. Hasil tersimpan di Uptrail.':
    'The inbox is unavailable. Uptrail saved the result.',
  'Penerima mengenali ID job dan mengembalikan tanda terima yang sama.':
    'The recipient recognized the job ID and returned the same receipt.',
  'Penerima menyimpan hasil dan mengonfirmasi isinya.':
    'The recipient saved the result and confirmed the contents.',
  'Konfirmasi tidak valid. Periksa tanda terima sebelum mengirim ulang.':
    'Invalid confirmation. Check the receipt before resending.',
  'Isi kiriman berbeda. Minta operator memeriksa ID job ini.':
    'The contents differ. Ask an operator to check this job ID.',
  'Kotak masuk belum bisa dibaca. Coba periksa lagi.': 'Unable to read the inbox. Check again.',
}

export function localMessage(lang: string, value: string) {
  if (lang === 'id') return value
  if (/^HTTP \d{3} · gagal$/.test(value)) return value.replace('gagal', 'failed')
  return Object.hasOwn(english, value) ? english[value] : value
}
