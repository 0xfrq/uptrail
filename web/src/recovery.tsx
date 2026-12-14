import React, { useRef, useState } from 'react'
import { api, promptMessages, type Delivery, type Job, type Props } from './api'
import { useLocale } from './locale'
import AIAccess from './ai-access'
import { Badge, useDetail } from './shared'
import './recovery.css'

const root = '#ai/pemulihan'
function useModes() {
  const { t } = useLocale()
  return [
    [
      'offline_once',
      t('Penerima offline', 'Recipient offline'),
      t(
        'Kotak masuk menolak kiriman pertama dengan HTTP 503.',
        'The inbox rejects the first delivery with HTTP 503.',
      ),
    ],
    [
      'lost_ack',
      t('Konfirmasi terputus', 'Lost confirmation'),
      t(
        'Kotak masuk menyimpan hasil, lalu koneksi putus sebelum ada balasan.',
        'The inbox saves the result, but the connection drops before it can reply.',
      ),
    ],
  ]
}

function Drill({ cfg, busy, d, run }: Props) {
  const { t, lang, money } = useLocale()
  const modes = useModes()
  const prompt = t(
    'Tulis ekspresi cron untuk mengirim jadwal setiap hari pukul 09.00 WIB di server UTC. Beri satu kalimat penjelasan.',
    'Write a cron expression for daily delivery at 09.00 WIB on a UTC server. Explain in one sentence.',
  )
  const [mode, choose] = useState(modes[0][0])
  const last = useRef({ mode: '', key: '' })
  const fallback = cfg.ai !== 'openai'
  function start() {
    run(async () => {
      const source = location.hash
      const signature = mode + lang
      if (last.current.mode !== signature)
        last.current = { mode: signature, key: crypto.randomUUID() }
      const job = await api<Job>(
        'jobs',
        {
          model: cfg.model,
          messages: promptMessages(prompt, lang),
          scenario: fallback ? 'fallback' : 'normal',
          delivery: mode,
        },
        'POST',
        { 'Idempotency-Key': last.current.key },
      )
      last.current.mode = ''
      if (location.hash === source) location.hash = root + '/' + job.id
    })
  }
  return (
    <section className="sheet drill">
      <div className="brief">
        <img src="/ridge.svg" alt="" width="800" height="420" fetchPriority="high" />
        <small>{t('Uji pengiriman · Kotak masuk Uptrail', 'Delivery test · Uptrail inbox')}</small>
        <h2>
          {t('AI selesai, tapi kirimannya terputus.', 'The AI finished, but delivery failed.')}
        </h2>
        <p>
          {fallback
            ? t(
                'Saat jalur utama gagal, model cadangan menulis cron untuk jadwal pukul 09.00 WIB.',
                'When the primary route fails, the backup writes a cron schedule for 09:00 WIB.',
              )
            : t(
                'Model menulis cron untuk jadwal pukul 09.00 WIB.',
                'The model writes a cron schedule for 09:00 WIB.',
              )}{' '}
          {t(
            'Pulihkan kiriman tanpa memanggil AI lagi.',
            'Recover the delivery without calling the model again.',
          )}
        </p>
      </div>
      <div className="panel">
        <h2>{t('Pilih gangguan', 'Choose a failure')}</h2>
        <div className="templates">
          {modes.map(([value, title, note]) => (
            <button
              key={value}
              className="choice"
              aria-pressed={mode === value}
              disabled={busy}
              onClick={() => choose(value)}
            >
              <span>
                {title}
                <small>{note}</small>
              </span>
            </button>
          ))}
        </div>
        {d.available < cfg.price ? (
          <a className="primary" href="#saldo">
            {t('Isi saldo untuk uji', 'Top up to test')} · {money(cfg.price)}
          </a>
        ) : (
          <button
            className="primary"
            disabled={busy || !!(d.ai_access && (!d.ai_access.granted || !d.ai_access.remaining))}
            onClick={start}
          >
            {busy
              ? t('Menyiapkan job…', 'Preparing job…')
              : t('Jalankan uji', 'Run test') + ' · ' + money(cfg.price)}
          </button>
        )}
        <small className="center">
          {cfg.ai === 'demo'
            ? t('AI simulasi.', 'Simulated AI.')
            : t('Uji ini memakai kuota model asli.', 'This test uses real model quota.')}{' '}
          {t('Kirim ulang gratis.', 'Resending is free.')}
        </small>
      </div>
    </section>
  )
}

