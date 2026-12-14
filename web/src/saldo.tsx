import React, { useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  QrCode,
  Check,
  Search,
  Clock,
  ChevronRight,
} from 'lucide-react'
import { api, paymentLabel, type Payment, type Props } from './api'
import { useLocale } from './locale'
import { Badge, CopyBtn, useDetail } from './shared'

function Receipt({
  p: payment,
  busy,
  run,
  cfg,
}: { p: Payment } & Pick<Props, 'busy' | 'run' | 'cfg'>) {
  const [checked, setChecked] = useState<Payment>()
  const { lang, t, money, when, message } = useLocale()
  const p =
    payment.status === 'pending' && checked && checked.status !== 'pending' ? checked : payment
  const midtrans = p.mode === 'midtrans'
  return (
    <section className="receipt sheet">
      <div className="between">
        <h2>{paymentLabel(p.mode, lang)}</h2>
        <Badge s={p.status} />
      </div>
      <strong className="amount">{money(p.amount)}</strong>
      <dl>
        <dt>Order</dt>
        <dd className="row">
          <code>{p.id}</code>
          <CopyBtn label={t('Salin order', 'Copy order ID')} value={p.id} />
        </dd>
        <dt>{t('Referensi', 'Reference')}</dt>
        <dd>
          <code>{p.reference || t('Menunggu sandbox', 'Waiting for sandbox')}</code>
        </dd>
        <dt>{t('Diperbarui', 'Updated')}</dt>
        <dd>{when(p.updated_at)}</dd>
      </dl>
      {p.reason && <p className="warn">{message(p.reason)}</p>}
      {p.status === 'pending' ? (
        <>
          {midtrans && p.url && (
            <>
              <img
                className="receipt-qr"
                src={p.url}
                alt={t('QR pembayaran Midtrans Sandbox', 'Midtrans Sandbox payment QR code')}
                width="240"
                height="240"
                referrerPolicy="no-referrer"
              />
              <p>
                {t(
                  'Salin tautan gambar QR dan tempel di simulator Midtrans. Gunakan transaksi uji.',
                  'Paste the QR image link into the Midtrans simulator. Use a test transaction.',
                )}
              </p>
            </>
          )}
          {p.url && (
            <div className="url">
              <a href={p.url} rel="noreferrer" target="_blank">
                {p.url}
              </a>
              <CopyBtn
                value={p.url}
                label={
                  midtrans
                    ? t('Salin tautan gambar QR', 'Copy QR image link')
                    : t('Salin tautan pembayaran', 'Copy payment link')
                }
              />
            </div>
          )}
          {p.mode === 'demo' && cfg.payment === 'demo' ? (
            <>
              <p>
                {t(
                  'Saldo uji akan bertambah setelah webhook diverifikasi. Tidak ada uang yang berpindah.',
                  'Your test balance updates after webhook verification. No real money changes hands.',
                )}
              </p>
              <button
                className="primary wide"
                disabled={busy}
                onClick={() => run(() => api('payments/' + p.id + '/simulate', {}))}
              >
                {busy
                  ? t('Memverifikasi…', 'Verifying…')
                  : t('Simulasikan pembayaran', 'Simulate payment')}
              </button>
            </>
          ) : midtrans ? (
            <>
              {p.url && (
                <a
                  className="primary wide"
                  href="https://simulator.sandbox.midtrans.com/v2/qris/index"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('Buka simulator Midtrans', 'Open Midtrans simulator')}
                </a>
              )}
              {cfg.payment === 'midtrans' && (
                <button
                  className="subtle wide"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setChecked(await api<Payment>('payments/' + p.id + '/check', {}))
                    })
                  }
                >
                  {busy
                    ? t('Memeriksa status…', 'Checking status…')
                    : t('Periksa status di Midtrans', 'Check Midtrans status')}
                </button>
              )}
              {checked?.status === 'pending' && (
                <p role="status">
                  {t(
                    'Midtrans masih menunggu pembayaran.',
                    'Midtrans is still waiting for payment.',
                  )}
                </p>
              )}
            </>
          ) : (
            p.url && (
              <a className="primary wide" href={p.url} target="_blank" rel="noreferrer">
                {t('Buka pembayaran', 'Open payment page')}
              </a>
            )
          )}
        </>
      ) : p.status === 'completed' ? (
        <>
          <p className="notice row" role="status">
            <Check />
            {p.sandbox_auto_approved
              ? t(
                  'Kredit uji masuk otomatis. Kamu tidak perlu membayar QRIS.',
                  'Test credit added automatically. No QRIS payment is required.',
                )
              : t(
                  'Pembayaran terverifikasi. Saldo sudah masuk.',
                  'Payment verified. Your balance has been credited.',
                )}
          </p>
          {p.sandbox_auto_approved && p.url && (
            <a className="subtle wide" href={p.url} target="_blank" rel="noreferrer">
              {t('Lihat checkout Sandbox', 'View Sandbox checkout')}
            </a>
          )}
          <a className="primary wide" href="#ai/pemulihan">
            {t('Uji pemulihan hasil AI', 'Test AI recovery')}
          </a>
        </>
      ) : (
        <p>
          {t(
            'Pesanan ini sudah ditutup. Buat top-up baru di Saldo.',
            'This order is closed. Create another top-up in Balance.',
          )}
        </p>
      )}
      <a className="subtle wide" href="#saldo">
        {t('Kembali ke saldo', 'Back to balance')}
      </a>
    </section>
  )
}
export default function Saldo({ d, cfg, run, busy, path }: Props) {
  const { t, money, when } = useLocale()
  const [amount, setAmount] = useState('50000'),
    [orders, setOrders] = useState(false),
    [filter, setFilter] = useState(/^job_[a-f0-9]{24}$/.test(path[1]) ? path[1] : '')
  const id = path[0] === 'bayar' ? path[1] : undefined
  const [p, error] = useDetail(
    'payments',
    id,
    d.payments.find((x) => x.id === id),
  )
  if (id)
    return p ? (
      <Receipt key={p.id} p={p} cfg={cfg} run={run} busy={busy} />
    ) : (
      <p role="status">
        {error || t('Memuat pembayaran…', 'Loading payment…')}{' '}
        <a className="text" href="#saldo">
          {t('Kembali ke saldo', 'Back to balance')}
        </a>
      </p>
    )
  const last = d.payments[0],
    q = filter.trim().toLowerCase()
  const payments = d.payments.filter((x) =>
    [x.id, x.reference || '', String(x.amount), 'QRIS'].join(' ').toLowerCase().includes(q),
  )
  const entries = d.entries.filter((x) =>
    [x.job_id, x.payment_id, x.provider, x.job_id ? 'AI' : 'Top-up QRIS', String(x.amount)]
      .join(' ')
      .toLowerCase()
      .includes(q),
  )
  return (
    <>
      <div className="balance sheet">
        <div className="wallet">
          <img src="/ridge.svg" alt="" fetchPriority="high" width="800" height="420" />
          <h2>{t('Saldo tersedia', 'Available balance')}</h2>
          <strong className={'amount' + (d.available >= 1000000 ? ' long' : '')} aria-live="polite">
            {money(d.available)}
          </strong>
          <div className="walletfoot">
            <div>
              {t('Dicadangkan', 'Reserved')}
              <b>{money(d.reserved)}</b>
            </div>
            <div>
              {t('Total saldo', 'Total balance')}
              <b>{money(d.balance)}</b>
            </div>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              const order = await api<Payment>('payments', { amount: Number(amount) })
              location.hash = 'bayar/' + order.id
            })
          }}
        >
          <div className="between">
            <h2>{t('Top-up saldo', 'Top up balance')}</h2>
            <span className="row muted">
              <QrCode /> QRIS
            </span>
          </div>
          {cfg.sandbox_auto_approve && (
            <p>
              {t(
                'Saldo uji bertambah setelah checkout Sandbox dibuat. Kamu tidak perlu memindai QR.',
                'Test credit is added after Sandbox checkout is created. You can skip scanning the QR.',
              )}
            </p>
          )}
          <label htmlFor="value">{t('Nominal', 'Amount')}</label>
          <div className="currency">
            <span>Rp</span>
            <input
              type="number"
              inputMode="numeric"
              id="value"
              required
              min={1000}
              max={10000000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="options">
            {[10000, 50000, 100000, 250000].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={Number(amount) === n}
                onClick={() => setAmount(String(n))}
              >
                {money(n)}
              </button>
            ))}
          </div>
          <button className="primary wide" disabled={busy}>
            {busy ? t('Membuat order…', 'Creating order…') : t('Buat top-up', 'Create top-up')}
          </button>
        </form>
      </div>
      {last && (
        <a className="last between" href={'#bayar/' + last.id}>
          <span className="row">
            <Clock />
            {t('Pembayaran terakhir', 'Latest payment')} <b>{money(last.amount)}</b>
          </span>
          <span className="row">
            <small>{when(last.updated_at)}</small>
            <Badge s={last.status} />
            <ChevronRight />
          </span>
        </a>
      )}
      {d.recovery.attention > 0 && (
        <a className="text" href="#ai/pemulihan">
          {t(
            `Periksa ${d.recovery.attention} pengiriman AI yang tertunda`,
            `Review pending AI deliveries (${d.recovery.attention})`,
          )}
        </a>
      )}
      <section className="history">
        <div className="between">
          <h2>{t('Riwayat saldo', 'Balance history')}</h2>
          <div className="switch">
            <button aria-pressed={!orders} onClick={() => setOrders(false)}>
              {t('Transaksi', 'Transactions')}
            </button>
            <button aria-pressed={orders} onClick={() => setOrders(true)}>
              {t('Top-up', 'Top-ups')}
            </button>
          </div>
        </div>
        {(d.entries.length > 0 || d.payments.length > 0) && (
          <label className="search">
            <Search />
            {t('Cari', 'Search')}
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={
                orders
                  ? t('Order atau referensi', 'Order or reference')
                  : t('ID, model, atau nominal', 'ID, model, or amount')
              }
            />
          </label>
        )}
        {orders
          ? payments.map((x) => (
              <a key={x.id} className="item" href={'#bayar/' + x.id}>
                <QrCode />
                <div className="grow">
                  <b>QRIS · {money(x.amount)}</b>
                  <small>
                    {when(x.updated_at)} · {x.id}
                    {x.sandbox_auto_approved &&
                      ' · ' + t('Kredit uji otomatis', 'Automatic test credit')}
                  </small>
                </div>
                <Badge s={x.status} />
              </a>
            ))
          : entries.map((x) => (
              <a
                key={x.id}
                className="item"
                href={x.job_id ? '#ai/' + x.job_id : '#bayar/' + x.payment_id}
              >
                {x.job_id ? <ArrowUpRight /> : <ArrowDownLeft />}
                <div className="grow">
                  <b>
                    {x.job_id
                      ? 'AI · ' + (x.provider || cfg.model)
                      : t('Top-up QRIS', 'QRIS top-up')}
                  </b>
                  <small>
                    {when(x.created_at)} · {x.job_id || x.payment_id}
                  </small>
                </div>
                <div className="right">
                  <b className={x.job_id ? '' : 'green'}>
                    {x.amount > 0 ? '+' : '−'}
                    {money(Math.abs(x.amount))}
                  </b>
                  <small>
                    {t('Saldo', 'Balance')} {money(x.balance_after)}
                  </small>
                </div>
              </a>
            ))}
        {!(orders ? payments.length : entries.length) && (
          <div className="empty">
            {q ? (
              <>
                <b>{t('Tidak ada hasil untuk pencarian ini.', 'No results for this search.')}</b>
                <button className="text" onClick={() => setFilter('')}>
                  {t('Hapus pencarian', 'Clear search')}
                </button>
              </>
            ) : (
              <>
                <b>
                  {orders
                    ? t('Belum ada top-up', 'No top-ups yet')
                    : t('Belum ada transaksi', 'No transactions yet')}
                </b>
                <p>
                  {last?.status === 'pending'
                    ? t(
                        'Buka pembayaran terakhir untuk menyelesaikan top-up.',
                        'Open the latest payment to complete your top-up.',
                      )
                    : t(
                        'Setelah pembayaran berhasil, nominal dan referensinya muncul di sini.',
                        'The amount and reference will appear here after payment.',
                      )}
                </p>
              </>
            )}
          </div>
        )}
      </section>
    </>
  )
}
