import { useEffect, useRef, useState } from 'react'
import { ArrowDown, Check, RotateCcw, TriangleAlert } from 'lucide-react'
import type { Config } from './api'
import { LanguageSwitch, useLocale } from './locale'
import { Brand, Mode, Theme } from './brand'
import './home.css'

export default function Home({ cfg }: { cfg: Config }) {
  const { t, money } = useLocale()
  const example = useRef<HTMLHeadingElement>(null)
  const [resent, setResent] = useState(false)
  const price = money(cfg.price)
  const title = t('Container dan AI', 'Containers and AI')
  const features = [
    {
      name: t('Daftar dan masuk', 'Sign up and sign in'),
      detail: t(
        'Akun dan sesi untuk mengelola layananmu.',
        'An account and session to manage your services.',
      ),
    },
    {
      name: t('Top-up saldo rupiah', 'Top up in rupiah'),
      detail: t(
        'QRIS dengan status order dan jurnal saldo.',
        'QRIS with order status and a balance ledger.',
      ),
    },
    {
      name: t('Deploy container Docker', 'Deploy a Docker container'),
      detail: t(
        'Pilih template. URL aktif setelah health check lulus.',
        'Choose a template. Open its URL after the health check passes.',
      ),
    },
    {
      name: t('Pakai AI berbayar', 'Use paid AI'),
      detail: t(
        `Playground dan API. ${price} per jawaban sukses.`,
        `Playground and API. ${price} per successful answer.`,
      ),
    },
  ]
  useEffect(() => {
    document.title = 'Uptrail · ' + title
  }, [title])

  return (
    <div className="home">
      <header className="home-width">
        <Brand />
        <nav aria-label={t('Preferensi dan akun', 'Preferences and account')}>
          <LanguageSwitch />
          <Theme />
          <a className="text" href="#masuk">
            {t('Masuk', 'Sign in')}
          </a>
        </nav>
      </header>
      <main>
        <section className="landscape">
          <img src="/ridge.svg" alt="" width="800" height="420" fetchPriority="high" />
          <div className="home-width">
            <h1>
              {t('Deploy container.', 'Deploy containers.')}
              <span>{t('Pulihkan hasil AI.', 'Recover AI results.')}</span>
            </h1>
            <p>
              {t(
                'Buat akun, isi saldo rupiah, lalu jalankan container atau gunakan AI. Kalau konfirmasi pengiriman terputus, kirim ulang jawaban yang sudah tersimpan dengan biaya Rp0.',
                'Create an account, top up in rupiah, then run a container or call an AI model. If delivery confirmation drops, resend the saved answer for Rp0.',
              )}
            </p>
            <div className="home-actions">
              <a className="primary" href="#daftar">
                {t('Buat akun', 'Create account')}
              </a>
              <button
                type="button"
                onClick={() => {
                  example.current?.focus({ preventScroll: true })
                  example.current?.scrollIntoView({ block: 'start' })
                }}
              >
                {t('Coba simulasi', 'Try the simulation')} <ArrowDown aria-hidden />
              </button>
            </div>
          </div>
        </section>
        <div className="home-width home-checklist">
          <ul className="home-features" aria-label={t('Fitur Uptrail', 'Uptrail features')}>
            {features.map((feature) => (
              <li key={feature.name}>
                <strong>{feature.name}</strong>
                <p>{feature.detail}</p>
              </li>
            ))}
          </ul>
        </div>
        <section className="home-width example" aria-labelledby="example-title">
          <div>
            <small>{t('Simulasi pemulihan AI', 'AI recovery simulation')}</small>
            <h2 id="example-title" tabIndex={-1} ref={example}>
              {t('Dua percobaan, satu tagihan.', 'Two attempts, one charge.')}
            </h2>
            <p>
              {t(
                'Model utama gagal sebelum memproses permintaan. Model cadangan menjawab, tapi koneksi putus sebelum kotak masuk mengonfirmasi penerimaan.',
                'The primary model failed before processing the request. The backup answered, but the connection dropped before the inbox could confirm delivery.',
              )}
            </p>
            <p>
              {t(
                'Saat hasil dikirim ulang, kotak masuk mengenali ID job yang sama dan mengembalikan tanda terima semula. Debit AI tetap satu kali.',
                'On resend, the inbox recognizes the same job ID and returns its original receipt. The AI charge stays the same.',
              )}
            </p>
            <div className="home-proof-links">
              <a className="text" href="#ai/pemulihan">
                {t('Uji di konsol', 'Test in the console')}
              </a>
              <a
                className="text"
                href="https://github.com/0xfrq/uptrail/blob/main/demo/recovery/evidence.json"
              >
                {t('Lihat bukti transaksi', 'View transaction evidence')}
              </a>
            </div>
          </div>
          <div className="sample">
            <ol>
              <li>
                <TriangleAlert aria-hidden />
                {t('Model utama gagal', 'Primary model failed')}
                <code>HTTP 503</code>
              </li>
              <li>
                <Check aria-hidden />
                {t('Jawaban cadangan tersimpan', 'Backup answer saved')}
                <b>{price}</b>
              </li>
              <li>
                {resent ? <Check aria-hidden /> : <TriangleAlert aria-hidden />}
                <span role="status">
                  {resent
                    ? t('Penerimaan dikonfirmasi', 'Delivery confirmed')
                    : t('Konfirmasi terputus', 'Confirmation lost')}
                </span>
                <b>{money(0)}</b>
              </li>
            </ol>
            <div className="sample-total">
              <span>
                {t('Total biaya AI', 'Total AI cost')} <strong>{price}</strong>
              </span>
              <button className="subtle" onClick={() => setResent(!resent)}>
                <RotateCcw aria-hidden />
                {resent
                  ? t('Ulangi simulasi', 'Reset simulation')
                  : t('Kirim ulang hasil · Rp0', 'Resend result · Rp0')}
              </button>
            </div>
          </div>
        </section>
        <aside
          className="home-width home-local"
          aria-label={t('Cara mencoba demo lengkap', 'How to run the full demo')}
        >
          <div>
            <h2>{t('Coba alur lengkap', 'Run the full demo')}</h2>
            <p>
              {cfg.sandbox_auto_approve
                ? t(
                    'SumoPod Sandbox membuat checkout QRIS. Uptrail menambahkan saldo uji otomatis sehingga kamu bisa lanjut tanpa memindai QR.',
                    'SumoPod Sandbox creates the QRIS checkout. Uptrail adds test credit automatically so you can continue without scanning the QR.',
                  )
                : cfg.payment === 'sandbox'
                  ? t(
                      'Di situs ini, checkout QRIS Sandbox dan webhook uji sudah terverifikasi. Pelunasan dari gateway masih menunggu pengujian.',
                      'On this site, QRIS Sandbox checkout and test webhook delivery are verified. Gateway settlement is still pending verification.',
                    )
                  : t(
                      'Coba daftar, isi saldo, deploy, dan jalankan AI dalam satu alur.',
                      'Try sign-up, top-up, deployment, and AI in one flow.',
                    )}
            </p>
            <p>
              {t(
                'Mode demo lokal bisa dipakai tanpa kredensial eksternal dan tanpa uang sungguhan.',
                'Local demo mode requires no external credentials or real payments.',
              )}
            </p>
          </div>
          <a className="subtle" href="https://github.com/0xfrq/uptrail#jalankan-secara-lokal">
            {t('Panduan demo lokal', 'Local demo guide')}
          </a>
        </aside>
      </main>
      <footer className="home-width">
        <Mode cfg={cfg} />
        <a className="text" href="https://github.com/0xfrq/uptrail">
          GitHub
        </a>
      </footer>
    </div>
  )
}
