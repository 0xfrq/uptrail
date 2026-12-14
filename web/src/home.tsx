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
                'Jalankan aplikasi dari template Docker dan akses model AI lewat API. Saat koneksi putus, kirim ulang jawaban yang tersimpan tanpa biaya tambahan.',
                'Launch an app from a Docker template and call AI models through an API. If the connection drops, resend the saved answer at no extra cost.',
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
            <a className="text" href="#ai/pemulihan">
              {t('Uji di konsol', 'Test in the console')}
            </a>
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
