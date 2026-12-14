import React, { useState } from 'react'
import { api, type Props } from './api'
import { useLocale } from './locale'
import { Badge, CopyBtn } from './shared'
import { Check, Server, Palette, Clock, ExternalLink } from 'lucide-react'
export default function Deployments({ d, cfg, run, busy }: Props) {
  const { t, when, message } = useLocale()
  const templates = [
    {
      id: 'web',
      name: t('Web mini Go', 'Go web app'),
      slug: 'web-mini',
      detail: t('Halaman web dan identitas host', 'Web page with host information'),
      icon: Server,
    },
    {
      id: 'palette',
      name: t('Studio Palet', 'Palette Studio'),
      slug: 'studio-palet',
      detail: t('Generator warna dengan API JSON', 'Color generator with a JSON API'),
      icon: Palette,
    },
    {
      id: 'clock',
      name: t('API Waktu Indonesia', 'Indonesian Time API'),
      slug: 'waktu-indonesia',
      detail: t('WIB, WITA, WIT dan UTC', 'WIB, WITA, WIT and UTC'),
      icon: Clock,
    },
  ]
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
        <h2>{t('Deployment baru', 'New deployment')}</h2>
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
        <small>{t('0,2', '0.2')} CPU · 32 MiB RAM · Port 8080</small>
        <label>
          {t('Nama deployment', 'Deployment name')}
          <input
            required
            pattern="[a-z][a-z0-9\-]{1,30}"
            value={name}
            title={t(
              '2–31 karakter, mulai dengan huruf kecil. Angka dan tanda hubung diizinkan.',
              'Use 2–31 lowercase letters, digits or hyphens. Start with a letter.',
            )}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {cfg.payment === 'demo' && (
          <label className="check">
            <input type="checkbox" checked={fail} onChange={(e) => setFail(e.target.checked)} />
            {t('Uji kegagalan health check', 'Simulate a failed health check')}
          </label>
        )}
        <button className="primary wide" disabled={busy}>
          {busy ? t('Memperbarui…', 'Updating…') : t('Buat deployment', 'Create deployment')}
        </button>
      </form>
      <section className="listing">
        <div className="between">
          <h2>{t('Deployment saya', 'My deployments')}</h2>
          <small>
            {d.deployments.filter((x) => x.status === 'running').length} {t('aktif', 'active')}
          </small>
        </div>
        {d.deployments.length === 0 && (
          <div className="empty">
            <b>{t('Belum ada deployment', 'No deployments yet')}</b>
            <p>
              {t(
                'Pilih template dan beri nama. URL aplikasi muncul setelah pemeriksaan kesehatan berhasil.',
                'Choose a template and a name. The app URL appears once the health check passes.',
              )}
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
                    ? t('Menghentikan container…', 'Stopping container…')
                    : x.status === 'queued'
                      ? t('Menunggu executor…', 'Waiting for executor…')
                      : t('Memeriksa endpoint /health…', 'Checking /health…')}
                </p>
              ) : (
                <p className="health">
                  <code>/health</code> {message(x.health)}
                </p>
              )}
              {x.reason && <p className="warn">{message(x.reason)}</p>}
              {x.status === 'running' && (
                <div className="url">
                  <a href={url} target="_blank" rel="noreferrer" className="site">
                    {url} <ExternalLink />
                  </a>
                  <CopyBtn value={url} label={t('Salin URL', 'Copy URL')} />
                </div>
              )}
              {!pending && (
                <div className="actions">
                  <button
                    className="subtle"
                    disabled={busy}
                    onClick={() => run(() => api('deployments/' + x.id + '/restart', {}))}
                  >
                    {x.status === 'stopped' ? t('Jalankan', 'Start') : t('Mulai ulang', 'Restart')}
                  </button>
                  {x.status !== 'stopped' && (
                    <button
                      className="subtle danger"
                      disabled={busy}
                      onClick={() => run(() => api('deployments/' + x.id + '/stop', {}))}
                    >
                      {t('Hentikan', 'Stop')}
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
