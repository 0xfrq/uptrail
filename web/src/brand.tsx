import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { paymentLabel, type Config } from './api'
import { useLocale } from './locale'

export function Brand() {
  return (
    <span className="brand">
      <img src="/mark.svg" alt="" width="34" height="34" />
      Uptrail
    </span>
  )
}

export function Theme() {
  const { t } = useLocale()
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  const title = dark
    ? t('Gunakan tema terang', 'Use light theme')
    : t('Gunakan tema gelap', 'Use dark theme')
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
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </button>
  )
}

export function Mode({ cfg }: { cfg: Config }) {
  const { lang, t } = useLocale()
  return (
    <span className="mode">
      {paymentLabel(cfg.payment, lang)}
      <span aria-hidden> / </span>
      {cfg.ai === 'demo' ? t('AI simulasi', 'Simulated AI') : t('AI eksternal', 'External AI')}
    </span>
  )
}
