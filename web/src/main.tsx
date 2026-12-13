import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { Moon, Sun, Eye, EyeOff } from 'lucide-react'
import './style.css'
import { api, ApiError, paymentLabel, type Boot, type Data, type Config } from './api'

const Console = lazy(() => import('./console'))
export function Brand() {
  return (
    <span className="brand">
      <img src="/mark.svg" alt="" width="34" height="34" />
      Uptrail
    </span>
  )
}
export function Theme() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  const title = dark ? 'Gunakan tema terang' : 'Gunakan tema gelap'
  return (
    <button
      type="button"
      className="icon"
      aria-label={title}
      title={title}
      onClick={() => {
        const mode = dark ? 'light' : 'dark'
        document.documentElement.dataset.theme = mode
        setDark(!dark)
        try {
          localStorage.setItem('uptrail-theme', mode)
        } catch {}
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
export function Mode({ cfg }: { cfg: Config }) {
  return (
    <span className="mode">
      {paymentLabel(cfg.payment)}
      <span aria-hidden> / </span>
      {cfg.ai === 'demo' ? 'AI simulasi' : cfg.ai === 'opencode' ? 'OpenCode Go' : 'AI eksternal'}
    </span>
  )
}
function Auth({ cfg, done }: { cfg: Config; done: () => Promise<void> }) {
  const [reg, setReg] = useState(true),
    [see, setSee] = useState(false),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false)
  const action = reg ? 'Daftar' : 'Masuk'
  useEffect(() => {
    document.title = action + ' · Uptrail'
  }, [action])
  return (
    <div className="access">
      <div className="gate">
        <header>
          <Brand />
          <Theme />
        </header>
        <main>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy) return
              setBusy(true)
              setMsg('')
              const body = Object.fromEntries(new FormData(e.currentTarget))
              try {
                await api(reg ? 'register' : 'login', body)
                await done()
              } catch (e) {
                setMsg(
                  e instanceof ApiError ? e.message : 'Koneksi terputus. Periksa jaringan dan coba lagi.',
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            <h1>{reg ? 'Buat akun' : 'Masuk ke Uptrail'}</h1>
            <p>
              {reg ? 'Sudah punya akun?' : 'Belum punya akun?'}{' '}
              <button
                type="button"
                className="text"
                onClick={() => {
                  setReg(!reg)
                  setMsg('')
                  setSee(false)
                }}
              >
                {reg ? 'Masuk' : 'Daftar'}
              </button>
            </p>
            <label htmlFor="email">Email</label>
            <input
              name="email"
              id="email"
              type="email"
              autoComplete="email"
              placeholder="nama@contoh.id"
              required
            />
            <label htmlFor="pw">Kata sandi</label>
            <div className="password">
              <input
                id="pw"
                name="password"
                minLength={8}
                type={see ? 'text' : 'password'}
                autoComplete={reg ? 'new-password' : 'current-password'}
                placeholder="Minimal 8 karakter"
                required
              />
              <button
                className="icon"
                type="button"
                aria-label={see ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                onClick={() => setSee(!see)}
              >
                {see ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {msg && (
              <p className="warn" role="alert">
                {msg}
              </p>
            )}
            <button className="primary wide" disabled={busy}>
              {busy ? 'Memeriksa akun…' : action}
            </button>
          </form>
        </main>
        <footer>
          <Mode cfg={cfg} />
        </footer>
      </div>
      <aside className="cover">
        <img src="/ridge.svg" width="800" height="420" alt="" fetchPriority="high" />
        <div>
          <h2>
            Jalankan container.
            <br />
            Uji model AI.
          </h2>
          <p>
            Ikuti setiap permintaan dari model utama ke cadangan. Jika pengiriman terputus, kirim ulang
            hasil yang tersimpan tanpa biaya tambahan.
          </p>
        </div>
      </aside>
    </div>
  )
}
function Waiting({ failed = false }: { failed?: boolean }) {
  return (
    <main className="waiting">
      <Brand />
      {failed ? (
        <>
          <p role="alert">Konsol belum terhubung ke server.</p>
          <button className="primary" onClick={() => location.reload()}>
            Coba sambungkan lagi
          </button>
        </>
      ) : (
        <span role="status">Memuat konsol…</span>
      )}
    </main>
  )
}
function App() {
  const [boot, setBoot] = useState<Boot | null>(),
    [hash, setHash] = useState(location.hash),
    [offline, setOffline] = useState(false)
  const request = useRef(0)
  const clearSession = useCallback(() => {
    ++request.current
    setBoot((old) => old && { ...old, state: null })
    setOffline(false)
  }, [])
  const loggedIn = !!boot?.state
  const refresh = useCallback(async () => {
    const n = ++request.current
    try {
      const state = await api<Data>('state')
      if (n === request.current) {
        setBoot((old) => old && { ...old, state })
        setOffline(false)
      }
    } catch (e) {
      if (n !== request.current) return
      if (e instanceof ApiError && e.status === 401) clearSession()
      else setOffline(true)
    }
  }, [clearSession])
  useEffect(() => {
    window.uptrailBoot.then(setBoot)
    function change() {
      setHash(location.hash)
      if (!location.hash.startsWith('#ai/job_')) window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    if (!loggedIn) return
    let stream: EventSource | undefined,
      timer: number | undefined,
      pending: number | undefined,
      retry: number | undefined
    function open() {
      stream?.close()
      window.clearInterval(timer)
      window.clearTimeout(pending)
      window.clearTimeout(retry)
      if (document.hidden) return
      stream = new EventSource('/api/events')
      stream.onmessage = () => {
        window.clearTimeout(pending)
        pending = window.setTimeout(refresh, 70)
      }
      stream.addEventListener('ready', () => {
        window.clearInterval(timer)
        void refresh()
      })
      stream.onerror = () => {
        if (stream?.readyState === EventSource.CLOSED) retry = window.setTimeout(open, 10000)
        window.clearInterval(timer)
        timer = window.setInterval(refresh, 4500)
        void refresh()
      }
    }
    open()
    document.addEventListener('visibilitychange', open)
    return () => {
      document.removeEventListener('visibilitychange', open)
      window.clearInterval(timer)
      window.clearTimeout(pending)
      window.clearTimeout(retry)
      stream?.close()
    }
  }, [loggedIn, refresh])
  if (!boot) return <Waiting failed={boot === null} />
  if (!boot.state)
    return (
      <>
        <Auth cfg={boot.config} done={refresh} />
        {offline && (
          <div role="alert" className="warn">
            Periksa jaringan dan muat ulang.
          </div>
        )}
      </>
    )
  return (
    <Suspense fallback={<Waiting />}>
      <Console
        cfg={boot.config}
        d={boot.state}
        hash={hash}
        refresh={refresh}
        offline={offline}
        clearSession={clearSession}
      />
    </Suspense>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
