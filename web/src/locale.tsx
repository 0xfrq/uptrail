import { localMessage } from './messages'
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

type Language = 'id' | 'en'
const settings = ['uptrail_lang', 'lang', 'language', 'locale', 'NEXT_LOCALE', 'i18next']

function language(value: string) {
  const code = value.toLowerCase().split(/[-_]/)[0]
  return code === 'id' || code === 'en' ? code : undefined
}

function defaultLanguage(): Language {
  try {
    const cookies = document.cookie.split(/;\s*/)
    for (const name of settings) {
      const cookie = cookies.find((value) => value.startsWith(name + '='))
      if (!cookie) continue
      const code = language(cookie.slice(name.length + 1))
      if (code) return code
    }
  } catch {
    // Some privacy settings block cookie access entirely.
  }
  for (const value of navigator.languages || [navigator.language]) {
    const code = language(value)
    if (code) return code
  }
  return 'id'
}

function locale(lang: Language, select: (next: Language) => void) {
  const tag = lang === 'en' ? 'en-US' : 'id-ID'
  const number = new Intl.NumberFormat(tag)
  const date = new Intl.DateTimeFormat(tag, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  return {
    lang,
    select,
    t: (id: string, en: string) => (lang === 'id' ? id : en),
    money: (n: number) => 'Rp' + number.format(n),
    when: (time: string) => date.format(new Date(time)),
    message: (value: string) => localMessage(lang, value),
  }
}

const Context = createContext<ReturnType<typeof locale> | null>(null)
export function useLocale() {
  const value = useContext(Context)
  if (!value) throw new Error('Missing LocaleProvider')
  return value
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(defaultLanguage)
  useLayoutEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  const value = useMemo(
    () =>
      locale(lang, (next) => {
        setLang(next)
        try {
          const secure = location.protocol === 'https:' ? '; Secure' : ''
          document.cookie =
            'uptrail_lang=' + next + '; Path=/; Max-Age=31536000; SameSite=Lax' + secure
        } catch {
          // The current tab still works without persistence.
        }
      }),
    [lang],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function LanguageSwitch() {
  const { lang, select, t } = useLocale()
  return (
    <div className="languages" role="group" aria-label={t('Bahasa', 'Language')}>
      {(['id', 'en'] as const).map((code) => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={lang === code}
          aria-label={code === 'id' ? 'ID · Bahasa Indonesia' : 'EN · English'}
          title={code === 'id' ? 'Bahasa Indonesia' : 'English'}
          onClick={() => select(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  )
}
