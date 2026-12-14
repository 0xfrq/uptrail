import React, { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { Wallet, Server, Terminal, RefreshCcw, LogOut, X } from 'lucide-react'
import { Brand, Theme, Mode } from './main'
import { api, ApiError, type Config, type Data } from './api'
import Saldo from './saldo'
import Deployments from './deployments'
import Playground from './playground'
import './console.css'

const Recovery = lazy(() => import('./recovery'))
const pages = [
  ['saldo', 'Saldo', Wallet],
  ['deployments', 'Deployments', Server],
  ['ai', 'AI Playground', Terminal],
  ['ai/pemulihan', 'Pemulihan AI', RefreshCcw],
] as const
type AppProps = {
  d: Data
  cfg: Config
  hash: string
  offline: boolean
  refresh: () => Promise<void>
  clearSession: () => void
}
export default function Console({ d, cfg, hash, refresh, offline, clearSession }: AppProps) {
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  const titleRef = useRef<HTMLHeadingElement>(null)
  const path = hash.slice(1).split('/')
  const recovering = path[0] === 'ai' && path[1] === 'pemulihan'
  const route = recovering ? 'ai/pemulihan' : path[0]
  const [slug, title] = pages.find((p) => p[0] === route) || pages[0]
  const heading = recovering ? 'Pusat pemulihan' : path[0] === 'bayar' ? 'Detail pembayaran' : title
  useEffect(() => {
    setMsg('')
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
        Lewati navigasi
      </a>
      <header className="rail">
        <div className="brandrow">
          <Brand />
          <Theme />
        </div>
        <nav aria-label="Konsol">
          {pages.map(([id, name, Icon]) => (
            <a key={id} href={'#' + id} aria-current={id === slug ? 'page' : undefined}>
              <Icon />
              {name}
            </a>
          ))}
        </nav>
        <div className="account">
          <span title={d.email}>{d.email}</span>
          <button
            className="icon"
            disabled={busy}
            title="Keluar"
            aria-label="Keluar"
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
              Koneksi terputus. Menampilkan data terakhir.{' '}
              <button className="text" onClick={refresh}>
                Muat ulang
              </button>
            </div>
          )}
          {msg && (
            <div role="alert" className="warn between">
              {msg}
              <button className="icon" aria-label="Tutup pesan" onClick={() => setMsg('')}>
                <X />
              </button>
            </div>
          )}
          {slug === 'saldo' ? (
            <Saldo {...props} />
          ) : recovering ? (
            <Suspense fallback={<p role="status">Memuat pengiriman…</p>}>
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
