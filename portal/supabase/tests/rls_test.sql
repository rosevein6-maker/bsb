-- 로컬 Postgres 검증: auth_stub.sql → migrations/0001_init.sql → 이 파일 순서로 실행
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
declare v uuid;
begin
  if p_email is null then
    perform set_config('request.jwt.claim.sub', '', false);
    perform set_config('request.jwt.claim.email', '', false);
    return;
  end if;
  select id into v from auth.users where email = p_email;
  perform set_config('request.jwt.claim.sub', v::text, false);
  perform set_config('request.jwt.claim.email', p_email, false);
end $$;
create or replace function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if not cond then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;
create or replace function pg_temp.fails(stmt text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'PASS: % (%)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % (실행이 거부되지 않음)', label;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 준비: 대표 가입 + bootstrap, 직원 명부 등록 → 직원 가입 시 자동 연결
insert into auth.users(email) values ('ceo@example.com');
select public.bootstrap_admin('ceo@example.com');
select pg_temp.fails($$select public.bootstrap_admin('ceo@example.com')$$, 'admin은 1명만 지정');

select pg_temp.as_user('ceo@example.com');
set role authenticated;
insert into public.employees(name, email, hire_date) values ('직원A', 'A@Example.com', '2027-01-04');
insert into public.employees(name, email, hire_date, emp_type, weekly_hours) values ('직원B', 'b@example.com', '2027-01-04', 'part_time', 20);
insert into public.wage_terms(employee_id, effective_from, base_pay, fixed_ot_enabled, fixed_ot_hours, fixed_ot_amount)
  select id, '2027-01-04', 2508000, true, 30, 540000 from public.employees where email = 'a@example.com';
select pg_temp.ok((select count(*) from public.wage_terms) = 1, '대표는 임금 조회 가능');
reset role;

insert into auth.users(email) values ('a@example.com'), ('b@example.com'), ('outsider@example.com');
select pg_temp.ok((select user_id is not null from public.employees where email = 'a@example.com'), '가입 시 명부와 자동 연결 (이메일 소문자 정규화)');
select pg_temp.ok(public.is_registered_email('A@EXAMPLE.COM'), '명부 이메일 확인');
select pg_temp.ok(not public.is_registered_email('outsider@example.com'), '명부 외 이메일 거부');

-- 직원 A
select pg_temp.as_user('a@example.com');
set role authenticated;
select pg_temp.ok((select count(*) from public.employees) = 1, '직원은 본인 행만 조회');
select pg_temp.ok((select count(*) from public.wage_terms) = 0, '직원은 임금 조회 불가');
select pg_temp.ok((select count(*) from public.audit_logs) = 0, '직원은 감사 로그 조회 불가');
select pg_temp.ok((select count(*) from public.calendar_days) = 21, '직원은 휴일 캘린더 조회 가능');
select pg_temp.ok((select count(*) from public.policy_versions) = 1, '직원은 규정 조회 가능');
update public.employees set name = '해킹' where email = 'a@example.com';
select pg_temp.ok((select name from public.employees where email = 'a@example.com') = '직원A', '직원은 본인 정보 수정 불가');
select pg_temp.fails($$insert into public.employees(name, email, hire_date) values ('x','x@x.com','2027-01-01')$$, '직원은 명부 추가 불가');
select pg_temp.fails($$insert into public.calendar_days values ('2027-06-01','paid_holiday','x','')$$, '직원은 휴일 추가 불가');
select pg_temp.fails($$select public.assign_approver('b@example.com')$$, '직원은 승인자 지정 불가');
select pg_temp.fails($$select public.bootstrap_admin('a@example.com')$$, '클라이언트는 bootstrap_admin 호출 불가');
reset role;

-- 대표가 지정 담당자 지정 (최대 1명)
select pg_temp.as_user('ceo@example.com');
set role authenticated;
select public.assign_approver('b@example.com');
select pg_temp.fails($$select public.assign_approver('a@example.com')$$, '지정 담당자는 1명까지');
select pg_temp.fails($$select public.assign_approver('none@example.com')$$, '미가입 이메일은 지정 불가');
select pg_temp.fails($$delete from public.calendar_days where date = '2027-05-01'$$, '노동절 삭제 불가');
select pg_temp.fails($$update public.calendar_days set kind = 'workday' where date = '2027-05-01'$$, '노동절 변경 불가');
delete from public.calendar_days where date = '2027-01-01';
insert into public.calendar_days values ('2027-01-01','paid_holiday','신정','');
reset role;

-- 지정 담당자 B
select pg_temp.as_user('b@example.com');
set role authenticated;
select pg_temp.ok((select count(*) from public.employees) = 2, '담당자는 명부 전체 조회');
select pg_temp.ok((select count(*) from public.wage_terms) = 0, '담당자는 임금 조회 불가');
select pg_temp.fails($$insert into public.policy_versions(effective_from, data) values ('2027-04-01', '{}')$$, '담당자는 규정 변경 불가');
update public.employees set name = '변경' where email = 'a@example.com';
select pg_temp.ok((select name from public.employees where email = 'a@example.com') = '직원A', '담당자는 명부 수정 불가');
reset role;

-- 비로그인(anon)
set role anon;
select pg_temp.fails($$select * from public.employees$$, '비로그인 명부 조회 불가');
reset role;

-- 감사 로그
select pg_temp.ok((select count(*) from public.audit_logs where entity = 'employees' and action = 'INSERT') = 2, '명부 추가 감사 로그');
select pg_temp.ok((select actor_email from public.audit_logs where entity = 'calendar_days' and action = 'DELETE') = 'ceo@example.com', '감사 로그에 변경자 기록');
select pg_temp.ok(exists (select 1 from public.audit_logs where entity = 'user_roles' and after ->> 'role' = 'approver'), '역할 지정 감사 로그');
\echo ALL_RLS_TESTS_PASSED
