import React, { useEffect, useRef, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api, promptMessages, type Job, type Props } from './api'
import { useLocale } from './locale'
import AIAccess from './ai-access'
import { Badge, CopyBtn, useDetail } from './shared'

const ideas = [
  [
    'Go',
    'Tulis handler Go untuk GET /health yang mengembalikan HTTP 200 dan teks ok. Hanya fungsi, maksimal 5 baris.',
    'Write a Go handler for GET /health that returns HTTP 200 and the text ok. Only the function, up to 5 lines.',
  ],
  [
    'SQL',
    'Hitung deployment aktif per akun di PostgreSQL dari tabel deployments(owner, status). Aktif berarti running. Hanya SQL, maksimal 5 baris.',
    'Count running deployments per account in PostgreSQL using deployments(owner, status). Only SQL, up to 5 lines.',
  ],
  [
    'Docker',
    'Tulis Dockerfile multi-stage sederhana untuk aplikasi Go di port 8080.',
    'Write a simple multi-stage Dockerfile for a Go app on port 8080.',
  ],
]
const reasons: Record<string, [string, string]> = {
  temporary: ['Gangguan sementara', 'Temporary failure'],
  authentication: ['Masalah autentikasi', 'Authentication issue'],
  rate_limit: ['Batas penggunaan', 'Usage limit'],
  unconfirmed: ['Hasil belum terkonfirmasi', 'Unconfirmed result'],
  invalid_input: ['Masukan tidak valid', 'Invalid input'],
  length: ['Respons terlalu panjang', 'Response too long'],
}
function Keys({ d, run, busy }: Props) {
  const { t, money, when } = useLocale()
  const [open, setOpen] = useState(false),
    [secret, setSecret] = useState('')
  function close() {
    setOpen(false)
    setSecret('')
  }
  return (
    <section
      className="keybox"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) close()
      }}
    >
      <div className="between">
        <span>
          {t('Saldo tersedia', 'Available balance')} <b>{money(d.available)}</b>
        </span>
        <div className="actions">
          <a className="text" href="#ai/pemulihan">
            {d.recovery.attention
              ? t('Periksa pengiriman', 'Review deliveries') + ' (' + d.recovery.attention + ')'
              : t('Uji pemulihan hasil AI', 'Test AI recovery')}
          </a>
          <button
            className="subtle"
            disabled={busy}
            aria-expanded={open}
            onClick={() => (open ? close() : setOpen(true))}
          >
            <KeyRound />
            {open ? t('Tutup API key', 'Close API keys') : t('Kelola API key', 'Manage API keys')}
          </button>
        </div>
      </div>
      {open && (
        <div className="keys sheet panel">
          <h2>API key</h2>
          <p>
            {t('Gunakan sebagai Bearer token di', 'Use as a Bearer token for')}{' '}
            <code>/v1/chat/completions</code>.{' '}
            {t('Setiap permintaan memakai saldo akun ini.', 'Requests use this account’s balance.')}
          </p>
          {secret ? (
            <div className="notice">
              <b>
                {t(
                  'Simpan sekarang. Key hanya muncul sekali.',
                  'Save this key now. It will only appear once.',
                )}
              </b>
              <div className="row">
                <code>{secret}</code>
                <CopyBtn label={t('Salin API key', 'Copy API key')} value={secret} />
              </div>
              <button className="subtle" onClick={() => setSecret('')}>
                {t('Sudah disimpan', 'I saved it')}
              </button>
            </div>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => setSecret((await api<{ key: string }>('keys', {})).key))
              }
            >
              {t('Buat API key', 'Create API key')}
            </button>
          )}
          {d.keys.map((k) => (
            <div key={k.id} className="between key">
              <div>
                <code>{k.prefix}…</code>
                <small>{when(k.created_at)}</small>
              </div>
              {k.revoked_at ? (
                <small>
                  {t('Dicabut', 'Revoked')} {when(k.revoked_at)}
                </small>
              ) : (
                <button
                  className="subtle danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          `Cabut akses ${k.prefix}…? Aplikasi yang memakai key ini akan kehilangan akses.`,
                          `Revoke ${k.prefix}…? Apps using this key will lose access.`,
                        ),
                      )
                    )
                      run(() => api('keys/' + k.id, undefined, 'DELETE'))
                  }}
                >
                  {t('Cabut', 'Revoke')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
function Answer({ text }: { text: string }) {
  const { t } = useLocale()
  return (
    <div className="answer">
      {text.split(/\x60\x60\x60/).map((part, i) => {
        if (i % 2 === 0) return <span key={i}>{part}</span>
        const code = part.replace(/^[\w.+-]*\r?\n/, '').trimEnd()
        return (
          <div className="snippet" key={i}>
            <CopyBtn label={t('Salin kode', 'Copy code')} value={code} />
            <pre>{code}</pre>
          </div>
        )
      })}
    </div>
  )
}
export default function Playground(props: Props) {
  const { t, lang, money, when, message } = useLocale()
  const { d, cfg, run, busy, path } = props
  const live = cfg.ai === 'coding'
  const [model, setModel] = useState(cfg.model),
    [inbox, setInbox] = useState(false),
    [scenario, setScenario] = useState('normal'),
    [draft, setPrompt] = useState<string>(),
    [idea, setIdea] = useState(0)
  const prompt =
    draft ??
    (live
      ? t(ideas[idea][1], ideas[idea][2])
      : t(
          'Apa itu cloud? Jelaskan dengan contoh sederhana.',
          'What is cloud computing? Give a simple example.',
        ))
  const [j, error] = useDetail(
    'jobs',
    path[1],
    path[1] ? d.jobs.find((x) => x.id === path[1]) : d.jobs[0],
    d.recovery,
  )
  const previous = useRef({ payload: '', key: '' })
  const response = useRef<HTMLElement>(null)
  const [inputError, invalid] = useState(false)
  useEffect(() => {
    if (path[1])
      response.current?.scrollIntoView({
        block: matchMedia('(max-width:780px)').matches ? 'start' : 'nearest',
      })
  }, [path[1]])
  function selectJob(job: Job) {
    location.hash = 'ai/' + job.id
  }
  const pending = j?.status === 'queued' || j?.status === 'processing'
  const allowed = !d.ai_access || (d.ai_access.granted && d.ai_access.remaining > 0)
  return (
    <>
      <Keys {...props} />
      <AIAccess access={d.ai_access} busy={busy} run={run} />
      <div className="split">
        <form
          className="panel sheet"
          onSubmit={(e) => {
            e.preventDefault()
            if (!allowed) return
            const text = prompt.trim()
            if (!text || new TextEncoder().encode(text).length > 4000) {
              invalid(true)
              return
            }
            run(async () => {
              const source = location.hash
              const body = {
                model,
                scenario,
                messages: promptMessages(text, lang),
                delivery: inbox ? 'inbox' : '',
              }
              const payload = JSON.stringify(body)
              if (previous.current.payload !== payload)
                previous.current = { payload, key: crypto.randomUUID() }
              const result = await api<Job>('jobs', body, 'POST', {
                'Idempotency-Key': previous.current.key,
              })
              previous.current.payload = ''
              if (location.hash === source) selectJob(result)
            })
          }}
        >
          <h2>{live ? t('Asisten coding', 'Coding assistant') : t('Pesan baru', 'New message')}</h2>
          {live ? (
            <label>
              {t('Model AI', 'AI model')}
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {cfg.models.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.id === 'trail-text' ? t(x.name, 'Automatic') : x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <small>Model {model}</small>
          )}
          <label>
            {t('Pesan', 'Message')}
            <textarea
              required
              rows={4}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value)
                invalid(false)
              }}
            />
          </label>
          {inputError && (
            <p className="warn" role="alert">
              {t('Tulis pesan antara 1 dan 4.000 byte.', 'Enter a message of 1 to 4,000 bytes.')}
            </p>
          )}
          {live && (
            <div className="ideas row">
              {t('Contoh', 'Examples')}{' '}
              {ideas.map(([name], index) => (
                <button
                  type="button"
                  className="text"
                  key={name}
                  onClick={() => {
                    setIdea(index)
                    setPrompt(undefined)
                    invalid(false)
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {cfg.ai !== 'openai' && (
            <label>
              {t('Jalur permintaan', 'Request route')}
              <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
                <option value="normal">Normal</option>
                <option value="fallback">
                  {t('Uji 503 pada jalur utama', 'Simulate primary 503')}
                </option>
                <option value="fail">
                  {t('Uji kedua jalur gagal', 'Simulate both routes failing')}
                </option>
                <option value="timeout">
                  {t('Uji hasil belum pasti', 'Simulate an uncertain result')}
                </option>
              </select>
            </label>
          )}
          <small>
            {scenario === 'timeout'
              ? t(
                  'Simulasi timeout. Saldo ditahan sampai operator memeriksa job.',
                  'Simulated timeout. Funds stay reserved until an operator reviews the job.',
                )
              : scenario === 'fail'
                ? t(
                    'Dua kegagalan simulasi. Cadangan saldo akan dilepas.',
                    'Two simulated failures. Reserved funds will be released.',
                  )
                : scenario === 'fallback'
                  ? live
                    ? t(
                        '503 simulasi. Model cadangan menerima pesan sungguhan.',
                        'Simulated 503. The backup model receives a real request.',
                      )
                    : t('503 simulasi. Banyu akan menjawab.', 'Simulated 503. Banyu will respond.')
                  : live
                    ? t(
                        'Model eksternal memproses pesan ini. Gunakan untuk tugas pemrograman.',
                        'An external model processes this message. Use it for programming tasks.',
                      )
                    : cfg.ai === 'demo'
                      ? t(
                          'Jawaban dan biaya memakai simulasi lokal.',
                          'Responses and charges are simulated locally.',
                        )
                      : t(
                          'Pesan dikirim ke provider eksternal.',
                          'An external provider receives this message.',
                        )}
          </small>
          <label className="check">
            <input type="checkbox" checked={inbox} onChange={(e) => setInbox(e.target.checked)} />
            {t('Kirim hasil ke kotak masuk Uptrail', 'Send the result to the Uptrail inbox')}
          </label>
          {d.available < cfg.price ? (
            <a className="primary wide" href="#saldo">
              {t('Isi saldo untuk mengirim', 'Top up to send')} · {money(cfg.price)}
            </a>
          ) : (
            <button className="primary wide" disabled={busy || !allowed}>
              {busy ? t('Mengirim…', 'Sending…') : t('Kirim', 'Send') + ' · ' + money(cfg.price)}
            </button>
          )}
          <small className="center">
            {t('Biaya hanya untuk respons sukses.', 'Only successful responses are charged.')}
          </small>
        </form>
        <section ref={response} className="response listing">
          <div className="between">
            <h2>{t('Hasil', 'Result')}</h2>
            <span role="status">{j && <Badge s={j.status} />}</span>
          </div>
          {!j ? (
            <div className="empty" role="status">
              {path[1] ? (
                error || t('Memuat job…', 'Loading job…')
              ) : (
                <>
                  <b>{t('Belum ada respons', 'No responses yet')}</b>
                  <p>
                    {t(
                      'Kirim pesan untuk melihat jawaban, percobaan provider, dan biaya akhir.',
                      'Send a message to see the response, provider attempts, and final cost.',
                    )}
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="job">
                <small>
                  {j.model} · {when(j.updated_at)}
                </small>
                <p className="question">{j.messages.at(-1)?.content}</p>
                {pending && (
                  <p role="status">
                    {t(
                      'Menunggu jawaban. Kamu bisa kembali ke halaman ini nanti.',
                      'Waiting for a response. You can return to this page later.',
                    )}
                  </p>
                )}
                {j.reason && <p className="warn">{message(j.reason)}</p>}
                {j.result && (
                  <>
                    <div className="between">
                      <b>
                        {j.provider} ·{' '}
                        {j.mode === 'demo'
                          ? t('Simulasi', 'Simulated')
                          : t('Eksternal', 'External')}
                      </b>
                      <CopyBtn label={t('Salin jawaban', 'Copy answer')} value={j.result} />
                    </div>
                    <Answer text={j.result} />
                  </>
                )}
                <div className="between charge">
                  <b>
                    {pending || j.status === 'review'
                      ? t('Dicadangkan', 'Reserved')
                      : t('Biaya akhir', 'Final cost')}
                  </b>
                  <b>{money(pending || j.status === 'review' ? j.price : j.cost)}</b>
                </div>
                {j.delivery && !busy && (
                  <div className="between">
                    <a className="text" href={'#ai/pemulihan/' + j.id}>
                      {t('Periksa pengiriman', 'View delivery')}
                    </a>
                    <Badge s={j.delivery.status} />
                  </div>
                )}
                {j.status === 'failed' && !j.next_id && j.mode === cfg.ai && (
                  <button
                    className="primary"
                    disabled={busy || !allowed}
                    onClick={() =>
                      run(async () => selectJob(await api<Job>('jobs/' + j.id + '/retry', {})))
                    }
                  >
                    {t('Jalankan ulang', 'Retry')} · {money(j.price)}
                  </button>
                )}
                {j.previous && (
                  <a className="text" href={'#ai/' + j.previous}>
                    {t('Lihat job sebelumnya', 'View previous job')}
                  </a>
                )}
                {j.next_id && (
                  <a className="text" href={'#ai/' + j.next_id}>
                    {t('Lihat job pengganti', 'View replacement job')}
                  </a>
                )}
              </div>
              <h3>{t('Jalur provider', 'Provider attempts')}</h3>
              {j.attempts.map((a) => (
                <div className="attempt" key={a.step}>
                  <div className="between">
                    <b>
                      {a.provider} ·{' '}
                      {a.step === 1 ? t('Utama', 'Primary') : t('Cadangan', 'Backup')}
                    </b>
                    <Badge s={a.status} />
                  </div>
                  {a.reason && (
                    <p>
                      {reasons[a.category] && t(...reasons[a.category]) + ' · '}
                      {message(a.reason)}
                    </p>
                  )}
                  <small>
                    {when(a.updated_at)} · {money(a.status === 'succeeded' ? j.cost : 0)}
                  </small>
                </div>
              ))}
              <div className="row muted">
                <code>{j.id}</code>
                <CopyBtn value={j.id} label={t('Salin ID job', 'Copy job ID')} />
              </div>
            </>
          )}
        </section>
      </div>
      {d.jobs.length > 0 && (
        <section className="history">
          <h2>{t('Riwayat AI', 'AI history')}</h2>
          {d.jobs.map((x) => (
            <a
              className="item"
              key={x.id}
              href={'#ai/' + x.id}
              aria-current={x.id === j?.id ? 'true' : undefined}
              onClick={() => {
                if (x.id === j?.id) response.current?.scrollIntoView()
              }}
            >
              <div className="grow">
                <b className="clamp">{x.messages.at(-1)?.content}</b>
                <small>
                  {when(x.updated_at)} · {x.provider || x.model}
                </small>
              </div>
              <div className="right">
                <Badge s={x.status} />
                <small>{money(x.cost)}</small>
              </div>
            </a>
          ))}
        </section>
      )}
    </>
  )
}
