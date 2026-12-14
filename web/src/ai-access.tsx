import { useState } from 'react'
import { api, type Props } from './api'
import { useLocale } from './locale'

export default function AIAccess({
  access,
  busy,
  run,
}: {
  access: Props['d']['ai_access']
  busy: boolean
  run: Props['run']
}) {
  const { t } = useLocale()
  const [code, setCode] = useState('')
  if (!access) return null
  if (access.granted) {
    return (
      <p className={access.remaining ? 'notice' : 'warn'} role="status">
        {access.remaining
          ? t(
              `Job AI tersisa hari ini: ${access.remaining}.`,
              `AI jobs left today: ${access.remaining}.`,
            )
          : t(
              'Jatah AI hari ini habis. Coba lagi setelah tengah malam UTC.',
              'The daily AI allowance is used up. Try again after midnight UTC.',
            )}
      </p>
    )
  }
  return (
    <form
      className="sheet panel ai-access"
      onSubmit={(event) => {
        event.preventDefault()
        run(async () => {
          await api('ai-access', { code: code.trim() })
          setCode('')
        })
      }}
    >
      <h2>{t('Akses AI sungguhan', 'Live AI access')}</h2>
      <p>
        {t(
          'Masukkan kode demo dari pemilik Uptrail untuk menjalankan model.',
          'Enter the demo code from the Uptrail owner to run a model.',
        )}
      </p>
      <label>
        {t('Kode akses demo', 'Demo access code')}
        <input
          type="password"
          autoComplete="off"
          required
          maxLength={128}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </label>
      <button className="primary" disabled={busy}>
        {t('Aktifkan akses AI', 'Unlock live AI')}
      </button>
    </form>
  )
}
