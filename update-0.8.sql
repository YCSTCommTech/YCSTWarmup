-- =====================================================================
-- Warm-Ups v0.8 — Image set decks + "Which One?" game
-- Each round names a technique and shows 4 images; exactly one is tagged
-- with it. Students tap that one. Self-paced. Tags never leave the server.
-- Run once in Supabase > SQL Editor, after update-0.7.sql. Safe to run again.
-- =====================================================================

alter table units drop constraint if exists units_kind_check;
alter table units add constraint units_kind_check
  check (kind in ('vocab', 'sentence', 'mcq', 'prompt', 'sort', 'order', 'image'));

-- Each student's current round.
alter table participants add column if not exists io jsonb not null default '{}'::jsonb;

-- Build a new round: pick a technique, one image that has it, three that don't.
create or replace function _io_new(p_id uuid, n int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p     participants;
  sess  sessions;
  prev_tag text;
  pick  record;
  right_id uuid;
  wrong uuid[];
  opts  jsonb;
begin
  select * into p from participants where id = p_id;
  select * into sess from sessions where id = p.session_id;
  prev_tag := p.io->'cur'->>'tag';

  -- Techniques that can be asked: at least one image has it, 3+ don't.
  with tags as (
    select q.id, lower(trim(t)) as tag, trim(t) as label
    from questions q, jsonb_array_elements_text(coalesce(q.data->'tags', '[]'::jsonb)) t
    where q.unit_id = sess.unit_id and trim(t) <> ''
  ), total as (select count(*) n from questions where unit_id = sess.unit_id)
  select tag, min(label) as label into pick
  from tags, total
  group by tag, total.n
  having total.n - count(distinct id) >= 3
  order by (tag = coalesce(prev_tag, '')), random()
  limit 1;
  if not found then return null; end if;

  -- Prefer an image that wasn't the answer last round.
  select q.id into right_id from questions q
  where q.unit_id = sess.unit_id
    and exists (select 1 from jsonb_array_elements_text(coalesce(q.data->'tags', '[]'::jsonb)) t where lower(trim(t)) = pick.tag)
  order by (q.id::text = coalesce(p.io->'cur'->>'answer', '')), random() limit 1;

  select array_agg(id) into wrong from (
    select q.id from questions q
    where q.unit_id = sess.unit_id
      and not exists (select 1 from jsonb_array_elements_text(coalesce(q.data->'tags', '[]'::jsonb)) t where lower(trim(t)) = pick.tag)
    order by random() limit 3) x;

  select jsonb_agg(jsonb_build_object('id', q.id, 'image', q.prompt) order by random()) into opts
  from questions q where q.id = right_id or q.id = any(wrong);

  return jsonb_build_object('n', n, 'tag', pick.tag, 'label', pick.label, 'answer', right_id,
                            'options', opts, 'chosen', null);
end;
$$;

-- What the student's device sees. The answer is only included after they pick.
create or replace function _io_view(p_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  p     participants;
  sess  sessions;
  cur   jsonb;
  q     questions;
  o     jsonb;
  sname text;
  solved int;
  done  boolean := false;
begin
  select * into p from participants where id = p_id;
  select * into sess from sessions where id = p.session_id;
  select name into sname from students where id = p.student_id;
  select count(*) filter (where a.correct) into solved from attempts a where a.participant_id = p.id;

  if p.finished_at is null and (
       (sess.target_correct is not null and solved >= sess.target_correct) or
       (sess.time_limit_min is not null and now() >= p.joined_at + make_interval(mins => sess.time_limit_min))) then
    update participants set finished_at = now(),
      finish_reason = case when sess.target_correct is not null and solved >= sess.target_correct then 'target' else 'time' end
      where id = p.id returning * into p;
  end if;
  done := p.finished_at is not null;

  o := jsonb_build_object(
    'status', sess.status, 'student_name', sname, 'finished', done, 'finish_reason', p.finish_reason,
    'correct_total', solved,
    'answered_total', (select count(*) from attempts a where a.participant_id = p.id),
    'goal', sess.target_correct,
    'time_left', case when sess.time_limit_min is not null
      then greatest(0, extract(epoch from (p.joined_at + make_interval(mins => sess.time_limit_min)) - now()))::int end);

  cur := p.io->'cur';
  if cur is null or cur = 'null'::jsonb then return o || '{"empty": true}'::jsonb; end if;
  o := o || jsonb_build_object('cur', jsonb_build_object(
    'n', cur->'n', 'label', cur->'label', 'options', cur->'options', 'chosen', cur->'chosen'));
  if (cur->>'chosen') is not null then
    select * into q from questions where id = (cur->>'answer')::uuid;
    o := jsonb_set(o, '{cur}', (o->'cur') || jsonb_build_object(
      'answer', cur->'answer', 'correct', (cur->>'chosen') = (cur->>'answer'),
      'explanation', q.data->>'explanation', 'credit', q.data->>'credit'));
  end if;
  return o;
end;
$$;

create or replace function io_state(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p participants; nxt jsonb;
begin
  select * into p from participants where token = p_token;
  if not found then return json_build_object('error', 'bad_token'); end if;
  update participants set last_seen = now() where id = p.id;
  if p.io->'cur' is null or p.io->'cur' = 'null'::jsonb then
    nxt := _io_new(p.id, 1);
    update participants set io = jsonb_build_object('cur', nxt) where id = p.id;
  end if;
  return _io_view(p.id);
end;
$$;

create or replace function io_answer(p_token uuid, p_choice uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  p    participants;
  sess sessions;
  cur  jsonb;
  ok   boolean;
begin
  select * into p from participants where token = p_token for update;
  if not found then return json_build_object('error', 'bad_token'); end if;
  select * into sess from sessions where id = p.session_id;
  cur := p.io->'cur';
  if sess.status <> 'open' or p.finished_at is not null or cur is null or cur = 'null'::jsonb
     or (cur->>'chosen') is not null then
    return _io_view(p.id);
  end if;
  if not exists (select 1 from jsonb_array_elements(cur->'options') x where x->>'id' = p_choice::text) then
    return (_io_view(p.id)::jsonb || '{"error":"bad_choice"}')::json;
  end if;
  ok := p_choice::text = cur->>'answer';
  insert into attempts (participant_id, question_id, level, correct, response, step)
  values (p.id, (cur->>'answer')::uuid, 1, ok, cur->>'label', (cur->>'n')::int)
  on conflict (participant_id, step) where step is not null do nothing;
  update participants set io = jsonb_set(io, '{cur,chosen}', to_jsonb(p_choice::text)), last_seen = now() where id = p.id;
  return _io_view(p.id);
end;
$$;

create or replace function io_next(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare p participants; nxt jsonb;
begin
  select * into p from participants where token = p_token for update;
  if not found then return json_build_object('error', 'bad_token'); end if;
  if (p.io->'cur'->>'chosen') is not null and p.finished_at is null then
    nxt := _io_new(p.id, coalesce((p.io->'cur'->>'n')::int, 0) + 1);
    update participants set io = jsonb_build_object('cur', nxt) where id = p.id;
  end if;
  return _io_view(p.id);
end;
$$;

revoke execute on function _io_new(uuid, int), _io_view(uuid) from public, anon, authenticated;
grant execute on function io_state(uuid)        to anon, authenticated;
grant execute on function io_answer(uuid, uuid) to anon, authenticated;
grant execute on function io_next(uuid)         to anon, authenticated;

notify pgrst, 'reload schema';
