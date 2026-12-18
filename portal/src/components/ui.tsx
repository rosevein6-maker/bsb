import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { backend } from '../backend'
import { DEMO_ADMIN } from '../backend/demo'

export function DemoBanner() {
  if (backend.mode !== 'demo') return null
  return (
    <div className="demo-banner">
      데모 모드 — 데이터가 이 브라우저에만 저장됩니다. (관리자 데모 계정: {DEMO_ADMIN.email} / {DEMO_ADMIN.password})
    </div>
  )
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null
}

/** 비동기 데이터 로드 훅. reload()로 다시 불러온다. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    fn()
      .then((d) => alive && (setData(d), setError(null)))
      .catch((e: Error) => alive && setError(e.message))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { data, error, reload: () => setTick((t) => t + 1) }
}

export function LoginForm({
  title,
  subtitle,
  onSubmit,
  footer,
}: {
  title: string
  subtitle: string
  onSubmit: (email: string, password: string) => Promise<void>
  footer?: ReactNode
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await onSubmit(email, password)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="center-card">
      <form className="card" onSubmit={submit}>
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>
        <label>
          이메일
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          비밀번호
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        <ErrorText error={error} />
        <button className="btn primary" disabled={busy}>
          {busy ? '확인 중…' : '로그인'}
        </button>
        {footer}
      </form>
    </div>
  )
}
