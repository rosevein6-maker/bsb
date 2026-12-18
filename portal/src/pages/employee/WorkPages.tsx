import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { DAY_KIND_LABEL, dowKo, nextPaidHoliday, todayKST } from '../../domain/calendar'
import { classifyMonth } from '../../domain/classify'
import {
  KIND_LABEL, OVERTIME_TASKS, STATUS_LABEL, STATUTORY_KINDS, UNIT_LABEL, canCancel, checkRequest,
} from '../../domain/requests'
import { addMonths, daysBetween, fmtHours, fmtMinutes, isoToDayMinutes, minToHhmm, monthRange } from '../../domain/time'
import type { Employee, LeaveUnit, NewRequest, RequestKind, WorkRequest } from '../../domain/types'
import { ErrorText, useLoad } from '../../components/ui'
import { ask } from '../../components/dialog'
import { useWorkCtx, type WorkCtx } from '../../components/workctx'

/* ---------------- 홈: 출퇴근 버튼 + 이번 달 요약 ---------------- */

export function EmployeeHome() {
  const { employee } = useAuth()
  const today = todayKST()
  const ym = today.slice(0, 7)
  const ctx = useWorkCtx(Number(today.slice(0, 4)))
  const data = useLoad(async () => {
    const { from, to } = monthRange(ym)
    const [records, requests, openRecs] = await Promise.all([
      backend.myRecords(from, to),
      backend.myRequests(),
      backend.myRecords(addMonths(ym, -1) + '-01', today), // 전날 밤 출근분 포함
    ])
    return { records, requests, open: openRecs.find((r) => !r.clock_out) ?? null, todayRec: openRecs.find((r) => r.work_date === today) ?? null }
  }, [ym])
  const [skipBreak, setSkipBreak] = useState(false)
  const [breakWork, setBreakWork] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (ctx.error || data.error) return <ErrorText error={ctx.error || data.error} />
  if (!ctx.data || !data.data || !employee) return <p>불러오는 중…</p>
  const c = ctx.data
  const { open, todayRec, records, requests } = data.data
  const kind = c.kindOf(today)
  const next = nextPaidHoliday(today, c.calendar)
  const month = classifyMonth({
    emp: employee, dates: daysBetween(monthRange(ym).from, today), today, kindOf: c.kindOf, policyOf: c.policyOf,
    records, approved: requests.filter((r) => r.status === 'approved'),
  })
  const pending = requests.filter((r) => r.status === 'pending').length
  const proposals = requests.filter((r) => r.status === 'reschedule_proposed').length

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
      data.reload()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const t = (iso: string, base: string) => minToHhmm(isoToDayMinutes(iso, base))

  return (
    <div className="stack">
      <section className="card clock">
        <div className="row">
          <h2>
            {today} ({dowKo(today)})
          </h2>
          <span className="spacer" />
          <span className={`tag k-${kind}`}>{DAY_KIND_LABEL[kind]}</span>
        </div>
        {open ? (
          <>
            <p className="big-time">
              출근 {t(open.clock_in, open.work_date)}
              {open.work_date !== today && <span className="muted small"> ({open.work_date})</span>}
            </p>
            <details>
              <summary className="muted small">휴게 관련 (해당할 때만)</summary>
              <label className="check">
                <input type="checkbox" checked={skipBreak} onChange={(e) => setSkipBreak(e.target.checked)} />
                정확히 4시간 근무일, 휴게시간 미사용을 요청합니다 (§8③)
              </label>
              <label>
                휴게시간 중 실제로 일한 시간(분)
                <input type="number" min={0} max={60} value={breakWork} onChange={(e) => setBreakWork(Number(e.target.value))} />
              </label>
            </details>
            <button className="btn primary huge" disabled={busy} onClick={() => act(() => backend.clockOut({ skipBreak, breakWorkMinutes: breakWork }))}>
              퇴근
            </button>
          </>
        ) : todayRec ? (
          <p className="big-time">
            {t(todayRec.clock_in, today)} ~ {todayRec.clock_out ? t(todayRec.clock_out, today) : ''}{' '}
            <span className="muted small">오늘 기록 완료</span>
          </p>
        ) : (
          <button className="btn primary huge" disabled={busy} onClick={() => act(() => backend.clockIn())}>
            출근
          </button>
        )}
        <ErrorText error={err} />
        <p className="muted small">버튼을 누른 서버 시각으로 기록됩니다. 잘못 눌렀거나 빠뜨렸으면 정정 신청을 하세요.</p>
      </section>

      {(month.sum.missing.length > 0 || proposals > 0) && (
        <section className="card notice-card">
          {month.sum.missing.length > 0 && (
            <p>
              출퇴근 기록이 없는 근무일 {month.sum.missing.length}일:{' '}
              {month.sum.missing.map((d) => (
                <Link key={d} to={`/request?kind=correction&date=${d}`} className="chip">
                  {d.slice(5)}
                </Link>
              ))}
            </p>
          )}
          {proposals > 0 && (
            <p>
              휴가 시기변경 제안 {proposals}건 — <Link to="/records">내 기록에서 확인</Link>
            </p>
          )}
        </section>
      )}

      <section className="card">
        <h2>이번 달 근로시간 ({ym})</h2>
        <div className="mini-stats">
          <Stat label="실근로" v={fmtHours(month.sum.work)} />
          <Stat label="연장(평일+토)" v={fmtHours(month.sum.T)} />
          <Stat label="휴일근로" v={fmtHours(month.sum.holidayWork)} />
          <Stat label="야간" v={fmtHours(month.sum.night)} />
          <Stat label="지각·조퇴" v={fmtMinutes(month.sum.late + month.sum.early)} />
          <Stat label="휴가 사용" v={`${month.sum.leaveDays}일`} />
        </div>
        <p className="muted small">
          시간만 표시합니다. 대기 중인 신청 {pending}건 · <Link to="/records">자세히</Link>
        </p>
      </section>

      <section className="card">
        <div className="row wrap">
          <Link className="btn" to="/request?kind=leave">휴가·반차</Link>
          <Link className="btn" to="/request?kind=overtime">초과근로</Link>
          <Link className="btn" to="/request?kind=late">지각·조퇴·결근</Link>
          <Link className="btn" to="/request?kind=correction">출퇴근 정정</Link>
        </div>
      </section>

      {next && (
        <p className="muted small center">
          다음 유급휴일: {next.date} ({dowKo(next.date)}) {next.name}
        </p>
      )}
    </div>
  )
}

