-- 경영지원포탈 2단계: 출퇴근 기록 · 신청/승인 · 사무실 IP · 휴일 대체
-- 근거: docs/PRD_경영지원포탈.md §3 F1~F6, 결정 5

-- 휴일 대체 (§10③): 맞바꾼 날짜
alter table public.calendar_days add column substitute_of date;

create or replace function public.my_employee_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid() and is_worker limit 1
$$;

-- ------------------------------------------------------------------
-- 출퇴근 기록 (원시 사실만 저장; 휴게·연장 분류는 앱의 순수 함수가 계산)
-- ------------------------------------------------------------------
create table public.time_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  work_date date not null,
  clock_in timestamptz not null,
  clock_out timestamptz,
  skip_break boolean not null default false,
  break_work_minutes integer not null default 0 check (break_work_minutes >= 0),
  in_ip text,
  out_ip text,
  in_office boolean,
  out_office boolean,
  source text not null default 'app' check (source in ('app','correction')),
  created_at timestamptz not null default now(),
  unique (employee_id, work_date),
  check (clock_out is null or clock_out > clock_in)
);

create table public.office_ips (
  ip text primary key,
  label text not null default ''
);

-- ------------------------------------------------------------------
-- 신청
-- ------------------------------------------------------------------
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  kind text not null check (kind in ('leave','late','early_leave','absence','unpaid_leave','suspension','overtime','statutory_leave','correction')),
  subkind text,
  date_from date not null,
  date_to date not null,
  unit text check (unit in ('DAY','HALF_AM','HALF_PM')),
  start_time text,
  end_time text,
  end_next_day boolean not null default false,
  minutes integer not null default 0 check (minutes >= 0),
  reason text not null default '',
  timing text check (timing in ('pre','post')),
  leave_class text check (leave_class in ('legal','contract')),
  details jsonb not null default '{}',
  warnings text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','reschedule_proposed','cancelled')),
  created_at timestamptz not null default now(),
  decided_by_email text,
  decided_at timestamptz,
  decision_note text not null default '',
  proposed_from date,
  proposed_to date,
  original_from date,
  original_to date,
  company_caused_delay boolean not null default false,
  check (date_to >= date_from),
  check (kind <> 'leave' or unit is not null),
  check (unit is null or unit = 'DAY' or date_from = date_to) -- 반차는 하루 (§14①)
);
create index requests_emp on public.requests (employee_id, date_from);
create index requests_status on public.requests (status);

create trigger audit_time_records after insert or update or delete on public.time_records
  for each row execute function public.audit_row();
create trigger audit_requests after insert or update or delete on public.requests
  for each row execute function public.audit_row();
create trigger audit_office_ips after insert or update or delete on public.office_ips
  for each row execute function public.audit_row();

-- ------------------------------------------------------------------
-- 출퇴근 RPC (서버 시각, 접속 IP 기록 — 사무실 여부는 표시만, 결정 5)
-- ------------------------------------------------------------------
create or replace function public.request_ip() returns text
language sql stable as $$
  select nullif(trim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), '')
$$;

create or replace function public.my_ip() returns text
language sql stable security definer set search_path = public as $$ select public.request_ip() $$;
grant execute on function public.my_ip() to authenticated;

create or replace function public.clock_in() returns public.time_records
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.my_employee_id();
  v_date date := (now() at time zone 'Asia/Seoul')::date;
  v_ip text := public.request_ip();
  v_row public.time_records;
begin
  if v_emp is null then raise exception '직원 명부에 연결된 계정이 아닙니다.'; end if;
  if exists (select 1 from public.time_records where employee_id = v_emp and clock_out is null) then
    raise exception '이미 출근 처리되어 있습니다. 먼저 퇴근을 기록하세요.';
  end if;
  if exists (select 1 from public.time_records where employee_id = v_emp and work_date = v_date) then
    raise exception '오늘 출퇴근 기록이 이미 있습니다. 수정은 정정 신청을 이용하세요.';
  end if;
  insert into public.time_records (employee_id, work_date, clock_in, in_ip, in_office)
  values (v_emp, v_date, now(), v_ip, exists (select 1 from public.office_ips where ip = v_ip))
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.clock_out(p_skip_break boolean, p_break_work_minutes integer) returns public.time_records
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid := public.my_employee_id();
  v_ip text := public.request_ip();
  v_row public.time_records;
