import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { Eye, EyeOff } from 'lucide-react'
import './style.css'
import { LanguageSwitch, LocaleProvider, useLocale } from './locale'
import Home from './home'
import { api, ApiError, type Boot, type Data, type Config } from './api'
import { Brand, Theme, Mode } from './brand'

const Console = lazy(() => import('./console'))
function Auth({ cfg, login, done }: { cfg: Config; login: boolean; done: () => Promise<void> }) {
  const { t, message } = useLocale()
  const [reg, setReg] = useState(!login),
    [see, setSee] = useState(false),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false)
  const action = reg ? t('Daftar', 'Sign up') : t('Masuk', 'Sign in')
  useEffect(() => {
    document.title = action + ' · Uptrail'
  }, [action])
  return (
    <div className="access">
      <div className="gate">
        <header>
          <a href="/" aria-label={t('Beranda Uptrail', 'Uptrail home')}>
            <Brand />
          </a>
          <div className="preferences">
            <LanguageSwitch />
            <Theme />
          </div>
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
                  e instanceof ApiError
                    ? e.message
                    : 'Koneksi terputus. Periksa jaringan dan coba lagi.',
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            <h1>
              {reg
                ? t('Buat akun', 'Create an account')
                : t('Masuk ke Uptrail', 'Sign in to Uptrail')}
            </h1>
            <p>
              {reg
                ? t('Sudah punya akun?', 'Already have an account?')
                : t('Belum punya akun?', 'New to Uptrail?')}{' '}
              <button
                type="button"
                className="text"
                onClick={() => {
                  setReg(!reg)
                  setMsg('')
                  setSee(false)
                }}
              >
                {reg ? t('Masuk', 'Sign in') : t('Daftar', 'Sign up')}
              </button>
            </p>
            <label htmlFor="email">Email</label>
            <input
              name="email"
              id="email"
              type="email"
              autoComplete="email"
              placeholder={t('nama@contoh.id', 'name@example.com')}
              required
            />
            <label htmlFor="pw">{t('Kata sandi', 'Password')}</label>
            <div className="password">
              <input
                id="pw"
                name="password"
                minLength={8}
                type={see ? 'text' : 'password'}
                autoComplete={reg ? 'new-password' : 'current-password'}
                placeholder={t('Minimal 8 karakter', 'At least 8 characters')}
                required
              />
              <button
                className="icon"
                type="button"
                aria-label={
                  see
                    ? t('Sembunyikan kata sandi', 'Hide password')
                    : t('Tampilkan kata sandi', 'Show password')
                }
                onClick={() => setSee(!see)}
              >
                {see ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {msg && (
              <p className="warn" role="alert">
                {message(msg)}
              </p>
            )}
            <button className="primary wide" disabled={busy}>
              {busy ? t('Memeriksa akun…', 'Checking account…') : action}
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
            {t('Jalankan container.', 'Run containers.')}
            <br />
            {t('Uji model AI.', 'Test AI models.')}
          </h2>
          <p>
            {t(
              'Ikuti setiap permintaan dari model utama ke cadangan. Jika pengiriman terputus, kirim ulang hasil yang tersimpan tanpa biaya tambahan.',
              'Follow each request from the primary model to the backup. If delivery fails, resend the saved result at no extra cost.',
            )}
          </p>
        </div>
      </aside>
    </div>
  )
}
function Waiting({ failed = false }: { failed?: boolean }) {
  const { t } = useLocale()
  return (
    <main className="waiting">
      <Brand />
      {failed ? (
        <>
          <LanguageSwitch />
          <p role="alert">
            {t('Konsol belum terhubung ke server.', 'Unable to connect to the server.')}
          </p>
          <button className="primary" onClick={() => location.reload()}>
            {t('Coba sambungkan lagi', 'Reconnect')}
          </button>
        </>
      ) : (
        <span role="status">{t('Memuat konsol…', 'Loading console…')}</span>
      )}
    </main>
  )
}
function App() {
  const { t } = useLocale()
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
  useEffect(() => {
    if (loggedIn && (hash === '#daftar' || hash === '#masuk')) {
      history.replaceState(null, '', '#saldo')
      setHash('#saldo')
    }
  }, [loggedIn, hash])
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
  if (!boot.state && !hash) return <Home cfg={boot.config} />
  if (!boot.state)
    return (
      <>
        <Auth key={hash} cfg={boot.config} login={hash === '#masuk'} done={refresh} />
        {offline && (
          <div role="alert" className="warn">
            {t('Periksa jaringan dan muat ulang.', 'Check your connection and reload.')}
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
createRoot(document.getElementById('root')!).render(
  <LocaleProvider>
    <App />
  </LocaleProvider>,
)
