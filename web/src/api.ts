export type Config = {
  payment: string
  sandbox_auto_approve: boolean
  ai: string
  model: string
  models: { id: string; name: string }[]
  price: number
}
type Common = { id: string; status: string; updated_at: string; reason: string }
export type Payment = Common & {
  amount: number
  reference: string
  url: string
  mode: string
  sandbox_auto_approved: boolean
}
export function paymentLabel(mode: string, lang: string) {
  if (mode === 'midtrans') return 'QRIS Midtrans Sandbox'
  if (mode === 'demo') return lang === 'id' ? 'QRIS simulasi' : 'Simulated QRIS'
  return 'QRIS SumoPod Sandbox'
}
export type Delivery = {
  status: 'queued' | 'sending' | 'unconfirmed' | 'blocked' | 'delivered'
  updated_at: string
  attempt: number
  attempts: {
    step: number
    status: string
    reason: string
    http_status: number | null
    updated_at: string
  }[]
  debit: { id: number; amount: number; created_at: string }
  result_sha256: string
  receipt: string | null
  received_at: string | null
  matches: boolean | null
}
export type Job = Common & {
  delivery_mode: string
  delivery: Delivery | null
  model: string
  scenario: string
  cost: number
  provider: string
  price: number
  category: string
  mode: string
  previous?: string
  next_id?: string
  result: string
  messages: { content: string }[]
  attempts: (Common & { provider: string; step: number; category: string })[]
}
export type Data = {
  operator: boolean
  ai_access: { granted: boolean; remaining: number } | null
  recovery: {
    cost: number
    total: number
    received: number
    attention: number
    items: {
      id: string
      status: string
      provider: string
      updated_at: string
      mode: string
      prompt: string
    }[]
  }
  email: string
  balance: number
  available: number
  reserved: number
  payments: Payment[]
  jobs: Job[]
  entries: {
    provider?: string
    id: number
    payment_id: string
    job_id: string
    amount: number
    created_at: string
    balance_after: number
  }[]
  keys: { id: string; prefix: string; created_at: string; revoked_at?: string }[]
  deployments: (Common & { name: string; health: string; action: string; template: string })[]
}
export type Boot = { config: Config; state: Data | null }
export function promptMessages(content: string, lang: string) {
  const user = { role: 'user', content }
  return lang === 'en'
    ? [
        { role: 'system', content: 'Answer in English unless the user requests another language.' },
        user,
      ]
    : [user]
}
export type Props = {
  d: Data
  cfg: Config
  run: (fn: () => Promise<unknown>) => Promise<void>
  busy: boolean
  path: string[]
}
declare global {
  interface Window {
    uptrailBoot: Promise<Boot | null>
  }
}
export class ApiError extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg)
  }
}
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
  extra: Record<string, string> = {},
): Promise<T> {
  const res = await fetch('/api/' + path, {
    signal: AbortSignal.timeout(15000),
    method,
    headers: { 'Content-Type': 'application/json', 'X-Uptrail': '1', ...extra },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!data)
    throw new ApiError(res.status, 'Server tidak mengirim data. Periksa sambungan dan coba lagi.')
  if (!res.ok) throw new ApiError(res.status, data.error?.message || 'Permintaan gagal.')
  return data
}
