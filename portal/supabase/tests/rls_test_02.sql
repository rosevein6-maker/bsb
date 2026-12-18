-- 2단계 검증: auth_stub.sql → 0001 → 0002 → 이 파일
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(p_email text) returns void language plpgsql as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  perform set_config('request.jwt.claim.sub', coalesce(v::text, ''), false);
  perform set_config('request.jwt.claim.email', coalesce(p_email, ''), false);
end $$;
create or replace function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;
create or replace function pg_temp.fails(stmt text, label text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'PASS: % (%)', label, sqlerrm; return; end;
  raise exception 'FAIL: % (거부되지 않음)', label;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(email) values ('ceo@example.com');
select public.bootstrap_admin('ceo@example.com');
select pg_temp.as_user('ceo@example.com');
set role authenticated;
insert into public.employees(name, email, hire_date) values ('A', 'a@example.com', '2020-01-01'), ('B', 'b@example.com', '2020-01-01');
insert into public.office_ips values ('1.2.3.4', '본사');
reset role;
insert into auth.users(email) values ('a@example.com'), ('b@example.com');
select set_config('test.b_emp', (select id::text from public.employees where email = 'b@example.com'), false);

-- 출퇴근
select pg_temp.as_user('a@example.com');
select set_config('request.headers', '{"x-forwarded-for": "1.2.3.4, 10.0.0.1"}', false);
set role authenticated;
select pg_temp.ok((select in_office from public.clock_in()), '출근: 서버 시각 기록 + 사무실 IP 일치 표시');
select pg_temp.ok((select work_date = (now() at time zone 'Asia/Seoul')::date from public.time_records), '근무일은 KST 날짜');
select pg_temp.fails($$select public.clock_in()$$, '중복 출근 거부');
select set_config('request.headers', '{"x-forwarded-for": "5.6.7.8"}', false);
select pg_temp.ok((select out_office = false and out_ip = '5.6.7.8' from public.clock_out(false, 0)), '퇴근: 사무실 밖 IP도 기록(차단 안 함)');
select pg_temp.fails($$insert into public.time_records(employee_id, work_date, clock_in) select id, '2027-01-04', now() from public.employees$$, '직원은 출퇴근 기록 직접 입력 불가');
select pg_temp.fails($$update public.time_records set clock_in = clock_in - interval '1 hour'$$, '직원은 출퇴근 기록 수정 불가');

-- 신청
insert into public.requests(employee_id, kind, date_from, date_to, unit, leave_class, minutes)
  values (public.my_employee_id(), 'leave', '2027-01-11', '2027-01-11', 'DAY', 'legal', 480);
insert into public.requests(employee_id, kind, date_from, date_to, unit, leave_class, minutes)
  values (public.my_employee_id(), 'leave', '2027-01-12', '2027-01-12', 'DAY', 'contract', 480);
insert into public.requests(employee_id, kind, date_from, date_to, details, reason)
  values (public.my_employee_id(), 'correction', '2027-01-05', '2027-01-05', '{"clock_in":"09:00","clock_out":"02:00","out_next_day":true}', '누락');
insert into public.requests(employee_id, kind, date_from, date_to, timing, start_time, end_time, minutes, reason)
  values (public.my_employee_id(), 'overtime', '2027-01-06', '2027-01-06', 'post', '18:00', '20:00', 120, '마감');
select pg_temp.fails($$insert into public.requests(employee_id, kind, date_from, date_to, unit) values (current_setting('test.b_emp')::uuid, 'leave', '2027-01-11', '2027-01-11', 'DAY')$$, '다른 직원 명의 신청 불가');
select pg_temp.fails($$insert into public.requests(employee_id, kind, date_from, date_to, unit, status) values (public.my_employee_id(), 'leave', '2027-01-11', '2027-01-11', 'DAY', 'approved')$$, '승인 상태로 직접 등록 불가');
select pg_temp.fails($$insert into public.requests(employee_id, kind, date_from, date_to) values (public.my_employee_id(), 'suspension', '2027-01-11', '2027-01-11')$$, '직원은 정직 등록 불가');
select pg_temp.fails($$insert into public.requests(employee_id, kind, date_from, date_to, unit) values (public.my_employee_id(), 'leave', '2027-01-11', '2027-01-12', 'HALF_AM')$$, '반차는 하루만');
select pg_temp.fails($$update public.requests set status = 'approved'$$, '직원은 상태 직접 변경 불가');
select set_config('test.a_req', (select id::text from public.requests where leave_class = 'legal'), false);
select pg_temp.fails($$select public.decide_request((select id from public.requests limit 1), 'approve', '', null, null)$$, '직원은 승인 불가');
reset role;

select pg_temp.as_user('b@example.com');
set role authenticated;
select pg_temp.ok((select count(*) from public.requests) = 0, '다른 직원 신청은 안 보임');
select pg_temp.ok((select count(*) from public.time_records) = 0, '다른 직원 출퇴근은 안 보임');
select pg_temp.fails($$select public.cancel_request(current_setting('test.a_req')::uuid)$$, '다른 직원 신청 취소 불가');
reset role;

-- 대표 처리
select pg_temp.as_user('ceo@example.com');
set role authenticated;
select pg_temp.fails($$select public.decide_request((select id from public.requests where leave_class = 'legal'), 'reject', '바쁨', null, null)$$, '법정 연차 반려 불가');
select pg_temp.fails($$select public.decide_request((select id from public.requests where leave_class = 'legal'), 'propose', '', '2027-01-13', '2027-01-13')$$, '시기변경 사유 필수');
select public.decide_request((select id from public.requests where leave_class = 'contract'), 'propose', '입출고 집중', '2027-01-14', '2027-01-14');
select public.decide_request((select id from public.requests where kind = 'correction'), 'approve', '', null, null);
select public.decide_request((select id from public.requests where kind = 'overtime'), 'approve', '', null, null);
select pg_temp.ok((select (details ->> 'directed')::boolean from public.requests where kind = 'overtime'), '사후 초과근로 승인 → 지시·묵인 확인 기록');
select pg_temp.ok((select clock_in = '2027-01-05 00:00:00+00' and clock_out = '2027-01-05 17:00:00+00' and source = 'correction'
                     from public.time_records where work_date = '2027-01-05'), '정정 승인 → 기록 반영(다음 날 02시 퇴근 포함)');
select pg_temp.fails($$select public.decide_request((select id from public.requests where kind = 'overtime'), 'approve', '', null, null)$$, '처리된 신청 재처리 불가');
select public.add_suspension((select id from public.employees where email = 'b@example.com'), '2027-02-01', '2027-02-03', '2027-01-25 서면 통지');
select public.assign_approver('a@example.com');
reset role;

-- 직원 A: 시기변경 수락
select pg_temp.as_user('a@example.com');
set role authenticated;
select public.respond_proposal((select id from public.requests where leave_class = 'contract'), true);
select pg_temp.ok((select date_from = '2027-01-14' and original_from = '2027-01-12' and company_caused_delay and status = 'approved'
                     from public.requests where leave_class = 'contract'), '시기변경 수락 → 원 신청일 보존, 회사 사유 기록');
-- A는 지정 담당자이기도 함: 본인 신청 처리 불가
select pg_temp.fails($$select public.decide_request((select id from public.requests where leave_class = 'legal'), 'approve', '', null, null)$$, '담당자 본인 신청 처리 불가');
select pg_temp.fails($$select public.add_suspension((select id from public.employees where email = 'b@example.com'), '2027-03-01', '2027-03-01', 'x')$$, '담당자는 정직 입력 불가');
select pg_temp.fails($$insert into public.office_ips values ('9.9.9.9', 'x')$$, '담당자는 사무실 IP 변경 불가');
select pg_temp.ok((select count(*) from public.requests where kind = 'suspension') = 1, '담당자는 전체 신청 조회');
reset role;

select pg_temp.ok((select count(*) from public.audit_logs where entity = 'time_records') >= 3, '출퇴근 변경 감사 로그');
select pg_temp.ok(exists (select 1 from public.audit_logs where entity = 'requests' and before ->> 'date_from' = '2027-01-12' and after ->> 'date_from' = '2027-01-14'), '시기변경 전후가 감사 로그에 남음');
\echo ALL_STAGE2_TESTS_PASSED