function History({ d: { recovery: r } }: Props) {
  const { t, money, when } = useLocale()
  const modes = useModes()
  const [pending, filter] = useState(false)
  const items = r.items.filter(
    (x) => !pending || x.status === 'blocked' || x.status === 'unconfirmed',
  )
  return (
    <section className="history">
      <div className="between">
        <h2>{t('Pengiriman ke kotak masuk', 'Inbox deliveries')}</h2>
        {r.total > 0 && (
          <div className="switch">
            <button aria-pressed={!pending} onClick={() => filter(false)}>
              {t('Semua', 'All')}
            </button>
            <button aria-pressed={pending} onClick={() => filter(true)}>
              {t('Perlu tindakan', 'Needs attention')} ({r.attention})
            </button>
          </div>
        )}
      </div>
      {r.total > 0 && (
        <p className="totals" role="status">
          {t(
            `${r.received} dari ${r.total} hasil sudah masuk. Total biaya AI`,
            `${r.received} of ${r.total} received. Total AI cost`,
          )}{' '}
          {money(r.cost)}.
          {r.total > 20 &&
            t(
              ' Daftar menampilkan maksimal 20 kiriman, dengan prioritas untuk yang tertunda.',
              ' Showing up to 20 deliveries, pending items first.',
            )}
        </p>
      )}
      {items.map((x) => (
        <a className="item" key={x.id} href={root + '/' + x.id}>
          <div className="grow">
            <b className="clamp">{x.prompt}</b>
            <small>
              {modes.find(([mode]) => mode === x.mode)?.[1] || t('Kotak masuk', 'Inbox')} ·{' '}
              {x.provider} · {when(x.updated_at)}
            </small>
          </div>
          <Badge s={x.status} />
        </a>
      ))}
      {!items.length && (
        <p className="empty">
          {pending
            ? t('Semua pengiriman sudah ditangani.', 'All deliveries are resolved.')
            : t(
                'Belum ada pengiriman. Jalankan uji atau pilih kotak masuk saat mengirim pesan dari AI Playground.',
                'No deliveries yet. Run a test or select the inbox when sending a message in AI Playground.',
              )}
        </p>
      )}
    </section>
  )
}

