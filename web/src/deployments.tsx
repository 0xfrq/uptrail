import React, { useState } from 'react'
import { api, when, type Props } from './api'
import { Badge, CopyBtn } from './shared'
import { Check, Server, Palette, Clock, ExternalLink } from 'lucide-react'
const templates = [
  {
    id: 'web',
    name: 'Web mini Go',
    slug: 'web-mini',
    detail: 'Halaman web dan identitas host',
    icon: Server,
  },
  {
    id: 'palette',
    name: 'Studio Palet',
    slug: 'studio-palet',
    detail: 'Generator warna dengan API JSON',
    icon: Palette,
  },
  {
    id: 'clock',
    name: 'API Waktu Indonesia',
    slug: 'waktu-indonesia',
    detail: 'WIB, WITA, WIT dan UTC',
    icon: Clock,
  },
]
export default function Deployments({ d, cfg, run, busy }: Props) {
  const [name, setName] = useState('web-mini'),
    [kind, setKind] = useState('web'),
    [fail, setFail] = useState(false)
  return (
    <div className="split">
      <form
        className="sheet panel"
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => {
            await api('deployments', { name, template: kind, fail })
            setFail(false)
          })
        }}
      >
        <h2>Deployment baru</h2>
        <div className="templates">
          {templates.map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={t.id === kind}
              className={'choice ' + t.id}
              onClick={() => {
                setKind(t.id)
                if (!name || templates.some((a) => a.slug === name)) setName(t.slug)
              }}
            >
              <t.icon />
              <span className="grow">
                {t.name}
                <small>{t.detail}</small>
              </span>
              {kind === t.id && <Check />}
            </button>
          ))}
        </div>
        <small>0,2 CPU · 32 MiB RAM · Port 8080</small>
        <label>
          Nama deployment
          <input
            required
            pattern="[a-z][a-z0-9\-]{1,30}"
            value={name}
            title="2–31 karakter, mulai dengan huruf kecil. Angka dan tanda hubung diizinkan."
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {cfg.payment === 'demo' && (
          <label className="check">
            <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
            Uji kegagalan health check
          </label>
        )}
        <button className="primary wide" disabled={busy}>
          {busy ? 'Memperbarui…' : 'Buat deployment'}
        </button>
      </form>
      <section className="listing">
        <div className="between">
          <h2>Deployment saya</h2>
          <small>{d.deployments.filter((x) => x.status === 'running').length} aktif</small>
        </div>
        {d.deployments.length === 0 && (
          <div className="empty">
            <b>Belum ada deployment</b>
            <p>
              Pilih template dan beri nama. URL aplikasi muncul setelah pemeriksaan kesehatan berhasil.
            </p>
          </div>
        )}
        {d.deployments.map((x) => {
          const pending = x.status === 'queued' || x.status === 'deploying',
            url = location.origin + '/sites/' + x.id + '/'
          return (
            <article key={x.id}>
              <div className="between">
                <h3>{x.name}</h3>
                <Badge s={x.status} />
              </div>
              <small>
                {templates.find((t) => t.id === x.template)?.name} · {when(x.updated_at)}
              </small>
              {pending ? (
                <p role="status">
                  {x.action === 'stop'
                    ? 'Menghentikan container…'
                    : x.status === 'queued'
                      ? 'Menunggu executor…'
                      : 'Memeriksa endpoint /health…'}
                </p>
              ) : (
                <p className="health">
                  <code>/health</code> {x.health}
                </p>
              )}
              {x.reason && <p className="warn">{x.reason}</p>}
              {x.status === 'running' && (
                <div className="url">
                  <a href={url} target="_blank" rel="noreferrer" className="site">
                    {url} <ExternalLink />
                  </a>
                  <CopyBtn value={url} label="Salin URL" />
                </div>
              )}
              {!pending && (
                <div className="actions">
                  <button
                    className="subtle"
                    disabled={busy}
                    onClick={() => run(() => api('deployments/' + x.id + '/restart', {}))}
                  >
                    {x.status === 'stopped' ? 'Jalankan' : 'Mulai ulang'}
                  </button>
                  {x.status !== 'stopped' && (
                    <button
                      className="subtle danger"
                      disabled={busy}
                      onClick={() => run(() => api('deployments/' + x.id + '/stop', {}))}
                    >
                      Hentikan
                    </button>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </section>
    </div>
  )
}
