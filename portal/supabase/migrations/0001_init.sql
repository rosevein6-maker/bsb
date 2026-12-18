-- 경영지원포탈 1단계: 직원 명부 · 역할 · 근로조건 · 규정 버전 · 휴일 캘린더 · 감사 로그
-- 근거: docs/PRD_경영지원포탈.md §2.1, §3 F6·F11·F12, §4, §7, §10

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------
-- 테이블
-- ------------------------------------------------------------------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  email text not null,
  hire_date date not null,
  leave_date date,
  emp_type text not null default 'regular' check (emp_type in ('regular','fixed_term','part_time')),
  is_worker boolean not null default true,
  weekly_hours numeric(4,1) not null default 40 check (weekly_hours > 0 and weekly_hours <= 40),
  probation_end date,
  protected_pregnant boolean not null default false,
  protected_minor boolean not null default false,
  created_at timestamptz not null default now(),
  check (leave_date is null or leave_date >= hire_date),
  check (probation_end is null or probation_end >= hire_date)
);
create unique index employees_email_key on public.employees (lower(email));

create table public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','approver')),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);
-- 대표(admin) 1명, 지정 담당자(approver) 최대 1명 (결정 4)
create unique index user_roles_one_per_role on public.user_roles (role);

create table public.wage_terms (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  effective_from date not null,
  base_pay integer not null check (base_pay >= 0),
  ordinary_allowances integer not null default 0 check (ordinary_allowances >= 0),
  ordinary_hours numeric(6,2) not null default 209 check (ordinary_hours > 0),
  fixed_ot_enabled boolean not null default false,
  fixed_ot_hours numeric(5,2) not null default 0 check (fixed_ot_hours >= 0),
  fixed_ot_amount integer not null default 0 check (fixed_ot_amount >= 0),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index wage_terms_emp on public.wage_terms (employee_id, effective_from desc);

create table public.policy_versions (
  id uuid primary key default gen_random_uuid(),
  effective_from date not null,
  data jsonb not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table public.calendar_days (
  date date primary key,
  kind text not null check (kind in ('workday','unpaid_off','weekly_holiday','paid_holiday','labor_day','company_closure')),
  name text not null,
  note text not null default ''
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  entity text not null,
  entity_id text,
  action text not null,
  before jsonb,
  after jsonb
);
create index audit_logs_at on public.audit_logs (at desc);

-- ------------------------------------------------------------------
-- 권한 도우미 (RLS 재귀를 피하려고 security definer)
-- ------------------------------------------------------------------
create or replace function public.has_role(p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = p_role)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$ select public.has_role('admin') $$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('admin') or public.has_role('approver')
$$;

-- ------------------------------------------------------------------
-- 감사 로그 트리거 (§9④, F12)
-- ------------------------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id text;
begin
  v_id := coalesce(
    to_jsonb(coalesce(new, old)) ->> 'id',
    to_jsonb(coalesce(new, old)) ->> 'date',
    to_jsonb(coalesce(new, old)) ->> 'user_id');
  insert into public.audit_logs(actor_id, actor_email, entity, entity_id, action, before, after)
  values (auth.uid(), auth.jwt() ->> 'email', tg_table_name, v_id, tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

create trigger audit_employees after insert or update or delete on public.employees
  for each row execute function public.audit_row();
create trigger audit_user_roles after insert or update or delete on public.user_roles
  for each row execute function public.audit_row();
create trigger audit_wage_terms after insert or update or delete on public.wage_terms
  for each row execute function public.audit_row();
create trigger audit_policy_versions after insert or update or delete on public.policy_versions
  for each row execute function public.audit_row();
create trigger audit_calendar_days after insert or update or delete on public.calendar_days
  for each row execute function public.audit_row();

-- 노동절은 삭제·다른 구분으로 변경 불가 (§10③)
create or replace function public.protect_labor_day() returns trigger
language plpgsql as $$
begin
  if old.kind = 'labor_day' and (tg_op = 'DELETE' or new.kind <> 'labor_day') then
    raise exception '노동절은 삭제하거나 대체할 수 없습니다(§10③)';
  end if;
  return coalesce(new, old);
end $$;
create trigger calendar_protect_labor_day before update or delete on public.calendar_days
  for each row execute function public.protect_labor_day();

-- ------------------------------------------------------------------
-- 계정 ↔ 직원 명부 연결 (§2.1: 명부에 등록된 이메일만 직원 앱 사용)
-- ------------------------------------------------------------------
create or replace function public.link_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.employees set user_id = new.id
   where lower(email) = lower(new.email) and user_id is null;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.link_new_auth_user();

create or replace function public.link_existing_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email := lower(trim(new.email));
  if new.user_id is null then
    select id into new.user_id from auth.users where lower(email) = new.email limit 1;
  end if;
  return new;
end $$;
create trigger employees_link_user before insert or update of email on public.employees
  for each row execute function public.link_existing_auth_user();

-- 가입 화면에서 쓰는 확인 함수 (명부 등록 여부만 반환)
create or replace function public.is_registered_email(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.employees where lower(email) = lower(trim(p_email)))
$$;
grant execute on function public.is_registered_email(text) to anon, authenticated;

-- ------------------------------------------------------------------
-- 역할 관리 RPC
-- ------------------------------------------------------------------
-- 첫 대표 계정 지정: Supabase SQL Editor에서 1회만 실행 (클라이언트에서 호출 불가)
create or replace function public.bootstrap_admin(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  if exists (select 1 from public.user_roles where role = 'admin') then
    raise exception '대표(admin) 계정이 이미 있습니다';
  end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  if v_uid is null then raise exception '가입된 계정이 없습니다: %', p_email; end if;
  insert into public.user_roles(user_id, email, role) values (v_uid, lower(trim(p_email)), 'admin');
end $$;
revoke execute on function public.bootstrap_admin(text) from public, anon, authenticated;

create or replace function public.assign_approver(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v_uid uuid;
begin
  if not public.is_admin() then raise exception '대표(관리자)만 할 수 있습니다'; end if;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  if v_uid is null then raise exception '가입된 계정이 없습니다. 먼저 해당 이메일로 가입해야 합니다.'; end if;
  if exists (select 1 from public.user_roles where user_id = v_uid) then
    raise exception '이미 관리자 역할이 있는 계정입니다.';
  end if;
  if exists (select 1 from public.user_roles where role = 'approver') then
    raise exception '지정 담당자는 1명까지입니다. 기존 담당자를 먼저 해제하세요.';
  end if;
  insert into public.user_roles(user_id, email, role) values (v_uid, lower(trim(p_email)), 'approver');
end $$;
revoke execute on function public.assign_approver(text) from public, anon;
grant execute on function public.assign_approver(text) to authenticated;

create or replace function public.remove_approver(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '대표(관리자)만 할 수 있습니다'; end if;
  delete from public.user_roles where user_id = p_user_id and role = 'approver';
end $$;
revoke execute on function public.remove_approver(uuid) from public, anon;
grant execute on function public.remove_approver(uuid) to authenticated;

-- ------------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------------
alter table public.employees enable row level security;
alter table public.user_roles enable row level security;
alter table public.wage_terms enable row level security;
alter table public.policy_versions enable row level security;
alter table public.calendar_days enable row level security;
alter table public.audit_logs enable row level security;

-- 직원 명부: 관리자(대표·담당자) 전체 조회, 본인 행 조회, 변경은 대표만
create policy employees_select on public.employees for select to authenticated
  using (public.is_manager() or user_id = auth.uid());
create policy employees_insert on public.employees for insert to authenticated
  with check (public.is_admin());
create policy employees_update on public.employees for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 역할: 관리자 조회, 본인 역할 조회. 변경은 RPC로만
create policy user_roles_select on public.user_roles for select to authenticated
  using (public.is_manager() or user_id = auth.uid());

-- 근로조건(임금): 대표만. 추가만 허용 (결정 3: 직원에게 금액 비공개)
create policy wage_terms_select on public.wage_terms for select to authenticated using (public.is_admin());
create policy wage_terms_insert on public.wage_terms for insert to authenticated with check (public.is_admin());

-- 규정: 로그인 사용자 조회, 대표만 추가 (버전은 수정·삭제 없음)
create policy policy_select on public.policy_versions for select to authenticated using (true);
create policy policy_insert on public.policy_versions for insert to authenticated with check (public.is_admin());

-- 휴일 캘린더: 로그인 사용자 조회, 대표만 변경
create policy calendar_select on public.calendar_days for select to authenticated using (true);
create policy calendar_insert on public.calendar_days for insert to authenticated with check (public.is_admin());
create policy calendar_update on public.calendar_days for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy calendar_delete on public.calendar_days for delete to authenticated using (public.is_admin());

-- 감사 로그: 대표만 조회, 쓰기는 트리거만
create policy audit_select on public.audit_logs for select to authenticated using (public.is_admin());

-- 테이블 권한 (RLS가 행을 거른다)
revoke all on public.employees, public.user_roles, public.wage_terms, public.policy_versions,
  public.calendar_days, public.audit_logs from anon;
grant select, insert, update on public.employees to authenticated;
grant select on public.user_roles to authenticated;
grant select, insert on public.wage_terms to authenticated;
grant select, insert on public.policy_versions to authenticated;
grant select, insert, update, delete on public.calendar_days to authenticated;
grant select on public.audit_logs to authenticated;

-- ------------------------------------------------------------------
-- 시드: 인사규정 v7 초기값 (5인 미만), 2027 공휴일 + 노동절
-- ------------------------------------------------------------------
insert into public.policy_versions (effective_from, note, data) values ('2027-01-01', '인사규정 v7 초기값', $json$
{
  "label": "인사규정 v7", "week_start": "MON", "work_days": [1,2,3,4,5],
  "work_start": "09:00", "work_end": "18:00", "daily_minutes": 480, "weekly_minutes": 2400,
  "break_default": ["12:00","13:00"], "break_over4h_minutes": 30, "break_over8h_minutes": 60,
  "half_day_am": ["09:00","13:00"], "half_day_pm": ["14:00","18:00"],
  "saturday": "unpaid_off", "weekly_holiday_dow": 0, "headcount_5plus": false,
  "leave_units": ["DAY","HALF_DAY"], "leave_notice_days": 3, "monthly_leave_max": 11,
  "annual_leave_base": 15, "annual_leave_cap": 25, "attendance_threshold": 0.8,
  "parttime_min_weekly_minutes": 900, "contract_leave_extension_months": 3,
  "overtime_rate": 1.5, "fixed_ot_hours_default": 30, "fixed_ot_round_unit": 1000, "ordinary_wage_hours": 209,
  "holiday_premium_within8": 0.5, "holiday_premium_over8": 1.0, "night_premium": 0.5,
  "night_window": ["22:00","06:00"], "weekly_ot_limit_minutes": 720,
  "pay_day": 5, "retire_settlement_days": 14, "probation_max_months": 3
}
$json$::jsonb);

insert into public.calendar_days (date, kind, name, note) values
  ('2027-01-01','paid_holiday','신정',''),
  ('2027-02-05','paid_holiday','설날 연휴',''),
  ('2027-02-06','paid_holiday','설날',''),
  ('2027-02-07','paid_holiday','설날 연휴','일요일과 겹침'),
  ('2027-02-08','paid_holiday','대체공휴일(설날)','정부 고시 확인'),
  ('2027-03-01','paid_holiday','삼일절',''),
  ('2027-05-01','labor_day','노동절','대체 불가(§10③)'),
  ('2027-05-05','paid_holiday','어린이날',''),
  ('2027-05-13','paid_holiday','부처님오신날','정부 고시 확인'),
  ('2027-06-06','paid_holiday','현충일','일요일, 대체공휴일 없음'),
  ('2027-08-15','paid_holiday','광복절','일요일과 겹침'),
  ('2027-08-16','paid_holiday','대체공휴일(광복절)',''),
  ('2027-09-14','paid_holiday','추석 연휴','정부 고시 확인'),
  ('2027-09-15','paid_holiday','추석','정부 고시 확인'),
  ('2027-09-16','paid_holiday','추석 연휴','정부 고시 확인'),
  ('2027-10-03','paid_holiday','개천절','일요일과 겹침'),
  ('2027-10-04','paid_holiday','대체공휴일(개천절)',''),
  ('2027-10-09','paid_holiday','한글날','토요일과 겹침'),
  ('2027-10-11','paid_holiday','대체공휴일(한글날)',''),
  ('2027-12-25','paid_holiday','성탄절','토요일과 겹침'),
  ('2027-12-27','paid_holiday','대체공휴일(성탄절)','');
