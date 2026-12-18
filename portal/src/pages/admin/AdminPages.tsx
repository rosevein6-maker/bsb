import { useState, type FormEvent } from 'react'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { EMP_TYPE_LABEL, isOwnerAdmin } from '../../domain/access'
import { DAY_KIND_LABEL, dowKo, todayKST } from '../../domain/calendar'
import { HEADCOUNT_EFFECTS, policyAt } from '../../domain/policy'
import type { CalendarDay, DayKind, EmpType, Employee, EmployeeInput, Policy } from '../../domain/types'
import { fixedOtAmount, formatHourly, formatWon, hourlyWage, monthlyOrdinaryWage } from '../../domain/wage'
import { ErrorText, useLoad } from '../../components/ui'
import { ask, notify } from '../../components/dialog'

/* ---------------- 직원 명부 ---------------- */

const EMPTY_EMP: EmployeeInput = {
  name: '',
  email: '',
  hire_date: todayKST(),
  leave_date: null,
  emp_type: 'regular',
  is_worker: true,
  weekly_hours: 40,
  probation_end: null,
  protected_pregnant: false,
  protected_minor: false,
}

export function EmployeesPage() {
  const { roles } = useAuth()
  const owner = isOwnerAdmin(roles)
  const { data, error, reload } = useLoad(() => backend.listEmployees())
  const [editing, setEditing] = useState<EmployeeInput | null>(null)
  return (
    <div className="stack">
      <div className="row">
        <h1>직원 명부</h1>
        <span className="spacer" />
        {owner && (
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY_EMP })}>
            + 직원 등록
          </button>
        )}
      </div>
      <ErrorText error={error} />
      {editing && (
        <EmployeeForm
          initial={editing}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      <table className="table">
        <thead>
          <tr>
            <th>이름</th>
            <th>이메일</th>
            <th>입사일</th>
            <th>고용형태</th>
            <th>주 소정</th>
            <th>계정</th>
            <th>상태</th>
            {owner && <th />}
          </tr>
        </thead>
        <tbody>
          {data?.map((e) => (
            <tr key={e.id}>
              <td>{e.name}</td>
              <td>{e.email}</td>
              <td>{e.hire_date}</td>
              <td>{EMP_TYPE_LABEL[e.emp_type]}</td>
              <td>{e.weekly_hours}h</td>
              <td>{e.user_id ? '가입됨' : <span className="muted">미가입</span>}</td>
              <td>{!e.is_worker ? '비근로자' : e.leave_date ? `퇴사 ${e.leave_date}` : '재직'}</td>
              {owner && (
                <td>
                  <button className="btn small" onClick={() => setEditing({ ...e })}>
                    수정
                  </button>
                </td>
              )}
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <td colSpan={8} className="muted">
                등록된 직원이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function EmployeeForm({ initial, onCancel, onSaved }: { initial: EmployeeInput; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState<EmployeeInput>(initial)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof EmployeeInput>(k: K, v: EmployeeInput[K]) => setF((x) => ({ ...x, [k]: v }))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (f.leave_date && f.leave_date < f.hire_date) return setError('퇴사일이 입사일보다 빠릅니다.')
    if (f.probation_end && f.probation_end < f.hire_date) return setError('수습 종료일이 입사일보다 빠릅니다.')
    try {
      await backend.saveEmployee({ ...f, name: f.name.trim() })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <form className="card form-grid" onSubmit={submit} aria-label="직원 정보">
      <h2 className="full">{f.id ? '직원 정보 수정' : '직원 등록'}</h2>
      <label>
        이름
        <input value={f.name} onChange={(e) => set('name', e.target.value)} required />
      </label>
      <label>
        이메일 (로그인 ID)
        <input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} required />
      </label>
      <label>
        입사일
        <input type="date" value={f.hire_date} onChange={(e) => set('hire_date', e.target.value)} required />
      </label>
      <label>
        퇴사일
        <input type="date" value={f.leave_date ?? ''} onChange={(e) => set('leave_date', e.target.value || null)} />
      </label>
      <label>
        고용형태
        <select value={f.emp_type} onChange={(e) => set('emp_type', e.target.value as EmpType)}>
          {Object.entries(EMP_TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        주 소정근로시간
        <input
          type="number"
          min={1}
          max={40}
          step={0.5}
          value={f.weekly_hours}
          onChange={(e) => set('weekly_hours', Number(e.target.value))}
          required
        />
      </label>
      <label>
        수습 종료일 (최대 3개월, §7)
        <input type="date" value={f.probation_end ?? ''} onChange={(e) => set('probation_end', e.target.value || null)} />
      </label>
      <div className="checks">
        <label className="check">
          <input type="checkbox" checked={f.is_worker} onChange={(e) => set('is_worker', e.target.checked)} /> 근로자 (임원은 해제)
        </label>
        <label className="check">
          <input type="checkbox" checked={f.protected_pregnant} onChange={(e) => set('protected_pregnant', e.target.checked)} /> 임산부
        </label>
        <label className="check">
          <input type="checkbox" checked={f.protected_minor} onChange={(e) => set('protected_minor', e.target.checked)} /> 연소자
        </label>
      </div>
      <ErrorText error={error} />
      <div className="row full">
        <button className="btn primary">저장</button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}

/* ---------------- 근로조건·임금 (대표 전용) ---------------- */

export function WagesPage() {
  const emps = useLoad(() => backend.listEmployees())
  const [empId, setEmpId] = useState<string>('')
  const workers = (emps.data ?? []).filter((e) => e.is_worker)
  const selected = workers.find((e) => e.id === empId) ?? workers[0]
  return (
    <div className="stack">
      <h1>근로조건·임금</h1>
      <p className="muted">
        적용 시작일별로 추가만 합니다(수정·삭제 없음). 직원 앱에는 금액이 표시되지 않습니다.
      </p>
      <ErrorText error={emps.error} />
      {workers.length === 0 ? (
        <p className="muted">먼저 직원 명부에 근로자를 등록하세요.</p>
      ) : (
        <>
          <label className="inline">
            직원
            <select value={selected?.id} onChange={(e) => setEmpId(e.target.value)}>
              {workers.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          {selected && <WageTerms emp={selected} />}
        </>
      )}
    </div>
  )
}

function WageTerms({ emp }: { emp: Employee }) {
  const { data, error, reload } = useLoad(() => backend.listWageTerms(emp.id), [emp.id])
  const policies = useLoad(() => backend.listPolicyVersions())
  const [from, setFrom] = useState(todayKST())
  const [base, setBase] = useState(0)
  const [allow, setAllow] = useState(0)
  const [hours, setHours] = useState(209)
  const [otOn, setOtOn] = useState(true)
  const [otHours, setOtHours] = useState(30)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const pol = policies.data ? policyAt(policies.data, from)?.data : undefined
  const rate = pol?.overtime_rate ?? 1.5
  const unit = pol?.fixed_ot_round_unit ?? 1000
  const monthly = monthlyOrdinaryWage(base, allow)
  const w = hours > 0 ? hourlyWage(monthly, hours) : 0
  const ot = otOn && hours > 0 ? fixedOtAmount(monthly, hours, Math.round(otHours * 60), rate, unit) : 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (base <= 0) return setErr('기본급을 입력하세요.')
    try {
      await backend.addWageTerm({
        employee_id: emp.id,
        effective_from: from,
        base_pay: base,
        ordinary_allowances: allow,
        ordinary_hours: hours,
        fixed_ot_enabled: otOn,
        fixed_ot_hours: otOn ? otHours : 0,
        fixed_ot_amount: ot,
        note,
      })
      setNote('')
      reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  return (
    <>
      <form className="card form-grid" onSubmit={submit} aria-label="근로조건 추가">
        <h2 className="full">{emp.name} — 근로조건 추가</h2>
        <label>
          적용 시작일
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
        </label>
        <label>
          월 기본급(원)
          <input type="number" min={0} step={1} value={base} onChange={(e) => setBase(Number(e.target.value))} required />
        </label>
        <label>
          통상임금 산입 고정수당(원)
          <input type="number" min={0} step={1} value={allow} onChange={(e) => setAllow(Number(e.target.value))} />
        </label>
        <label>
          통상임금 기준시간 (주40h·주휴 → 209)
          <input type="number" min={1} step={0.5} value={hours} onChange={(e) => setHours(Number(e.target.value))} required />
        </label>
        <div className="checks">
          <label className="check">
            <input type="checkbox" checked={otOn} onChange={(e) => setOtOn(e.target.checked)} /> 고정연장수당 적용 (서면 약정 있음,
            §22①)
          </label>
        </div>
        {otOn && (
          <label>
            월 약정시간
            <input type="number" min={1} step={0.5} value={otHours} onChange={(e) => setOtHours(Number(e.target.value))} />
          </label>
        )}
        <label className="full">
          메모 (계약서 날짜 등)
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="calc full">
          <div>
            통상시급 = {formatWon(monthly)} ÷ {hours} = <b>{formatHourly(w)}</b>
          </div>
          {otOn && (
            <div>
              고정연장수당 = 통상시급 × {otHours}h × {rate}, {unit.toLocaleString()}원 미만 올림 = <b data-testid="ot-amount">{formatWon(ot)}</b>
            </div>
          )}
        </div>
        <ErrorText error={err} />
        <div className="row full">
          <button className="btn primary">추가</button>
        </div>
      </form>
      <ErrorText error={error} />
      <table className="table">
        <thead>
          <tr>
            <th>적용 시작일</th>
            <th>기본급</th>
            <th>산입수당</th>
            <th>기준시간</th>
            <th>통상시급</th>
            <th>고정연장</th>
            <th>메모</th>
          </tr>
        </thead>
        <tbody>
          {data?.map((t) => (
            <tr key={t.id}>
              <td>{t.effective_from}</td>
              <td>{formatWon(t.base_pay)}</td>
              <td>{formatWon(t.ordinary_allowances)}</td>
              <td>{t.ordinary_hours}</td>
              <td>{formatHourly(hourlyWage(t.base_pay + t.ordinary_allowances, t.ordinary_hours))}</td>
              <td>{t.fixed_ot_enabled ? `${t.fixed_ot_hours}h / ${formatWon(t.fixed_ot_amount)}` : '미적용'}</td>
              <td>{t.note}</td>
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <td colSpan={7} className="muted">
                등록된 근로조건이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  )
}

/* ---------------- 규정 설정 ---------------- */

const POLICY_ROWS: Array<[keyof Policy, string, (p: Policy) => string]> = [
  ['work_start', '근무시간 (§8)', (p) => `${p.work_start}~${p.work_end}, 1일 ${p.daily_minutes / 60}h, 주 ${p.weekly_minutes / 60}h`],
  ['break_default', '휴게 (§8)', (p) => `${p.break_default.join('~')} / 4h↑ ${p.break_over4h_minutes}분, 8h↑ ${p.break_over8h_minutes}분`],
  ['half_day_am', '반차 (§14, 결정 2)', (p) => `오전 ${p.half_day_am.join('~')} / 오후 ${p.half_day_pm.join('~')}`],
  ['saturday', '토요일 / 주휴일', () => '토요일 무급휴무일 / 일요일 주휴일'],
  ['leave_units', '휴가 단위 (§14)', (p) => (p.leave_units.includes('HALF_DAY') ? '1일·반일 (시간 단위 없음)' : '1일')],
  ['leave_notice_days', '휴가 사전통지 (§14②)', (p) => `${p.leave_notice_days}일 전 권장 (경고만)`],
  ['monthly_leave_max', '월차 (§11)', (p) => `1개월 개근마다 1일, 최대 ${p.monthly_leave_max}일`],
  ['annual_leave_base', '연차 (§12)', (p) => `출근율 ${p.attendance_threshold * 100}%↑ ${p.annual_leave_base}일, 법정만 가산 상한 ${p.annual_leave_cap}일`],
  ['overtime_rate', '연장 배율 (§22①)', (p) => `${p.overtime_rate}배 (인원 무관)`],
  ['fixed_ot_hours_default', '고정연장 (§22②)', (p) => `월 ${p.fixed_ot_hours_default}h, ${p.fixed_ot_round_unit.toLocaleString()}원 미만 올림, 기준 ${p.ordinary_wage_hours}h`],
  ['holiday_premium_within8', '휴일·야간 가산 (§22④)', (p) => (p.headcount_5plus ? `휴일 8h 이내 +${p.holiday_premium_within8 * 100}%, 초과 +${p.holiday_premium_over8 * 100}%, 야간 +${p.night_premium * 100}%` : '5인 미만: 가산 없음 (휴일근로는 1배)')],
  ['pay_day', '급여일 (§21)', (p) => `매월 1일~말일분, 다음 달 ${p.pay_day}일 (휴일이면 직전 영업일)`],
]

export function PolicyPage() {
  const { roles } = useAuth()
  const owner = isOwnerAdmin(roles)
  const { data, error, reload } = useLoad(() => backend.listPolicyVersions())
  const [from, setFrom] = useState(todayKST())
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  if (error) return <ErrorText error={error} />
  if (!data) return <p>불러오는 중…</p>
  const today = todayKST()
  const cur = policyAt(data, today)
  const sorted = [...data].sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at))
  const latest = sorted[0]

  const toggle = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setMsg(null)
    const base = policyAt(data, from) ?? latest
    const next = !base.data.headcount_5plus
    if (!(await ask(`${from}부터 "${next ? '5인 이상' : '5인 미만'}" 규정을 적용합니다. 계속할까요?`))) return
    try {
      await backend.addPolicyVersion(from, { ...base.data, headcount_5plus: next }, note || `5인 스위치 → ${next ? '5인 이상' : '5인 미만'}`)
      setMsg('새 규정 버전을 저장했습니다.')
      setNote('')
      reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  return (
    <div className="stack">
      <h1>규정 설정</h1>
      {cur && (
        <section className="card">
          <h2>
            오늘 적용: {cur.data.label} · {cur.data.headcount_5plus ? '5인 이상' : '5인 미만'}{' '}
            <span className="muted small">({cur.effective_from}부터)</span>
          </h2>
          <dl className="kv">
            {POLICY_ROWS.map(([k, label, fmt]) => (
              <div key={k} className="kv-row">
                <dt>{label}</dt>
                <dd>{fmt(cur.data)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {owner && (
        <form className="card" onSubmit={toggle} aria-label="5인 스위치 전환">
          <h2>5인 스위치 전환</h2>
          <p className="muted">전환일부터 아래 항목이 바뀝니다. 전환 전에 발생한 권리는 그대로 유지됩니다(부칙①③).</p>
          <ul>
            {HEADCOUNT_EFFECTS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <div className="row">
            <label className="inline">
              적용 시작일
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
            </label>
            <label className="inline grow">
              메모
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 2027-03 상시근로자 5명 도달" />
            </label>
            <button className="btn primary">전환 버전 저장</button>
          </div>
          <ErrorText error={err} />
          {msg && <p className="ok">{msg}</p>}
        </form>
      )}
      <section className="card">
        <h2>버전 이력</h2>
        <table className="table">
          <thead>
            <tr>
              <th>적용 시작일</th>
              <th>5인 스위치</th>
              <th>메모</th>
              <th>저장 시각</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((v) => (
              <tr key={v.id}>
                <td>{v.effective_from}</td>
                <td>{v.data.headcount_5plus ? '5인 이상' : '5인 미만'}</td>
                <td>{v.note}</td>
                <td className="muted small">{v.created_at.slice(0, 16).replace('T', ' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

/* ---------------- 휴일 캘린더 ---------------- */

const EDITABLE_KINDS: DayKind[] = ['paid_holiday', 'labor_day', 'company_closure', 'workday', 'unpaid_off']

export function CalendarPage() {
  const { roles } = useAuth()
  const owner = isOwnerAdmin(roles)
  const [year, setYear] = useState(Math.max(2027, Number(todayKST().slice(0, 4))))
  const { data, error, reload } = useLoad(() => backend.listCalendar(year), [year])
  const [form, setForm] = useState<CalendarDay>({ date: `${year}-01-01`, kind: 'paid_holiday', name: '', note: '' })
  const [err, setErr] = useState<string | null>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (!form.name.trim()) return setErr('이름을 입력하세요.')
    if (form.substitute_of) {
      const other = data?.find((c) => c.date === form.substitute_of)
      if (other?.kind === 'labor_day') return setErr('노동절은 대체할 수 없습니다(§10③).')
      if (!form.note.trim()) return setErr('휴일 대체는 합의 근거를 메모에 남기세요(§10③: 직원 사전 합의 또는 근로자대표 서면 합의).')
    }
    try {
      await backend.saveCalendarDay({ ...form, name: form.name.trim() })
      setForm({ ...form, name: '', note: '' })
      reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }
  const remove = async (d: CalendarDay) => {
    if (d.kind === 'labor_day') return notify('노동절은 삭제·대체할 수 없습니다(§10③).')
    if (!(await ask(`${d.date} ${d.name}을(를) 삭제할까요?`))) return
    try {
      await backend.deleteCalendarDay(d.date)
      reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }

  return (
    <div className="stack">
      <div className="row">
        <h1>휴일 캘린더</h1>
        <span className="spacer" />
        <button className="btn small" onClick={() => setYear(year - 1)}>
          ◀
        </button>
        <strong>{year}년</strong>
        <button className="btn small" onClick={() => setYear(year + 1)}>
          ▶
        </button>
      </div>
      <p className="muted">
        법정 공휴일·대체공휴일과 노동절은 모두 유급휴일입니다(결정 6). 일요일=주휴일, 토요일=무급휴무일은 자동이며, 여기에는 예외만
        등록합니다. 매년 초 정부 고시와 대조하세요.
      </p>
      {owner && (
        <form className="card row wrap" onSubmit={save} aria-label="휴일 추가">
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as DayKind })}>
            {EDITABLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {DAY_KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <input placeholder="이름 (예: 임시공휴일)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="메모 (합의 근거 등)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <label className="inline small" title="휴일 대체(§10③): 원래 휴일과 맞바꾼 근무일">
            대체 상대일
            <input type="date" value={form.substitute_of ?? ''} onChange={(e) => setForm({ ...form, substitute_of: e.target.value || null })} />
          </label>
          <button className="btn primary">추가/수정</button>
        </form>
      )}
      <ErrorText error={err || error} />
      <table className="table">
        <thead>
          <tr>
            <th>날짜</th>
            <th>요일</th>
            <th>구분</th>
            <th>이름</th>
            <th>메모</th>
            {owner && <th />}
          </tr>
        </thead>
        <tbody>
          {data?.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{dowKo(d.date)}</td>
              <td>
                <span className={`tag k-${d.kind}`}>{DAY_KIND_LABEL[d.kind]}</span>
              </td>
              <td>{d.name}</td>
              <td className="muted">
                {d.note}
                {d.substitute_of && ` (↔ ${d.substitute_of})`}
              </td>
              {owner && (
                <td>
                  <button className="btn small" onClick={() => setForm({ ...d })}>
                    수정
                  </button>{' '}
                  <button className="btn small danger" onClick={() => void remove(d)}>
                    삭제
                  </button>
                </td>
              )}
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">
                {year}년에 등록된 휴일이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

/* ---------------- 승인자 지정 ---------------- */

export function ApproversPage() {
  const { data, error, reload } = useLoad(() => backend.listRoles())
  const [email, setEmail] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const approver = data?.find((r) => r.role === 'approver')
  const admin = data?.find((r) => r.role === 'admin')
  const assign = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    try {
      await backend.assignApprover(email)
      setEmail('')
      reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }
  return (
    <div className="stack">
      <h1>승인자 지정</h1>
      <p className="muted">승인자는 대표 1인 + 지정 담당자 최대 1명입니다. 지정 담당자는 승인·정정만 하고 임금·규정은 볼 수 없습니다.</p>
      <ErrorText error={error || err} />
      <section className="card">
        <dl className="kv">
          <dt>대표</dt>
          <dd>{admin?.email ?? '-'}</dd>
          <dt>지정 담당자</dt>
          <dd>
            {approver ? (
              <>
                {approver.email}{' '}
                <button
                  className="btn small danger"
                  onClick={async () => {
                    if (!(await ask('지정 담당자를 해제할까요?'))) return
                    try {
                      await backend.removeApprover(approver.user_id)
                      reload()
                    } catch (x) {
                      setErr((x as Error).message)
                    }
                  }}
                >
                  해제
                </button>
              </>
            ) : (
              <span className="muted">없음</span>
            )}
          </dd>
        </dl>
      </section>
      {!approver && (
        <form className="card row" onSubmit={assign} aria-label="지정 담당자 지정">
          <label className="inline grow">
            가입된 계정 이메일
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <button className="btn primary">지정</button>
        </form>
      )}
    </div>
  )
}

/* ---------------- 감사 로그 ---------------- */

const ENTITY_LABEL: Record<string, string> = {
  employees: '직원 명부',
  wage_terms: '근로조건',
  policy_versions: '규정',
  calendar_days: '휴일 캘린더',
  user_roles: '역할',
}

export function AuditPage() {
  const { data, error } = useLoad(() => backend.listAudit(200))
  return (
    <div className="stack">
      <h1>감사 로그</h1>
      <p className="muted">모든 변경 내역이 자동으로 남으며 삭제할 수 없습니다(§9④).</p>
      <ErrorText error={error} />
      <table className="table">
        <thead>
          <tr>
            <th>시각</th>
            <th>변경자</th>
            <th>대상</th>
            <th>작업</th>
            <th>변경 후</th>
          </tr>
        </thead>
        <tbody>
          {data?.map((a) => (
            <tr key={a.id}>
              <td className="small">{a.at.slice(0, 19).replace('T', ' ')}</td>
              <td>{a.actor_email ?? '-'}</td>
              <td>{ENTITY_LABEL[a.entity] ?? a.entity}</td>
              <td>{a.action}</td>
              <td className="small mono">{summarize(a.after ?? a.before)}</td>
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                기록이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function summarize(v: unknown): string {
  if (!v || typeof v !== 'object') return ''
  const o = v as Record<string, unknown>
  const keys = ['name', 'email', 'date', 'effective_from', 'role', 'kind', 'note'].filter((k) => k in o)
  return keys.map((k) => `${k}=${String(o[k])}`).join(' ')
}
