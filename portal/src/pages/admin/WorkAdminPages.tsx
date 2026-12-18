import { useState, type FormEvent } from 'react'
import { backend } from '../../backend'
import { useAuth } from '../../auth/AuthContext'
import { isOwnerAdmin } from '../../domain/access'
import { dowKo, todayKST } from '../../domain/calendar'
import { classifyMonth } from '../../domain/classify'
import { allowedDecisions, isNotice, type Decision } from '../../domain/requests'
import { addMonths, daysBetween, fmtHours, monthRange } from '../../domain/time'
import type { Employee, WorkRequest } from '../../domain/types'
import { ErrorText, useLoad } from '../../components/ui'
import { ask } from '../../components/dialog'
import { useWorkCtx } from '../../components/workctx'
import { MonthTable, RequestList } from '../employee/WorkPages'

/* ---------------- 승인함 ---------------- */

export function InboxPage() {
  const { user } = useAuth()
  const today = todayKST()
  const data = useLoad(async () => {
    const [emps, reqs] = await Promise.all([backend.listEmployees(), backend.listRequests(addMonths(today.slice(0, 7), -1) + '-01')])
    return { emps, reqs }
  })
  if (data.error) return <ErrorText error={data.error} />
  if (!data.data) return <p>불러오는 중…</p>
  const { emps, reqs } = data.data
  const nameOf = (id: string) => emps.find((e) => e.id === id)?.name ?? '?'
  const pending = reqs.filter((r) => r.status === 'pending')
  const proposed = reqs.filter((r) => r.status === 'reschedule_proposed')
  const done = reqs.filter((r) => r.status !== 'pending' && r.status !== 'reschedule_proposed').slice(0, 30)
  const isMine = (r: WorkRequest) => emps.find((e) => e.id === r.employee_id)?.user_id === user?.id

  return (
    <div className="stack">
      <h1>승인함 {pending.length > 0 && <span className="badge">{pending.length}</span>}</h1>
      <section className="card">
        <h2>처리 대기</h2>
        {pending.length === 0 ? (
          <p className="muted">처리할 신청이 없습니다.</p>
        ) : (
          <ul className="req-list">
            {pending.map((r) => (
              <li key={r.id} className="req">
                <RequestList requests={[r]} nameOf={nameOf} />
                <DecisionForm r={r} mine={isMine(r)} onDone={data.reload} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {proposed.length > 0 && (
        <section className="card">
          <h2>직원 응답 대기 (시기변경 제안)</h2>
          <RequestList requests={proposed} nameOf={nameOf} />
        </section>
      )}
      <section className="card">
        <h2>최근 처리</h2>
        <RequestList requests={done} nameOf={nameOf} />
      </section>
    </div>
  )
}

function DecisionForm({ r, mine, onDone }: { r: WorkRequest; mine: boolean; onDone: () => void }) {
  const { roles } = useAuth()
  const [note, setNote] = useState('')
  const [from, setFrom] = useState(r.date_from)
  const [to, setTo] = useState(r.date_to)
  const [mode, setMode] = useState<Decision | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const decisions = allowedDecisions(r)
  if (mine && !isOwnerAdmin(roles)) return <p className="muted small">본인 신청은 대표가 처리합니다.</p>

  const go = async (d: Decision) => {
    setErr(null)
    try {
      await backend.decideRequest(r.id, d, note, d === 'propose' ? { from, to } : undefined)
      onDone()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  return (
    <div className="decision">
      {r.kind === 'overtime' && r.timing === 'post' && (
        <p className="small notice">사후 보고입니다. 승인하면 "회사 지시·묵인 아래 수행한 근로"로 확인되어 정산 대상이 됩니다(§9⑤).</p>
      )}
      {r.kind === 'leave' && r.leave_class === 'legal' && (
        <p className="small muted">법정 연차: 반려할 수 없고, 사업 운영에 막대한 지장이 있을 때만 시기변경을 제안할 수 있습니다(§14③).</p>
      )}
      {mode === 'propose' && (
        <div className="row wrap">
          <label className="inline">변경일 <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (r.unit !== 'DAY' || to < e.target.value) setTo(e.target.value) }} /></label>
          {r.unit === 'DAY' && <label className="inline">~ <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>}
        </div>
      )}
      <div className="row wrap">
        <input
          className="grow"
          placeholder={mode === 'reject' ? '반려 사유 (필수)' : mode === 'propose' ? (r.leave_class === 'legal' ? '막대한 지장 사유 (필수)' : '변경 사유 (필수)') : '메모 (선택)'}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {decisions.includes('approve') && (
          <button className="btn primary small" onClick={() => go('approve')}>{isNotice(r.kind) ? '확인' : '승인'}</button>
        )}
        {decisions.includes('reject') &&
          (mode === 'reject' ? (
            <button className="btn danger small" onClick={() => go('reject')}>반려 확정</button>
          ) : (
            <button className="btn small" onClick={() => setMode('reject')}>반려</button>
          ))}
        {decisions.includes('propose') &&
          (mode === 'propose' ? (
            <button className="btn small" onClick={() => go('propose')}>시기변경 제안</button>
          ) : (
            <button className="btn small" onClick={() => setMode('propose')}>시기변경…</button>
          ))}
      </div>
      <ErrorText error={err} />
    </div>
  )
}

/* ---------------- 팀 달력 ---------------- */

function cellCode(r: WorkRequest): string {
  if (r.kind === 'leave') return r.unit === 'DAY' ? '휴' : r.unit === 'HALF_AM' ? '오전반' : '오후반'
  return { absence: '결', unpaid_leave: '무급', suspension: '정직', statutory_leave: '법정', overtime: '연', late: '지', early_leave: '조', correction: '', leave: '' }[r.kind]
}

export function TeamCalendarPage() {
  const today = todayKST()
  const [ym, setYm] = useState(today.slice(0, 7))
  const ctx = useWorkCtx(Number(ym.slice(0, 4)))
  const data = useLoad(async () => {
    const { from, to } = monthRange(ym)
    const [emps, reqs, recs] = await Promise.all([backend.listEmployees(), backend.listRequests(from), backend.listRecords(from, to)])
    return { emps: emps.filter((e) => e.is_worker), reqs, recs }
  }, [ym])
  if (ctx.error || data.error) return <ErrorText error={ctx.error || data.error} />
  if (!ctx.data || !data.data) return <p>불러오는 중…</p>
  const { from, to } = monthRange(ym)
  const dates = daysBetween(from, to)
  const c = ctx.data
  return (
    <div className="stack">
      <div className="row">
        <h1>팀 달력</h1>
        <span className="spacer" />
        <button className="btn small" onClick={() => setYm(addMonths(ym, -1))}>◀</button>
        <strong>{ym}</strong>
        <button className="btn small" onClick={() => setYm(addMonths(ym, 1))}>▶</button>
      </div>
      <p className="muted small">휴=휴가, 오전반/오후반, 결=결근, 무급=무급휴무, 법정=법정휴가, 연=초과근로, 지/조=지각/조퇴 통지. 괄호는 승인 전. 숫자는 실근로 시간.</p>
      <div className="team-wrap">
        <table className="team">
          <thead>
            <tr>
              <th>직원</th>
              {dates.map((d) => (
                <th key={d} className={`k-${c.kindOf(d)}`} title={c.dayName(d)}>
                  {d.slice(8)}<br />{dowKo(d)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.data.emps.map((e) => (
              <tr key={e.id}>
                <th>{e.name}</th>
                {dates.map((d) => {
                  const rs = data.data!.reqs.filter((r) => r.employee_id === e.id && r.date_from <= d && d <= r.date_to && (r.status === 'approved' || r.status === 'pending' || r.status === 'reschedule_proposed'))
                  const rec = data.data!.recs.find((x) => x.employee_id === e.id && x.work_date === d)
                  const hrs = rec?.clock_out ? (Date.parse(rec.clock_out) - Date.parse(rec.clock_in)) / 3600_000 : null
                  return (
                    <td key={d} className={`k-${c.kindOf(d)}`}>
                      {rs.map((r) => {
                        const code = cellCode(r)
                        return code ? <div key={r.id} className={r.status === 'approved' ? 'code' : 'code pending'}>{r.status === 'approved' ? code : `(${code})`}</div> : null
                      })}
                      {hrs !== null && <div className="hrs">{Math.round(hrs * 10) / 10}</div>}
                      {rec && !rec.clock_out && <div className="hrs">근무중</div>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ---------------- 근태 기록 (직원별 월) ---------------- */

export function RecordsAdminPage() {
  const { roles } = useAuth()
  const owner = isOwnerAdmin(roles)
  const today = todayKST()
  const [ym, setYm] = useState(today.slice(0, 7))
  const [empId, setEmpId] = useState('')
  const ctx = useWorkCtx(Number(ym.slice(0, 4)))
  const data = useLoad(async () => {
    const { from, to } = monthRange(ym)
    const [emps, reqs, recs] = await Promise.all([backend.listEmployees(), backend.listRequests(addMonths(ym, -2) + '-01'), backend.listRecords(from, to)])
    return { emps: emps.filter((e) => e.is_worker), reqs, recs }
  }, [ym])
  if (ctx.error || data.error) return <ErrorText error={ctx.error || data.error} />
  if (!ctx.data || !data.data) return <p>불러오는 중…</p>
  const { emps, reqs, recs } = data.data
  if (emps.length === 0) return <p className="muted">직원 명부에 근로자를 먼저 등록하세요.</p>
  const emp = emps.find((e) => e.id === empId) ?? emps[0]
  const { from, to } = monthRange(ym)

  return (
    <div className="stack">
      <h1>근태 기록</h1>
      <Summary emps={emps} ym={ym} ctx={ctx.data} reqs={reqs} recs={recs} today={today} />
      <label className="inline">
        직원
        <select value={emp.id} onChange={(e) => setEmpId(e.target.value)}>
          {emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </label>
      <MonthTable emp={emp} ym={ym} setYm={setYm} ctx={ctx.data} records={recs.filter((r) => r.employee_id === emp.id && r.work_date >= from && r.work_date <= to)} requests={reqs} today={today} />
      {owner && <SuspensionForm emp={emp} onDone={data.reload} />}
    </div>
  )
}

function Summary({ emps, ym, ctx, reqs, recs, today }: { emps: Employee[]; ym: string; ctx: NonNullable<ReturnType<typeof useWorkCtx>['data']>; reqs: WorkRequest[]; recs: Parameters<typeof classifyMonth>[0]['records']; today: string }) {
  const { from, to } = monthRange(ym)
  return (
    <section className="card">
      <h2>{ym} 직원별 요약 (시간)</h2>
      <table className="table compact">
        <thead>
          <tr><th>직원</th><th>실근로</th><th>평일연장</th><th>토요일 등</th><th>T 합계</th><th title="승인된 초과근로 신청의 예정 시간 합계">승인 신청</th><th>휴일근로</th><th>(8h 초과)</th><th>야간</th><th>지각/조퇴(분)</th><th>휴가일</th><th>전일무급</th><th>미기록</th><th>휴게부족</th></tr>
        </thead>
        <tbody>
          {emps.map((e) => {
            const { sum } = classifyMonth({
              emp: e, dates: daysBetween(from, to), today, kindOf: ctx.kindOf, policyOf: ctx.policyOf,
              records: recs.filter((r) => r.employee_id === e.id), approved: reqs.filter((r) => r.employee_id === e.id && r.status === 'approved'),
            })
            const approvedOt = reqs
              .filter((r) => r.employee_id === e.id && r.kind === 'overtime' && r.status === 'approved' && r.date_from >= from && r.date_from <= to)
              .reduce((a, r) => a + r.minutes, 0)
            return (
              <tr key={e.id}>
                <td>{e.name}</td>
                <td>{fmtHours(sum.work)}</td>
                <td>{fmtHours(sum.weekdayOT)}</td>
                <td>{fmtHours(sum.offdayWork)}</td>
                <td><b>{fmtHours(sum.T)}</b></td>
                <td className={approvedOt > sum.T + sum.holidayWork ? 'warn' : ''}>{fmtHours(approvedOt)}</td>
                <td>{fmtHours(sum.holidayWork)}</td>
                <td>{fmtHours(sum.holidayOver8)}</td>
                <td>{fmtHours(sum.night)}</td>
                <td>{sum.late}/{sum.early}</td>
                <td>{sum.leaveDays}</td>
                <td>{sum.unpaidFullDays}</td>
                <td className={sum.missing.length ? 'warn' : ''}>{sum.missing.length}</td>
                <td className={sum.breakShortDays ? 'warn' : ''}>{sum.breakShortDays}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted small">T = 평일 연장 + 무급휴무일(토요일 등) 근로 — 고정연장 기준시간과 비교하는 시간입니다(§22②). 정산은 실제 출퇴근 기록 기준입니다. "승인 신청"이 실제보다 많으면(빨간색) 그날 출퇴근 기록이 빠졌을 수 있으니 정정 신청을 받으세요. 금액 정산은 4단계에서 합니다.</p>
    </section>
  )
}

function SuspensionForm({ emp, onDone }: { emp: Employee; onDone: () => void }) {
  const [from, setFrom] = useState(todayKST())
  const [to, setTo] = useState(todayKST())
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (!(await ask(`${emp.name}: ${from}~${to} 정직(무급)을 기록할까요?`))) return
    try {
      await backend.addSuspension(emp.id, from, to, note)
      setNote('')
      onDone()
    } catch (x) {
      setErr((x as Error).message)
    }
  }
  return (
    <form className="card" onSubmit={submit} aria-label="정직 입력">
      <h2>정직 입력 (대표)</h2>
      <p className="muted small">징계 절차(§29: 사유 통지·소명 기회·서면 통지)를 마친 뒤 입력합니다. 정직은 3개월 이내 무급입니다(§28②).</p>
      <div className="row wrap">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span>~</span>
        <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <input className="grow" placeholder="근거 (예: 2027-01-25 서면 통지)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn danger">정직 기록</button>
      </div>
      <ErrorText error={err} />
    </form>
  )
}

/* ---------------- 사무실 IP ---------------- */

export function OfficeIpPage() {
  const data = useLoad(async () => {
    const [ips, mine] = await Promise.all([backend.listOfficeIps(), backend.myIp()])
    return { ips, mine }
  })
  const [ip, setIp] = useState('')
  const [label, setLabel] = useState('')
  const [err, setErr] = useState<string | null>(null)
  if (data.error) return <ErrorText error={data.error} />
  if (!data.data) return <p>불러오는 중…</p>
  const add = async (value: string, lbl: string) => {
    setErr(null)
    if (!/^[0-9a-fA-F:.]+$/.test(value.trim())) return setErr('IP 주소 형식이 아닙니다.')
    try {
      await backend.saveOfficeIp({ ip: value.trim(), label: lbl.trim() })
      setIp('')
      setLabel('')
      data.reload()
    } catch (x) {
      setErr((x as Error).message)
    }
  }
  return (
    <div className="stack">
      <h1>사무실 IP</h1>
      <p className="muted">
        출퇴근 버튼을 누른 인터넷 주소(공인 IP)가 여기에 등록된 주소와 같으면 기록에 🏢 표시를 남깁니다. <b>표시만 하고 기록을 막지 않습니다</b>(결정 5). 휴대폰 데이터(LTE·5G)로 누르면 표시되지 않습니다.
      </p>
      <section className="card">
        <p>
          지금 이 기기의 공인 IP: <b>{data.data.mine ?? '알 수 없음 (데모 모드)'}</b>{' '}
          {data.data.mine && (
            <button className="btn small" onClick={() => add(data.data!.mine!, '사무실')}>이 IP를 사무실로 등록</button>
          )}
        </p>
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void add(ip, label) }}>
          <input placeholder="IP 주소" value={ip} onChange={(e) => setIp(e.target.value)} />
          <input placeholder="이름 (예: 문형동 사무실)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn primary">추가</button>
        </form>
        <ErrorText error={err} />
      </section>
      <table className="table">
        <thead><tr><th>IP</th><th>이름</th><th /></tr></thead>
        <tbody>
          {data.data.ips.map((x) => (
            <tr key={x.ip}>
              <td className="mono">{x.ip}</td>
              <td>{x.label}</td>
              <td><button className="btn small danger" onClick={async () => { await backend.removeOfficeIp(x.ip); data.reload() }}>삭제</button></td>
            </tr>
          ))}
          {data.data.ips.length === 0 && <tr><td colSpan={3} className="muted">등록된 IP가 없습니다.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

