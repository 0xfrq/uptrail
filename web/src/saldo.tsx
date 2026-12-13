import React, { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, QrCode, Check, Search, Clock, ChevronRight } from 'lucide-react'
import { api, money, paymentLabel, when, type Payment, type Props } from './api'
import { Badge, CopyBtn, useDetail } from './shared'

function Receipt({ p: payment, busy, run, cfg }: { p: Payment } & Pick<Props, 'busy' | 'run' | 'cfg'>) {
  const [checked, setChecked] = useState<Payment>()
  const p = payment.status === 'pending' && checked && checked.status !== 'pending' ? checked : payment
  const midtrans = p.mode === 'midtrans'
  return (
    <section className="receipt sheet">
      <div className="between">
        <h2>{paymentLabel(p.mode)}</h2>
        <Badge s={p.status} />
      </div>
      <strong className="amount">{money(p.amount)}</strong>
      <dl>
        <dt>Order</dt>
        <dd className="row">
          <code>{p.id}</code>
          <CopyBtn label="Salin order" value={p.id} />
        </dd>
        <dt>Referensi</dt>
        <dd>
          <code>{p.reference || 'Menunggu sandbox'}</code>
        </dd>
        <dt>Diperbarui</dt>
        <dd>{when(p.updated_at)}</dd>
      </dl>
      {p.reason && <p className="warn">{p.reason}</p>}
      {p.status === 'pending' ? (
        <>
          {midtrans && p.url && (
            <>
              <img
                className="receipt-qr"
                src={p.url}
                alt="QR pembayaran Midtrans Sandbox"
                width="240"
                height="240"
                referrerPolicy="no-referrer"
              />
              <p>Salin tautan gambar QR dan tempel di simulator Midtrans. Gunakan transaksi uji.</p>
            </>
          )}
          {p.url && (
            <div className="url">
              <a href={p.url} rel="noreferrer" target="_blank">
                {p.url}
              </a>
              <CopyBtn
                value={p.url}
                label={midtrans ? 'Salin tautan gambar QR' : 'Salin tautan pembayaran'}
              />
            </div>
          )}
          {p.mode === 'demo' && cfg.payment === 'demo' ? (
            <>
              <p>Saldo uji akan bertambah setelah webhook diverifikasi. Tidak ada uang yang berpindah.</p>
              <button
                className="primary wide"
                disabled={busy}
                onClick={() => run(() => api('payments/' + p.id + '/simulate', {}))}
              >
                {busy ? 'Memverifikasi…' : 'Simulasikan pembayaran'}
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
                  Buka simulator Midtrans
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
                  {busy ? 'Memeriksa status…' : 'Periksa status di Midtrans'}
                </button>
              )}
              {checked?.status === 'pending' && <p role="status">Midtrans masih menunggu pembayaran.</p>}
            </>
          ) : (
            p.url && (
              <a className="primary wide" href={p.url} target="_blank" rel="noreferrer">
                Buka pembayaran
              </a>
            )
          )}
        </>
      ) : p.status === 'completed' ? (
        <>
          <p className="notice row" role="status">
            <Check />
            Pembayaran terverifikasi. Saldo sudah masuk.
          </p>
          <a className="primary wide" href="#ai/pemulihan">
            Uji pemulihan hasil AI
          </a>
        </>
      ) : (
        <p>Pesanan ini sudah ditutup. Buat top-up baru di Saldo.</p>
      )}
      <a className="subtle wide" href="#saldo">
        Kembali ke saldo
      </a>
    </section>
  )
}
export default function Saldo({ d, cfg, run, busy, path }: Props) {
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
        {error || 'Memuat pembayaran…'}{' '}
        <a className="text" href="#saldo">
          Kembali ke saldo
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
          <h2>Saldo tersedia</h2>
          <strong className={'amount' + (d.available >= 1000000 ? ' long' : '')} aria-live="polite">
            {money(d.available)}
          </strong>
          <div className="walletfoot">
            <div>
              Dicadangkan<b>{money(d.reserved)}</b>
            </div>
            <div>
              Total saldo<b>{money(d.balance)}</b>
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
            <h2>Top-up saldo</h2>
            <span className="row muted">
              <QrCode /> QRIS
            </span>
          </div>
          <label htmlFor="value">Nominal</label>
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
            {busy ? 'Membuat order…' : 'Buat top-up'}
          </button>
        </form>
      </div>
      {last && (
        <a className="last between" href={'#bayar/' + last.id}>
          <span className="row">
            <Clock />
            Pembayaran terakhir <b>{money(last.amount)}</b>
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
          Periksa {d.recovery.attention} pengiriman AI yang tertunda
        </a>
      )}
      <section className="history">
        <div className="between">
          <h2>Riwayat saldo</h2>
          <div className="switch">
            <button aria-pressed={!orders} onClick={() => setOrders(false)}>
              Transaksi
            </button>
            <button aria-pressed={orders} onClick={() => setOrders(true)}>
              Top-up
            </button>
          </div>
        </div>
        {(d.entries.length > 0 || d.payments.length > 0) && (
          <label className="search">
            <Search />
            Cari
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={orders ? 'Order atau referensi' : 'ID, model, atau nominal'}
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
                  <b>{x.job_id ? 'AI · ' + (x.provider || cfg.model) : 'Top-up QRIS'}</b>
                  <small>
                    {when(x.created_at)} · {x.job_id || x.payment_id}
                  </small>
                </div>
                <div className="right">
                  <b className={x.job_id ? '' : 'green'}>
                    {x.amount > 0 ? '+' : '−'}
                    {money(Math.abs(x.amount))}
                  </b>
                  <small>Saldo {money(x.balance_after)}</small>
                </div>
              </a>
            ))}
        {!(orders ? payments.length : entries.length) && (
          <div className="empty">
            {q ? (
              <>
                <b>Tidak ada hasil untuk pencarian ini.</b>
                <button className="text" onClick={() => setFilter('')}>
                  Hapus pencarian
                </button>
              </>
            ) : (
              <>
                <b>{orders ? 'Belum ada top-up' : 'Belum ada transaksi'}</b>
                <p>
                  {last?.status === 'pending'
                    ? 'Buka pembayaran terakhir untuk menyelesaikan top-up.'
                    : 'Setelah pembayaran berhasil, nominal dan referensinya muncul di sini.'}
                </p>
              </>
            )}
          </div>
        )}
      </section>
    </>
  )
}
