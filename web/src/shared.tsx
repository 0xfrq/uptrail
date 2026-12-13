import React, { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { api } from './api'
export const labels: Record<string, string> = {
  pending: 'Menunggu',
  completed: 'Berhasil',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
  queued: 'Dalam antrean',
  deploying: 'Menyiapkan',
  running: 'Berjalan',
  stopped: 'Dihentikan',
  processing: 'Memproses',
  succeeded: 'Berhasil',
  review: 'Perlu diperiksa',
  replaced: 'Dijalankan ulang',
  unconfirmed: 'Belum dikonfirmasi',
  delivered: 'Terkonfirmasi',
  blocked: 'Tertunda',
  sending: 'Mengirim',
}
export function Badge({ s }: { s: string }) {
  return <span className={'badge ' + s}>{labels[s] || s}</span>
}
export function CopyBtn({ value, label }: { value: string; label: string }) {
  const [ok, set] = useState(false)
  return (
    <button
      type="button"
      className="icon"
      title={ok ? 'Tersalin' : label}
      aria-label={ok ? 'Tersalin' : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set(true)
          setTimeout(() => set(false), 1600)
        } catch {
          window.prompt('Salin teks berikut', value)
        }
      }}
    >
      {ok ? <Check /> : <Copy />}
    </button>
  )
}
export function useDetail<T extends { id: string }>(
  path: string,
  id: string | undefined,
  current: T | undefined,
  revision?: unknown,
) {
  const [item, setItem] = useState<T>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    if (id && !current) {
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
        setError('Referensi tidak dikenal.')
        return
      }
      api<T>(path + '/' + id)
        .then((x) => {
          if (active) setItem(x)
        })
        .catch(() => {
          if (active) setError('Data tidak ditemukan. Periksa akun dan tautan.')
        })
    }
    return () => {
      active = false
    }
  }, [path, id, current, revision])
  return [current || (item?.id === id ? item : undefined), error] as const
}
