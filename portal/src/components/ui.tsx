import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { backend } from '../backend'
import { DEMO_ADMIN } from '../backend/demo'

export function DemoBanner() {
  if (backend.mode !== 'demo') return null
  return <div className="demo-banner">데모 모드 — 데이터가 이 브라우저에만 저장됩니다.</div>
}

/** 데모 모드 로그인 화면 안내 + 바로 로그인 버튼 */
export function DemoLoginHelp({ kind, onPick }: { kind: 'admin' | 'employee'; onPick: (email: string, password: string) => void }) {
  if (backend.mode !== 'demo') return null
  return (
    <div className="demo-help">
      {kind === 'admin' ? (
        <>
          <p>
            데모 관리자 계정: <b>{DEMO_ADMIN.email}</b> / <b>{DEMO_ADMIN.password}</b>
          </p>
          <button type="button" className="btn" onClick={() => onPick(DEMO_ADMIN.email, DEMO_ADMIN.password)}>
            데모 관리자로 로그인
          </button>
        </>
      ) : (
        <p>
          처음이면 <b>아래 "관리자 로그인 →"</b>으로 들어가 직원을 등록한 뒤, "계정 만들기"로 그 이메일을 가입하세요. 관리자 계정은
          직원 로그인에서 거부됩니다.
        </p>
      )}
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
  help,
}: {
  title: string
  subtitle: string
  onSubmit: (email: string, password: string) => Promise<void>
  footer?: ReactNode
  help?: (fill: (email: string, password: string) => void) => ReactNode
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (em: string, pw: string) => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(em, pw)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(email, password)
  }
  const fill = (em: string, pw: string) => {
    setEmail(em)
    setPassword(pw)
    void run(em, pw)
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
        {help?.(fill)}
      </form>
    </div>
  )
}