type Receipt = { id: string; result: string; sha256: string; job_id: string }
function Proof({ job, delivery: out, d }: { job: Job; delivery: Delivery; d: Props['d'] }) {
  const { t, money, when, message } = useLocale()
  const [copy, setCopy] = useState<Receipt>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function inspect() {
    if (copy) {
      setCopy(undefined)
      return
    }
    setError('')
    setLoading(true)
    try {
      const incoming = await api<Receipt>('jobs/' + job.id + '/receipt')
      if (
        incoming.id !== out.receipt ||
        incoming.job_id !== job.id ||
        incoming.result !== job.result ||
        incoming.sha256 !== out.result_sha256
      ) {
        setError('Isi kiriman berbeda. Minta operator memeriksa ID job ini.')
      } else setCopy(incoming)
    } catch {
      setError('Kotak masuk belum bisa dibaca. Coba periksa lagi.')
    } finally {
      setLoading(false)
    }
  }
  function download() {
    const report = {
      job_id: job.id,
      model: job.model,
      mode: job.mode,
      scenario: job.scenario,
      delivery_mode: job.delivery_mode,
      provider: job.provider,
      attempts: job.attempts,
      delivery: out,
      cost_idr: job.cost,
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    )
    const file = document.createElement('a')
    file.href = url
    file.download = 'uptrail-' + job.id + '.json'
    file.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <section className="sheet proof panel">
      <div>
        <h2>{t('Bukti transaksi', 'Transaction receipt')}</h2>
        <small>
          Job <code>{job.id}</code>
        </small>
      </div>
      <div className="between bill">
        <div>
          <b>{t('1 debit AI', '1 AI charge')}</b>
          <small>
            {t('Jurnal', 'Ledger')} #{out.debit.id} · {when(out.debit.created_at)}
          </small>
        </div>
        <strong>{money(-out.debit.amount)}</strong>
      </div>
      <div>
        <h3>{t('Kotak masuk Uptrail', 'Uptrail inbox')}</h3>
        {out.receipt && out.received_at ? (
          <>
            <small>
              {t('1 hasil masuk', '1 result received')} · {when(out.received_at)}
            </small>
            <code>{out.receipt}</code>
            <button className="text" disabled={loading} aria-expanded={!!copy} onClick={inspect}>
              {loading
                ? t('Membandingkan…', 'Comparing…')
                : copy
                  ? t('Tutup perbandingan', 'Close comparison')
                  : t('Bandingkan isi kiriman', 'Compare delivery contents')}
            </button>
          </>
        ) : (
          <p>{t('Belum ada tanda terima untuk job ini.', 'No receipt for this job yet.')}</p>
        )}
        {error && (
          <p role="alert" className="warn">
            {message(error)}
          </p>
        )}
        {copy && (
          <div className="notice">
            <b role="status">
              {t('Isi identik dengan hasil AI.', 'The contents match the AI result.')}
            </b>
            <div className="payload">{copy.result}</div>
            SHA-256
            <code>{copy.sha256}</code>
          </div>
        )}
      </div>
      <div className="actions">
        <button className="subtle" onClick={download}>
          {t('Unduh bukti JSON', 'Download JSON receipt')}
        </button>
        {d.entries.some((x) => x.job_id === job.id) && (
          <a className="text" href={'#saldo/' + job.id}>
            {t('Lihat debit', 'View charge')}
          </a>
        )}
      </div>
    </section>
  )
}