begin
  if v_emp is null then raise exception '직원 명부에 연결된 계정이 아닙니다.'; end if;
  select * into v_row from public.time_records
   where employee_id = v_emp and clock_out is null order by clock_in desc limit 1;
  if v_row.id is null then raise exception '출근 기록이 없습니다. 정정 신청으로 기록을 남기세요.'; end if;
  if now() - v_row.clock_in > interval '24 hours' then
    raise exception '출근 후 24시간이 지났습니다. 정정 신청으로 퇴근 시각을 남기세요.';
  end if;
  update public.time_records
     set clock_out = now(), skip_break = coalesce(p_skip_break, false),
         break_work_minutes = greatest(0, coalesce(p_break_work_minutes, 0)),
         out_ip = v_ip, out_office = exists (select 1 from public.office_ips where ip = v_ip)
   where id = v_row.id
  returning * into v_row;
  return v_row;
end $$;
grant execute on function public.clock_in() to authenticated;
grant execute on function public.clock_out(boolean, integer) to authenticated;

-- ------------------------------------------------------------------
-- 신청 처리 RPC
-- ------------------------------------------------------------------
create or replace function public.cancel_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.requests set status = 'cancelled'
   where id = p_id and employee_id = public.my_employee_id() and status in ('pending','reschedule_proposed');
  if not found then raise exception '취소할 수 있는 신청이 없습니다.'; end if;
end $$;

