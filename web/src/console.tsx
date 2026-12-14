import React, { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { Wallet, Server, Terminal, RefreshCcw, LogOut, X } from 'lucide-react'
import { Brand, Theme, Mode } from './brand'
import { api, ApiError, type Config, type Data } from './api'
import Saldo from './saldo'
import Deployments from './deployments'
import Playground from './playground'
import './console.css'
import { LanguageSwitch, useLocale } from './locale'

const Recovery = lazy(() => import('./recovery'))
const Operator = lazy(() => import('./operator'))
type AppProps = {
  d: Data
  cfg: Config
  hash: string
  offline: boolean
  refresh: () => Promise<void>
  clearSession: () => void
}
export default function Console({ d, cfg, hash, refresh, offline, clearSession }: AppProps) {
  const { t, message } = useLocale()
  const pages = [
    ['saldo', t('Saldo', 'Balance'), Wallet],
    ['deployments', 'Deployments', Server],
    ['ai', 'AI Playground', Terminal],
    ['ai/pemulihan', t('Pemulihan AI', 'AI Recovery'), RefreshCcw],
  ] as const
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  const titleRef = useRef<HTMLHeadingElement>(null)
  const path = hash.slice(1).split('/')
  const recovering = path[0] === 'ai' && path[1] === 'pemulihan'
  const operating = path[0] === 'operator' && d.operator
  const route = recovering || operating ? 'ai/pemulihan' : path[0]
  const [slug, title] = pages.find((p) => p[0] === route) || pages[0]
  const heading = operating
    ? t('Antrean operator', 'Operator queue')
    : recovering
      ? t('Pusat pemulihan', 'Recovery center')
      : path[0] === 'bayar'
        ? t('Detail pembayaran', 'Payment details')
        : title
  useEffect(() => {
    setMsg('')
  }, [hash])
  useEffect(() => {
    document.title = heading + ' · Uptrail'
    if (document.activeElement?.closest('nav')) titleRef.current?.focus({ preventScroll: true })
  }, [heading])
  async function run(fn: () => Promise<unknown>, reload = true) {
    if (busy) return
    setBusy(true)
    setMsg('')
    try {
      await fn()
    } catch (e) {
      setMsg(
        e instanceof ApiError
          ? e.message
          : 'Permintaan terputus. Periksa status terakhir sebelum mencoba lagi.',
      )
    } finally {
      if (reload) await refresh()
      setBusy(false)
    }
  }
  const props = { cfg, d, busy, run, path }
  return (
    <div className="workspace">
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          titleRef.current?.focus()
        }}
      >
        {t('Lewati navigasi', 'Skip navigation')}
      </a>
      <header className="rail">
        <div className="brandrow">
          <Brand />
          <Theme />
        </div>
        <nav aria-label={t('Konsol', 'Console')}>
          {pages.map(([id, name, Icon]) => (
            <a
              key={id}
              href={'#' + id}
              aria-current={id === slug ? (operating ? 'location' : 'page') : undefined}
            >
              <Icon />
              {name}
            </a>
          ))}
        </nav>
        <LanguageSwitch />
        <div className="account">
          <span title={d.email}>{d.email}</span>
          <button
            className="icon"
            disabled={busy}
            title={t('Keluar', 'Sign out')}
            aria-label={t('Keluar', 'Sign out')}
            onClick={() =>
              run(async () => {
                await api('logout', {})
                clearSession()
                location.hash = ''
              }, false)
            }
          >
            <LogOut />
          </button>
        </div>
      </header>
      <div className="desk">
        <main id="content">
          <div className="titlebar">
            <h1 tabIndex={-1} ref={titleRef}>
              {heading}
            </h1>
            <Mode cfg={cfg} />
          </div>
          {offline && (
            <div className="warn" role="alert">
              {t(
                'Koneksi terputus. Menampilkan data terakhir.',
                'Connection lost. Showing the latest saved data.',
              )}{' '}
              <button className="text" onClick={refresh}>
                {t('Muat ulang', 'Reload')}
              </button>
            </div>
          )}
          {msg && (
            <div role="alert" className="warn between">
              {message(msg)}
              <button
                className="icon"
                aria-label={t('Tutup pesan', 'Dismiss message')}
                onClick={() => setMsg('')}
              >
                <X />
              </button>
            </div>
          )}
          {operating ? (
            <Suspense fallback={<p role="status">{t('Memuat antrean…', 'Loading queue…')}</p>}>
              <Operator />
            </Suspense>
          ) : slug === 'saldo' ? (
            <Saldo {...props} />
          ) : recovering ? (
            <Suspense
              fallback={<p role="status">{t('Memuat pengiriman…', 'Loading deliveries…')}</p>}
            >
              <Recovery {...props} />
            </Suspense>
          ) : slug === 'ai' ? (
            <Playground {...props} />
          ) : (
            <Deployments {...props} />
          )}
        </main>
        <footer className="summary">
          <span>{d.email}</span>
        </footer>
      </div>
    </div>
  )
}