function Trace({ job, busy, run, d }: Props & { job: Job }) {
  const { t, money, when, message } = useLocale()
  const out = job.delivery
  const resend = out && (out.status === 'blocked' || out.status === 'unconfirmed')
  const acknowledged = out?.status === 'delivered'
  const waiting = job.status === 'queued' || job.status === 'processing'
  const title = waiting
    ? t('Menunggu hasil AI', 'Waiting for the AI result')
    : !out
      ? t('Belum ada hasil untuk dikirim', 'No result to deliver yet')
      : acknowledged
        ? t('Pengiriman terkonfirmasi', 'Delivery confirmed')
        : resend
          ? out.receipt
            ? t('Hasil masuk, konfirmasi terputus', 'Result received, confirmation lost')
            : t('Hasil aman, pengiriman tertunda', 'Result saved, delivery pending')
          : t('Mengirim hasil tersimpan', 'Sending saved result')
  const note = !out
    ? message(job.reason) ||
      t(
        'Worker akan mengirim hasil setelah AI selesai.',
        'The worker will deliver the result when the model finishes.',
      )
    : acknowledged
      ? out.attempt > 1
        ? t(
            `${job.attempts.length} percobaan AI, ${out.attempt} pengiriman, 1 hasil masuk. Biaya kirim ulang Rp0.`,
            `AI attempts: ${job.attempts.length}. Deliveries: ${out.attempt}. One result received. Resend cost Rp0.`,
          )
        : t(
            'Penerima sudah mengonfirmasi isi kiriman.',
            'The recipient confirmed the delivery contents.',
          )
      : resend
        ? out.receipt
          ? t(
              'Penerima sudah punya salinannya. Kirim ulang dengan ID yang sama untuk mengambil konfirmasi.',
              'The recipient already has a copy. Resend with the same ID to retrieve confirmation.',
            )
          : t(
              'Kirim ulang jawaban yang sudah tersimpan. Model tidak perlu dijalankan lagi.',
              'Resend the saved answer without running the model again.',
            )
        : t('Menunggu konfirmasi dari kotak masuk.', 'Waiting for inbox confirmation.')
  return (
    <>
      <section className={'resolution sheet' + (resend ? ' attention' : '')}>
        <div role="status">
          <h2>{title}</h2>
          <p>{note}</p>
        </div>
        {resend && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(() => api('jobs/' + job.id + '/redeliver', { attempt: out.attempt }))
            }
          >
            {busy
              ? t('Mengantrekan…', 'Queuing…')
              : t('Kirim ulang hasil · Rp0', 'Resend result · Rp0')}
          </button>
        )}
        {!out && !waiting && (
          <a className="subtle" href={'#ai/' + job.id}>
            {t('Periksa job AI', 'Review AI job')}
          </a>
        )}
        {acknowledged && (
          <a className="subtle" href={root}>
            {t('Uji skenario lain', 'Test another scenario')}
          </a>
        )}
      </section>
      <div className="split evidence">
        <section>
          <div className="between">
            <h2>{t('Jejak permintaan', 'Request timeline')}</h2>
            <a className="text" href={'#ai/' + job.id}>
              {t('Buka job AI', 'Open AI job')}
            </a>
          </div>
          <p>{job.messages.at(-1)?.content}</p>
          <ol className="route">
            {job.attempts.map((a) => (
              <li key={a.step} className={a.status}>
                <div className="between">
                  <b>
                    {a.provider} · {a.step === 1 ? t('Utama', 'Primary') : t('Cadangan', 'Backup')}
                  </b>
                  <Badge s={a.status} />
                </div>
                {a.reason && <p>{message(a.reason)}</p>}
                <small>
                  {when(a.updated_at)} · {money(a.status === 'succeeded' ? job.cost : 0)}
                </small>
              </li>
            ))}
            {out?.attempts.map((a) => (
              <li key={'send' + a.step} className={a.status}>
                <div className="between">
                  <b>
                    {a.step === 1
                      ? t('Pengiriman pertama', 'First delivery')
                      : t('Kirim ulang #', 'Resend #') + (a.step - 1)}
                  </b>
                  <Badge s={a.status} />
                </div>
                {a.reason && <p>{message(a.reason)}</p>}
                <small>
                  {when(a.updated_at)}
                  {a.http_status && ' · HTTP ' + a.http_status} · Rp0
                </small>
              </li>
            ))}
          </ol>
        </section>
        {out && <Proof job={job} delivery={out} d={d} />}
      </div>
    </>
  )
}

export default function Recovery(props: Props) {
  const { t, money } = useLocale()
  const { d, path } = props
  const id = path[2]
  const [job, error] = useDetail(
    'jobs',
    id,
    d.jobs.find((j) => j.id === id),
    d.recovery,
  )
  return (
    <div className="recovery">
      <div className="between">
        <a className="text" href={id ? root : '#ai'}>
          {id
            ? t('Semua pengiriman', 'All deliveries')
            : t('Kembali ke AI Playground', 'Back to AI Playground')}
        </a>
        <span>
          {t('Saldo tersedia', 'Available balance')} <b className="green">{money(d.available)}</b>
        </span>
        {d.operator && (
          <a className="text" href="#operator">
            {t('Antrean operator', 'Operator queue')}
          </a>
        )}
      </div>
      {id ? (
        job ? (
          job.delivery_mode ? (
            <Trace key={job.id} {...props} job={job} />
          ) : (
            <p role="status">
              {t('Job ini tidak memakai kotak masuk.', 'This job does not use the inbox.')}{' '}
              <a className="text" href={'#ai/' + id}>
                {t('Buka job AI', 'Open AI job')}
              </a>
            </p>
          )
        ) : (
          <p role="status">{error || t('Memuat pengiriman…', 'Loading delivery…')}</p>
        )
      ) : (
        <>
          <AIAccess access={d.ai_access} busy={props.busy} run={props.run} />
          <Drill {...props} />
          <History {...props} />
        </>
      )}
    </div>
  )
}
