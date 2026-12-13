import React, { useEffect, useRef, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { api, money, when, type Job, type Props } from './api'
import { Badge, CopyBtn, useDetail } from './shared'

const ideas = [
  [
    'Go',
    'Tulis handler Go untuk GET /health yang mengembalikan HTTP 200 dan teks ok. Hanya fungsi, maksimal 5 baris.',
  ],
  [
    'SQL',
    'Hitung deployment aktif per akun di PostgreSQL dari tabel deployments(owner, status). Aktif berarti running. Hanya SQL, maksimal 5 baris.',
  ],
  ['Docker', 'Tulis Dockerfile multi-stage sederhana untuk aplikasi Go di port 8080.'],
]
const reasons: Record<string, string> = {
  temporary: 'Gangguan sementara',
  authentication: 'Masalah autentikasi',
  rate_limit: 'Batas penggunaan',
  unconfirmed: 'Hasil belum terkonfirmasi',
  invalid_input: 'Masukan tidak valid',
  length: 'Respons terlalu panjang',
}
function Keys({ d, run, busy }: Props) {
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
          Saldo tersedia <b>{money(d.available)}</b>
        </span>
        <div className="actions">
          <a className="text" href="#ai/pemulihan">
            {d.recovery.attention
              ? 'Periksa pengiriman (' + d.recovery.attention + ')'
              : 'Uji pemulihan hasil AI'}
          </a>
          <button
            className="subtle"
            disabled={busy}
            aria-expanded={open}
            onClick={() => (open ? close() : setOpen(true))}
          >
            <KeyRound />
            {open ? 'Tutup API key' : 'Kelola API key'}
          </button>
        </div>
      </div>
      {open && (
        <div className="keys sheet panel">
          <h2>API key</h2>
          <p>
            Gunakan sebagai Bearer token di <code>/v1/chat/completions</code>. Setiap permintaan memakai
            saldo akun ini.
          </p>
          {secret ? (
            <div className="notice">
              <b>Simpan sekarang. Key hanya muncul sekali.</b>
              <div className="row">
                <code>{secret}</code>
                <CopyBtn label="Salin API key" value={secret} />
              </div>
              <button className="subtle" onClick={() => setSecret('')}>
                Sudah disimpan
              </button>
            </div>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(async () => setSecret((await api<{ key: string }>('keys', {})).key))}
            >
              Buat API key
            </button>
          )}
          {d.keys.map((k) => (
            <div key={k.id} className="between key">
              <div>
                <code>{k.prefix}…</code>
                <small>{when(k.created_at)}</small>
              </div>
              {k.revoked_at ? (
                <small>Dicabut {when(k.revoked_at)}</small>
              ) : (
                <button
                  className="subtle danger"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        'Cabut akses ' +
                          k.prefix +
                          '…? Aplikasi yang memakai key ini akan kehilangan akses.',
                      )
                    )
                      run(() => api('keys/' + k.id, undefined, 'DELETE'))
                  }}
                >
                  Cabut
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
  return (
    <div className="answer">
      {text.split(/\x60\x60\x60/).map((part, i) => {
        if (i % 2 === 0) return <span key={i}>{part}</span>
        const code = part.replace(/^[\w.+-]*\r?\n/, '').trimEnd()
        return (
          <div className="snippet" key={i}>
            <CopyBtn label="Salin kode" value={code} />
            <pre>{code}</pre>
          </div>
        )
      })}
    </div>
  )
}
export default function Playground(props: Props) {
  const { d, cfg, run, busy, path } = props
  const live = cfg.ai === 'opencode'
  const [model, setModel] = useState(cfg.model),
    [inbox, setInbox] = useState(false),
    [scenario, setScenario] = useState('normal'),
    [prompt, setPrompt] = useState(
      live ? ideas[0][1] : 'Apa itu cloud? Jelaskan dengan contoh sederhana.',
    )
  const [j, error] = useDetail(
    'jobs',
    path[1],
    path[1] ? d.jobs.find((x) => x.id === path[1]) : d.jobs[0],
    d.recovery,
  )
  const previous = useRef({ payload: '', key: '' })
  const response = useRef<HTMLElement>(null)
  const [inputError, invalid] = useState('')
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
  return (
    <>
      <Keys {...props} />
      <div className="split">
        <form
          className="panel sheet"
          onSubmit={(e) => {
            e.preventDefault()
            const text = prompt.trim()
            if (!text || new TextEncoder().encode(text).length > 4000) {
              invalid('Tulis pesan antara 1 dan 4.000 byte.')
              return
            }
            run(async () => {
              const source = location.hash
              const body = {
                model,
                scenario,
                messages: [{ role: 'user', content: text }],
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
          <h2>{live ? 'Asisten coding' : 'Pesan baru'}</h2>
          {live ? (
            <label>
              Model OpenCode Go
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {cfg.models.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <small>Model {model}</small>
          )}
          <label>
            Pesan
            <textarea
              required
              rows={4}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value)
                invalid('')
              }}
            />
          </label>
          {inputError && (
            <p className="warn" role="alert">
              {inputError}
            </p>
          )}
          {live && (
            <div className="ideas row">
              Contoh{' '}
              {ideas.map(([name, text]) => (
                <button
                  type="button"
                  className="text"
                  key={name}
                  onClick={() => {
                    setPrompt(text)
                    invalid('')
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {cfg.ai !== 'openai' && (
            <label>
              Jalur permintaan
              <select value={scenario} onChange={(e) => setScenario(e.target.value)}>
                <option value="normal">Normal</option>
                <option value="fallback">Uji 503 pada jalur utama</option>
                <option value="fail">Uji kedua jalur gagal</option>
                <option value="timeout">Uji hasil belum pasti</option>
              </select>
            </label>
          )}
          <small>
            {scenario === 'timeout'
              ? 'Simulasi timeout. Saldo ditahan sampai operator memeriksa job.'
              : scenario === 'fail'
                ? 'Dua kegagalan simulasi. Cadangan saldo akan dilepas.'
                : scenario === 'fallback'
                  ? live
                    ? '503 simulasi. Model cadangan menerima pesan sungguhan.'
                    : '503 simulasi. Banyu akan menjawab.'
                  : live
                    ? 'Pesan dikirim ke OpenCode Go. Gunakan untuk tugas pemrograman.'
                    : cfg.ai === 'demo'
                      ? 'Jawaban dan biaya memakai simulasi lokal.'
                      : 'Pesan dikirim ke provider eksternal.'}
          </small>
          <label className="check">
            <input type="checkbox" checked={inbox} onChange={(e) => setInbox(e.target.checked)} />
            Kirim hasil ke kotak masuk Uptrail
          </label>
          {d.available < cfg.price ? (
            <a className="primary wide" href="#saldo">
              Isi saldo untuk mengirim · {money(cfg.price)}
            </a>
          ) : (
            <button className="primary wide" disabled={busy}>
              {busy ? 'Mengirim…' : 'Kirim · ' + money(cfg.price)}
            </button>
          )}
          <small className="center">Biaya hanya untuk respons sukses.</small>
        </form>
        <section ref={response} className="response listing">
          <div className="between">
            <h2>Hasil</h2>
            <span role="status">{j && <Badge s={j.status} />}</span>
          </div>
          {!j ? (
            <div className="empty" role="status">
              {path[1] ? (
                error || 'Memuat job…'
              ) : (
                <>
                  <b>Belum ada respons</b>
                  <p>Kirim pesan untuk melihat jawaban, percobaan provider, dan biaya akhir.</p>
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
                  <p role="status">Menunggu jawaban. Kamu bisa kembali ke halaman ini nanti.</p>
                )}
                {j.reason && <p className="warn">{j.reason}</p>}
                {j.result && (
                  <>
                    <div className="between">
                      <b>
                        {j.provider} ·{' '}
                        {j.mode === 'demo'
                          ? 'Simulasi'
                          : j.mode === 'opencode'
                            ? 'OpenCode Go'
                            : 'Eksternal'}
                      </b>
                      <CopyBtn label="Salin jawaban" value={j.result} />
                    </div>
                    <Answer text={j.result} />
                  </>
                )}
                <div className="between charge">
                  <b>{pending || j.status === 'review' ? 'Dicadangkan' : 'Biaya akhir'}</b>
                  <b>{money(pending || j.status === 'review' ? j.price : j.cost)}</b>
                </div>
                {j.delivery && !busy && (
                  <div className="between">
                    <a className="text" href={'#ai/pemulihan/' + j.id}>
                      Periksa pengiriman
                    </a>
                    <Badge s={j.delivery.status} />
                  </div>
                )}
                {j.status === 'failed' && !j.next_id && j.mode === cfg.ai && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => selectJob(await api<Job>('jobs/' + j.id + '/retry', {})))
                    }
                  >
                    Jalankan ulang · {money(j.price)}
                  </button>
                )}
                {j.previous && (
                  <a className="text" href={'#ai/' + j.previous}>
                    Lihat job sebelumnya
                  </a>
                )}
                {j.next_id && (
                  <a className="text" href={'#ai/' + j.next_id}>
                    Lihat job pengganti
                  </a>
                )}
              </div>
              <h3>Jalur provider</h3>
              {j.attempts.map((a) => (
                <div className="attempt" key={a.step}>
                  <div className="between">
                    <b>
                      {a.provider} · {a.step === 1 ? 'Utama' : 'Cadangan'}
                    </b>
                    <Badge s={a.status} />
                  </div>
                  {a.reason && (
                    <p>
                      {reasons[a.category]} · {a.reason}
                    </p>
                  )}
                  <small>
                    {when(a.updated_at)} · {money(a.status === 'succeeded' ? j.cost : 0)}
                  </small>
                </div>
              ))}
              <div className="row muted">
                <code>{j.id}</code>
                <CopyBtn value={j.id} label="Salin ID job" />
              </div>
            </>
          )}
        </section>
      </div>
      {d.jobs.length > 0 && (
        <section className="history">
          <h2>Riwayat AI</h2>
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