function Stat({ label, v }: { label: string; v: string }) {
  return (
    <div className="mini-stat">
      <div className="muted small">{label}</div>
      <div className="v">{v}</div>
    </div>
  )
}

/* ---------------- 신청 ---------------- */

const EMP_KINDS: RequestKind[] = ['leave', 'overtime', 'late', 'early_leave', 'absence', 'correction', 'unpaid_leave', 'statutory_leave']

function emptyRequest(kind: RequestKind, date: string): NewRequest {
  return {
    kind, subkind: null, date_from: date, date_to: date, unit: kind === 'leave' ? 'DAY' : null,
    start_time: kind === 'overtime' ? '18:00' : null, end_time: kind === 'overtime' ? '20:00' : null, end_next_day: false,
    minutes: 0, reason: '', timing: null, leave_class: null,
    details: kind === 'correction' ? { clock_in: '09:00', clock_out: '18:00' } : {}, warnings: [],
  }
}

export function RequestPage() {
  const { employee } = useAuth()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const today = todayKST()
  const initialKind = (EMP_KINDS.includes(sp.get('kind') as RequestKind) ? sp.get('kind') : 'leave') as RequestKind
  const [r, setR] = useState<NewRequest>(() => emptyRequest(initialKind, sp.get('date') ?? today))
  const ctx = useWorkCtx(Number(today.slice(0, 4)))
  const mine = useLoad(() => backend.myRequests())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const checked = useMemo(() => {
    if (!ctx.data || !mine.data || !employee) return null
    return checkRequest(r, { emp: employee, today, kindOf: ctx.data.kindOf, policyOf: ctx.data.policyOf, existing: mine.data })
  }, [r, ctx.data, mine.data, employee, today])

  if (ctx.error || mine.error) return <ErrorText error={ctx.error || mine.error} />
  if (!checked || !employee) return <p>불러오는 중…</p>

  const set = (patch: Partial<NewRequest>) => setR((x) => ({ ...x, ...patch }))
  const setD = (patch: NewRequest['details']) => setR((x) => ({ ...x, details: { ...x.details, ...patch } }))
  const single = r.kind !== 'leave' && r.kind !== 'unpaid_leave' && r.kind !== 'statutory_leave' && r.kind !== 'absence'
  const halfOnly = r.kind === 'leave' && r.unit !== 'DAY'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (checked.errors.length) return
    setBusy(true)
    setErr(null)
    try {
      await backend.submitRequest(checked.request)
      nav('/records?submitted=1')
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit} aria-label="신청서">
      <h1>신청</h1>
      <div className="seg">
        {EMP_KINDS.map((k) => (
          <button type="button" key={k} className={r.kind === k ? 'on' : ''} onClick={() => setR(emptyRequest(k, r.date_from))}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <section className="card stack">
        {r.kind === 'leave' && (
          <div className="seg small">
            {(Object.keys(UNIT_LABEL) as LeaveUnit[]).map((u) => (
              <button type="button" key={u} className={r.unit === u ? 'on' : ''} onClick={() => set({ unit: u, date_to: u === 'DAY' ? r.date_to : r.date_from })}>
                {UNIT_LABEL[u]}
              </button>
            ))}
          </div>
        )}
        {r.kind === 'statutory_leave' && (
          <label>
            종류
            <select value={r.subkind ?? ''} onChange={(e) => set({ subkind: e.target.value || null })}>
              <option value="">선택</option>
              {Object.entries(STATUTORY_KINDS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
        )}
        <div className="row wrap">
          <label className="grow">
            {single || halfOnly ? '날짜' : '시작일'}
            <input
              type="date"
              value={r.date_from}
              onChange={(e) => set({ date_from: e.target.value, date_to: single || halfOnly || r.date_to < e.target.value ? e.target.value : r.date_to })}
              required
            />
          </label>
          {!(single || halfOnly) && (
            <label className="grow">
              종료일
              <input type="date" value={r.date_to} min={r.date_from} onChange={(e) => set({ date_to: e.target.value })} required />
            </label>
          )}
        </div>
        {r.kind === 'leave' && r.unit !== 'DAY' && (
          <p className="muted small">
            {r.unit === 'HALF_AM' ? '오전 09:00~13:00 휴가, 14:00 출근' : '오후 14:00~18:00 휴가, 13:00 퇴근'} (결정 2)
          </p>
        )}
        {r.kind === 'overtime' && (
          <>
            <div className="row wrap">
              <label className="grow">
                시작
                <input type="time" value={r.start_time ?? ''} onChange={(e) => set({ start_time: e.target.value })} required />
              </label>
              <label className="grow">
                종료
                <input type="time" value={r.end_time ?? ''} onChange={(e) => set({ end_time: e.target.value })} required />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={r.end_next_day} onChange={(e) => set({ end_next_day: e.target.checked })} /> 종료가 다음 날
            </label>
            <fieldset className="checks">
              <legend className="muted small">포함 업무 (§9⑤)</legend>
              {OVERTIME_TASKS.map((t) => (
                <label className="check" key={t}>
                  <input
                    type="checkbox"
                    checked={r.details.tasks?.includes(t) ?? false}
                    onChange={(e) => setD({ tasks: e.target.checked ? [...(r.details.tasks ?? []), t] : (r.details.tasks ?? []).filter((x) => x !== t) })}
                  />
                  {t}
                </label>
              ))}
            </fieldset>
            {employee.emp_type === 'part_time' && (
              <label className="check">
                <input type="checkbox" checked={!!r.details.part_time_consent} onChange={(e) => setD({ part_time_consent: e.target.checked })} />
                본인 동의하에 초과근로합니다 (§9③)
              </label>
            )}
            {r.date_from >= today && (
              <div className="seg small">
                <button type="button" className={r.timing !== 'post' ? 'on' : ''} onClick={() => set({ timing: 'pre' })}>사전 신청</button>
                <button type="button" className={r.timing === 'post' ? 'on' : ''} onClick={() => set({ timing: 'post' })}>사후 보고(긴급)</button>
              </div>
            )}
          </>
        )}
        {(r.kind === 'late' || r.kind === 'early_leave') && (
          <label>
            {r.kind === 'late' ? '출근 예정 시각' : '퇴근 예정 시각'}
            <input type="time" value={r.details.expected_time ?? ''} onChange={(e) => setD({ expected_time: e.target.value })} required />
          </label>
        )}
        {r.kind === 'unpaid_leave' && (
          <label>
            복귀 예정일
            <input type="date" value={r.details.return_date ?? ''} onChange={(e) => setD({ return_date: e.target.value })} required />
          </label>
        )}
        {r.kind === 'correction' && (
          <>
            <div className="row wrap">
              <label className="grow">
                출근
                <input type="time" value={r.details.clock_in ?? ''} onChange={(e) => setD({ clock_in: e.target.value })} required />
              </label>
              <label className="grow">
                퇴근
                <input type="time" value={r.details.clock_out ?? ''} onChange={(e) => setD({ clock_out: e.target.value })} required />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={!!r.details.out_next_day} onChange={(e) => setD({ out_next_day: e.target.checked })} /> 퇴근이 다음 날
            </label>
            <label className="check">
              <input type="checkbox" checked={!!r.details.skip_break} onChange={(e) => setD({ skip_break: e.target.checked })} /> 정확히 4시간 근무, 휴게 미사용 요청
            </label>
            <label>
              휴게 중 근무(분)
              <input type="number" min={0} max={60} value={r.details.break_work_minutes ?? 0} onChange={(e) => setD({ break_work_minutes: Number(e.target.value) })} />
            </label>
          </>
        )}
        <label>
          사유{r.kind === 'leave' ? ' (선택)' : ''}
          <textarea value={r.reason} onChange={(e) => set({ reason: e.target.value })} rows={2} />
        </label>
        <div className="day-hint muted small">
          {r.date_from && ctx.data && `${r.date_from}(${dowKo(r.date_from)}) ${DAY_KIND_LABEL[ctx.data.kindOf(r.date_from)]} ${ctx.data.dayName(r.date_from)}`}
          {checked.request.minutes > 0 && ` · ${r.kind === 'leave' ? '사용' : '예정'} ${fmtMinutes(checked.request.minutes)}`}
          {r.kind === 'leave' && checked.request.leave_class && ` · ${checked.request.leave_class === 'legal' ? '법정 연차' : '약정휴가'}`}
        </div>
      </section>
      {checked.errors.length > 0 && (
        <ul className="errors" role="alert">
          {checked.errors.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      {checked.warnings.length > 0 && (
        <ul className="warnings">
          {checked.warnings.map((x) => <li key={x}>{x}</li>)}
        </ul>
      )}
      <ErrorText error={err} />
      <button className="btn primary" disabled={busy || checked.errors.length > 0}>
        {r.kind === 'late' || r.kind === 'early_leave' || r.kind === 'absence' ? '통지하기' : '신청하기'}
      </button>
    </form>
  )
}

/* ---------------- 내 기록 ---------------- */

export function MyRecordsPage() {
  const { employee } = useAuth()
  const today = todayKST()
  const [sp] = useSearchParams()
  const [ym, setYm] = useState(today.slice(0, 7))
  const ctx = useWorkCtx(Number(ym.slice(0, 4)))
  const data = useLoad(async () => {
    const { from, to } = monthRange(ym)
    const [records, requests] = await Promise.all([backend.myRecords(from, to), backend.myRequests()])
    return { records, requests }
  }, [ym])
  const [err, setErr] = useState<string | null>(null)
  if (ctx.error || data.error) return <ErrorText error={ctx.error || data.error} />
  if (!ctx.data || !data.data || !employee) return <p>불러오는 중…</p>

  const act = async (fn: () => Promise<void>) => {
    setErr(null)
    try {
      await fn()
      data.reload()
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <div className="stack">
      {sp.get('submitted') && <p className="ok">신청을 제출했습니다.</p>}
      <MonthTable emp={employee} ym={ym} setYm={setYm} ctx={ctx.data} records={data.data.records} requests={data.data.requests} today={today} />
      <section className="card">
        <h2>내 신청</h2>
        <ErrorText error={err} />
        <RequestList
          requests={data.data.requests}
          actions={(r) => (
            <>
              {r.status === 'reschedule_proposed' && (
                <>
                  <button className="btn small primary" onClick={() => act(() => backend.respondProposal(r.id, true))}>변경 수락</button>{' '}
                  <button className="btn small" onClick={() => act(() => backend.respondProposal(r.id, false))}>거절(신청 취소)</button>{' '}
                </>
              )}
              {canCancel(r) && (
                <button className="btn small danger" onClick={async () => (await ask('신청을 취소할까요?')) && act(() => backend.cancelRequest(r.id))}>취소</button>
              )}
            </>
          )}
        />
      </section>
    </div>
  )
}

/** 월별 일자 표 (직원·관리자 공용, 시간만 표시) */
export function MonthTable({
  emp, ym, setYm, ctx, records, requests, today,
}: {
  emp: Employee
  ym: string
  setYm: (ym: string) => void
  ctx: WorkCtx
  records: Parameters<typeof classifyMonth>[0]['records']
  requests: WorkRequest[]
  today: string
}) {
  const { from, to } = monthRange(ym)
  const approved = requests.filter((r) => r.status === 'approved' && r.employee_id === emp.id)
  const { days, sum } = classifyMonth({ emp, dates: daysBetween(from, to), today, kindOf: ctx.kindOf, policyOf: ctx.policyOf, records, approved })
  const t = (iso: string | null | undefined, base: string) => (iso ? minToHhmm(isoToDayMinutes(iso, base)) + (isoToDayMinutes(iso, base) >= 1440 ? '+1' : '') : '')
  const onDay = (d: string) =>
    requests.filter((r) => r.employee_id === emp.id && r.date_from <= d && d <= r.date_to && r.status !== 'cancelled' && r.status !== 'rejected')
  return (
    <section className="card">
      <div className="row">
        <button className="btn small" onClick={() => setYm(addMonths(ym, -1))} aria-label="이전 달">◀</button>
        <h2 className="grow center">{ym} 근태</h2>
        <button className="btn small" onClick={() => setYm(addMonths(ym, 1))} aria-label="다음 달">▶</button>
      </div>
      <div className="mini-stats">
        <div className="mini-stat"><div className="muted small">실근로</div><div className="v">{fmtHours(sum.work)}</div></div>
        <div className="mini-stat"><div className="muted small">연장 T</div><div className="v">{fmtHours(sum.T)}</div></div>
        <div className="mini-stat"><div className="muted small">휴일근로</div><div className="v">{fmtHours(sum.holidayWork)}</div></div>
        <div className="mini-stat"><div className="muted small">야간</div><div className="v">{fmtHours(sum.night)}</div></div>
        <div className="mini-stat"><div className="muted small">지각/조퇴</div><div className="v">{sum.late}/{sum.early}분</div></div>
        <div className="mini-stat"><div className="muted small">휴가/무급</div><div className="v">{sum.leaveDays}/{sum.unpaidFullDays}일</div></div>
      </div>
      <table className="table compact">
        <thead>
          <tr><th>일</th><th>구분</th><th>출근</th><th>퇴근</th><th>근로</th><th>연장</th><th>휴일</th><th>야간</th><th>지각/조퇴</th><th>신청</th></tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const reqs = onDay(d.date)
            const missing = sum.missing.includes(d.date)
            return (
              <tr key={d.date} className={missing ? 'row-missing' : d.kind !== 'workday' ? 'row-off' : ''}>
                <td>{d.date.slice(8)}({dowKo(d.date)})</td>
                <td className="small">{ctx.dayName(d.date) || DAY_KIND_LABEL[d.kind]}</td>
                <td>{t(d.record?.clock_in, d.date)}{d.record?.source === 'correction' && <span className="muted small"> 정정</span>}{d.record?.in_office && <span title="사무실 IP">🏢</span>}</td>
                <td>{t(d.record?.clock_out, d.date)}</td>
                <td>{d.work ? fmtHours(d.work) : ''}</td>
                <td>{d.weekdayOT + d.offdayWork ? fmtHours(d.weekdayOT + d.offdayWork) : ''}</td>
                <td>{d.holidayWork ? fmtHours(d.holidayWork) : ''}</td>
                <td>{d.night ? fmtHours(d.night) : ''}</td>
                <td>{d.late || d.early ? `${d.late}/${d.early}분` : ''}{d.breakShort > 0 && <span className="warn-dot" title={`휴게 ${d.breakShort}분 부족`}>휴게!</span>}</td>
                <td className="small">
                  {missing && <span className="tag k-company_closure">미기록</span>}{' '}
                  {reqs.map((r) => (
                    <span key={r.id} className={`tag st-${r.status}`}>
                      {r.kind === 'leave' ? UNIT_LABEL[r.unit ?? 'DAY'] : KIND_LABEL[r.kind]}
                      {r.status !== 'approved' ? `(${STATUS_LABEL[r.status]})` : ''}
                    </span>
                  ))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export function requestSummary(r: WorkRequest): string {
  const date = r.date_from === r.date_to ? r.date_from : `${r.date_from} ~ ${r.date_to}`
  const parts = [date]
  if (r.kind === 'leave') parts.push(UNIT_LABEL[r.unit ?? 'DAY'], r.leave_class === 'legal' ? '법정 연차' : '약정휴가')
  if (r.kind === 'statutory_leave' && r.subkind) parts.push(STATUTORY_KINDS[r.subkind] ?? r.subkind)
  if (r.kind === 'overtime') parts.push(`${r.start_time}~${r.end_time}${r.end_next_day ? '(+1)' : ''}`, fmtMinutes(r.minutes), r.timing === 'post' ? '사후 보고' : '사전 신청')
  if (r.kind === 'correction') parts.push(`${r.details.clock_in}~${r.details.clock_out}${r.details.out_next_day ? '(+1)' : ''}`)
  if ((r.kind === 'late' || r.kind === 'early_leave') && r.details.expected_time) parts.push(`예정 ${r.details.expected_time}`)
  if (r.kind === 'unpaid_leave' && r.details.return_date) parts.push(`복귀 ${r.details.return_date}`)
  if ((r.kind === 'late' || r.kind === 'early_leave' || r.kind === 'absence') && r.timing === 'post') parts.push('사후 통지')
  return parts.join(' · ')
}

export function RequestList({ requests, actions, nameOf }: { requests: WorkRequest[]; actions?: (r: WorkRequest) => React.ReactNode; nameOf?: (id: string) => string }) {
  if (requests.length === 0) return <p className="muted">신청 내역이 없습니다.</p>
  return (
    <ul className="req-list">
      {requests.map((r) => (
        <li key={r.id} className="req">
          <div className="row wrap">
            {nameOf && <strong>{nameOf(r.employee_id)}</strong>}
            <strong>{KIND_LABEL[r.kind]}</strong>
            <span className={`tag st-${r.status}`}>{STATUS_LABEL[r.status]}</span>
            <span className="small">{requestSummary(r)}</span>
          </div>
          {r.reason && <div className="small">사유: {r.reason}</div>}
          {r.details.tasks?.length ? <div className="small muted">포함 업무: {r.details.tasks.join(', ')}</div> : null}
          {r.status === 'reschedule_proposed' && (
            <div className="small notice">
              시기변경 제안: {r.proposed_from}{r.proposed_to !== r.proposed_from ? ` ~ ${r.proposed_to}` : ''} — {r.decision_note}
            </div>
          )}
          {r.original_from && <div className="small muted">원 신청일 {r.original_from} → 회사 사유로 변경</div>}
          {r.decision_note && r.status !== 'reschedule_proposed' && <div className="small muted">처리 메모: {r.decision_note}</div>}
          {r.warnings.length > 0 && <ul className="warnings small">{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          {actions && <div className="row">{actions(r)}</div>}
        </li>
      ))}
    </ul>
  )
}