create or replace function public.respond_proposal(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  select * into r from public.requests
   where id = p_id and employee_id = public.my_employee_id() and status = 'reschedule_proposed' for update;
  if r.id is null then raise exception '시기변경 제안이 없습니다.'; end if;
  if p_accept then
    update public.requests
       set original_from = date_from, original_to = date_to,
           date_from = proposed_from, date_to = proposed_to,
           status = 'approved', company_caused_delay = true -- 회사 사유로 사용일 변경 (§15①, §16③)
     where id = p_id;
  else
    update public.requests set status = 'cancelled' where id = p_id;
  end if;
end $$;

create or replace function public.decide_request(p_id uuid, p_decision text, p_note text, p_from date, p_to date) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.requests;
  v_note text := trim(coalesce(p_note, ''));
  v_notice boolean;
  d jsonb;
begin
  if not public.is_manager() then raise exception '관리자 권한이 없습니다.'; end if;
  select * into r from public.requests where id = p_id for update;
  if r.id is null then raise exception '신청을 찾을 수 없습니다.'; end if;
  if r.status <> 'pending' then raise exception '이 신청에는 할 수 없는 처리입니다.'; end if;
  if not public.is_admin() and exists (select 1 from public.employees where id = r.employee_id and user_id = auth.uid()) then
    raise exception '본인 신청은 대표가 처리합니다.';
  end if;
  v_notice := r.kind in ('late','early_leave','absence');
  if p_decision not in ('approve','reject','propose') then raise exception '알 수 없는 처리입니다.'; end if;
  if v_notice and p_decision <> 'approve' then raise exception '이 신청에는 할 수 없는 처리입니다.'; end if;
  if p_decision = 'propose' and r.kind <> 'leave' then raise exception '이 신청에는 할 수 없는 처리입니다.'; end if;
  if p_decision = 'reject' and r.kind = 'leave' and r.leave_class = 'legal' then
    raise exception '법정 연차는 반려할 수 없습니다. 사업 운영에 막대한 지장이 있으면 시기변경만 가능합니다(§14③).';
  end if;
  if p_decision = 'reject' and v_note = '' then raise exception '반려 사유를 입력하세요.'; end if;
  if p_decision = 'propose' then
    if v_note = '' then raise exception '시기변경 사유를 입력하세요(§14③).'; end if;
    if p_from is null or p_to is null or p_to < p_from then raise exception '변경할 날짜를 입력하세요.'; end if;
  end if;

  update public.requests
     set status = case p_decision when 'approve' then 'approved' when 'reject' then 'rejected' else 'reschedule_proposed' end,
         decided_by_email = auth.jwt() ->> 'email', decided_at = now(), decision_note = v_note,
         proposed_from = case when p_decision = 'propose' then p_from end,
         proposed_to = case when p_decision = 'propose' then p_to end,
         details = case when p_decision = 'approve' and r.kind = 'overtime' and r.timing = 'post'
                        then details || '{"directed": true}'::jsonb else details end
   where id = p_id;

  -- 정정 승인 → 출퇴근 기록 반영 (원본은 감사 로그에 남는다, §9④)
  if p_decision = 'approve' and r.kind = 'correction' then
    d := r.details;
    insert into public.time_records (employee_id, work_date, clock_in, clock_out, skip_break, break_work_minutes, source)
    values (
      r.employee_id, r.date_from,
      (r.date_from + (d ->> 'clock_in')::time) at time zone 'Asia/Seoul',
      (r.date_from + (case when coalesce((d ->> 'out_next_day')::boolean, false) then 1 else 0 end) + (d ->> 'clock_out')::time) at time zone 'Asia/Seoul',
      coalesce((d ->> 'skip_break')::boolean, false),
      coalesce((d ->> 'break_work_minutes')::int, 0),
      'correction')
    on conflict (employee_id, work_date) do update
      set clock_in = excluded.clock_in, clock_out = excluded.clock_out, skip_break = excluded.skip_break,
          break_work_minutes = excluded.break_work_minutes, source = 'correction';
  end if;
end $$;

create or replace function public.add_suspension(p_employee_id uuid, p_from date, p_to date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '대표(관리자)만 할 수 있습니다'; end if;
  if trim(coalesce(p_note, '')) = '' then raise exception '징계 처분 근거(서면 통지일 등)를 메모에 남기세요.'; end if;
  if p_to < p_from then raise exception '종료일이 시작일보다 빠릅니다.'; end if;
  insert into public.requests (employee_id, kind, date_from, date_to, reason, status, decided_by_email, decided_at)
  values (p_employee_id, 'suspension', p_from, p_to, trim(p_note), 'approved', auth.jwt() ->> 'email', now());
end $$;

revoke execute on function public.cancel_request(uuid), public.respond_proposal(uuid, boolean),
  public.decide_request(uuid, text, text, date, date), public.add_suspension(uuid, date, date, text),
  public.clock_in(), public.clock_out(boolean, integer), public.my_ip() from public, anon;
grant execute on function public.cancel_request(uuid), public.respond_proposal(uuid, boolean),
  public.decide_request(uuid, text, text, date, date), public.add_suspension(uuid, date, date, text) to authenticated;

-- ------------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------------
alter table public.time_records enable row level security;
alter table public.requests enable row level security;
alter table public.office_ips enable row level security;

-- 출퇴근: 본인·관리자 조회. 쓰기는 RPC로만(서버 시각 강제)
create policy time_records_select on public.time_records for select to authenticated
  using (public.is_manager() or employee_id = public.my_employee_id());

-- 신청: 본인·관리자 조회. 직원은 본인 명의 "대기" 신청만 추가. 변경은 RPC로만
create policy requests_select on public.requests for select to authenticated
  using (public.is_manager() or employee_id = public.my_employee_id());
create policy requests_insert on public.requests for insert to authenticated
  with check (
    employee_id = public.my_employee_id() and status = 'pending' and kind <> 'suspension'
    and decided_by_email is null and decided_at is null and proposed_from is null
    and original_from is null and company_caused_delay = false
  );

-- 사무실 IP: 관리자 조회, 대표만 변경
create policy office_ips_select on public.office_ips for select to authenticated using (public.is_manager());
create policy office_ips_write on public.office_ips for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.time_records, public.requests, public.office_ips from anon;
grant select on public.time_records to authenticated;
grant select, insert on public.requests to authenticated;
grant select, insert, update, delete on public.office_ips to authenticated;
