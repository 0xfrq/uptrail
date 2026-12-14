import { useEffect, useState } from 'react'
import { api, ApiError } from './api'
import { useLocale } from './locale'
import { Badge } from './shared'

type Action = 'confirm_failed' | 'retry'
type Queue = {
  total: number
  jobs: {
    id: string
    model: string
    price: number
    reason: string
    updated_at: string
    can_retry: boolean
    attempts: {
      step: number
      provider: string
      status: string
      reason: string
      updated_at: string
    }[]
  }[]
  recent: {
    job_id: string
    action: Action
    note: string
    replacement: string | null
    created_at: string
  }[]
}

export default function Operator() {
  const { t, money, when, message } = useLocale()
  const [queue, setQueue] = useState<Queue>()
  const [version, reload] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [decision, decide] = useState<{ id: string; action: Action }>()
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ confirmed?: Action; error?: string }>()
  useEffect(() => {
    let active = true
    api<Queue>('operator/reviews')
      .then((data) => {
        if (active) setQueue(data)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [version])

  function refresh() {
    setLoadError(false)
    reload((value) => value + 1)
  }
  const actionName = (action: Action) =>
    action === 'retry'
      ? t('Buat job pengganti', 'Create replacement job')
      : t('Konfirmasi gagal', 'Confirm failure')
  return (
    <div className="listing operator">
      <div className="between">
        <a className="text" href="#ai/pemulihan">
          {t('Kembali ke Pemulihan AI', 'Back to AI Recovery')}
        </a>
        <button className="subtle" onClick={refresh} disabled={saving}>
          {t('Muat ulang antrean', 'Refresh queue')}
        </button>
      </div>
      {loadError && (
        <p className="warn" role="alert">
          {t(
            'Antrean belum bisa dibaca. Muat ulang untuk mencoba lagi.',
            'Unable to load the queue. Refresh to try again.',
          )}
        </p>
      )}
      {!queue && !loadError && <p role="status">{t('Memuat antrean…', 'Loading queue…')}</p>}
      {feedback?.error && (
        <p className="warn" role="alert">
          {message(feedback.error)}
        </p>
      )}
      {feedback?.confirmed && (
        <p className="notice" role="status">
          {feedback.confirmed === 'retry'
            ? t(
                'Job pengganti masuk antrean. Cadangan saldo dipindahkan.',
                'Replacement queued. The reserved balance moved to the new job.',
              )
            : t(
                'Kegagalan dikonfirmasi. Cadangan saldo dilepas.',
                'Failure confirmed. Reserved balance released.',
              )}
        </p>
      )}
      {queue && (
        <>
          <section>
            <div className="between">
              <h2>{t('Perlu diperiksa', 'Needs review')}</h2>
              <small>{t(`Total ${queue.total} job`, `Total jobs: ${queue.total}`)}</small>
            </div>
            {queue.jobs.length === 0 && (
              <p className="empty">
                {t('Belum ada hasil yang perlu diperiksa.', 'No jobs need review.')}
              </p>
            )}
            {queue.total > queue.jobs.length && (
              <p>{t('Menampilkan 25 job tertua.', 'Showing the 25 oldest jobs.')}</p>
            )}
            {queue.jobs.map((job) => (
              <article key={job.id}>
                <div className="between">
                  <h3>
                    <code>{job.id}</code>
                  </h3>
                  <strong>
                    {t('Ditahan', 'Reserved')} {money(job.price)}
                  </strong>
                </div>
                <small>
                  {job.model} · {when(job.updated_at)}
                </small>
                <p>{message(job.reason)}</p>
                <ol className="operator-timeline">
                  {job.attempts.map((item) => (
                    <li key={item.step}>
                      <div className="between">
                        <b>{item.provider}</b>
                        <Badge s={item.status} />
                      </div>
                      <small>{when(item.updated_at)}</small>
                      {item.reason && item.reason !== job.reason && <p>{message(item.reason)}</p>}
                    </li>
                  ))}
                </ol>
                {decision?.id === job.id ? (
                  <form
                    className="panel sheet"
                    onSubmit={async (event) => {
                      event.preventDefault()
                      setFeedback(undefined)
                      setSaving(true)
                      try {
                        await api('operator/reviews/' + job.id, {
                          action: decision.action,
                          note: note.trim(),
                        })
                        setFeedback({ confirmed: decision.action })
                        decide(undefined)
                        refresh()
                      } catch (error) {
                        setFeedback({
                          error:
                            error instanceof ApiError
                              ? error.message
                              : 'Permintaan terputus. Periksa status terakhir sebelum mencoba lagi.',
                        })
                        if (error instanceof ApiError && error.status === 409) refresh()
                      } finally {
                        setSaving(false)
                      }
                    }}
                  >
                    <h3>{actionName(decision.action)}</h3>
                    <p>
                      {decision.action === 'retry'
                        ? t(
                            'Percobaan baru dapat memakai kuota tambahan. Cadangan saldo pindah ke job pengganti.',
                            'A new attempt can consume additional provider quota. The reserved balance moves to the replacement.',
                          )
                        : t(
                            'Gunakan jika pemeriksaan upstream memastikan permintaan gagal. Cadangan saldo akan dilepas.',
                            'Use this after you verify the upstream request failed. The reserved balance will be released.',
                          )}
                    </p>
                    <label>
                      {t('Catatan pemeriksaan', 'Review note')}
                      <textarea
                        rows={3}
                        maxLength={400}
                        required
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                    </label>
                    <div className="actions">
                      <button className="primary" disabled={saving}>
                        {t('Simpan keputusan', 'Save decision')}
                      </button>
                      <button
                        type="button"
                        className="text"
                        disabled={saving}
                        onClick={() => decide(undefined)}
                      >
                        {t('Batal', 'Cancel')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="actions">
                    {(['confirm_failed', 'retry'] as const).map((action) => (
                      <button
                        key={action}
                        className="subtle"
                        disabled={saving || (action === 'retry' && !job.can_retry)}
                        onClick={() => {
                          setNote('')
                          setFeedback(undefined)
                          decide({ id: job.id, action })
                        }}
                      >
                        {actionName(action)}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </section>
          <section className="history">
            <h2>{t('Keputusan terbaru', 'Recent decisions')}</h2>
            {queue.recent.length === 0 && (
              <p className="empty">
                {t('Belum ada keputusan tercatat.', 'No decisions recorded yet.')}
              </p>
            )}
            {queue.recent.map((item) => (
              <div key={item.job_id} className="item">
                <div className="grow">
                  <b>{actionName(item.action)}</b>
                  <small>
                    {item.job_id} · {when(item.created_at)}
                  </small>
                  <p>{item.note}</p>
                  {item.replacement && (
                    <small>
                      {t('Pengganti', 'Replacement')} {item.replacement}
                    </small>
                  )}
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  )
}
