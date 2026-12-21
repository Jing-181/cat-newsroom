-- 只读运动数据出口：public.sport_feed
-- ============================================================
-- 给个人志（jing-portfolio）的构建读。用公开的 publishable key 即可，
-- 不需要任何秘密密钥，所以它的 CI 里不用放 SUPABASE_KEY。
--
-- 为什么是视图，而不是「换一把只读 key」：
--   Supabase 只有两档 key —— publishable（公开、受 RLS 限制）与
--   secret（service-role，可读写全库），没有现成的只读 key。
--   基表的 RLS 策略是 auth.uid() = user_id，公开/匿名都读不到任何行；
--   所以这里用一个视图，把「只读、只给 sport」一次做完。
--
-- 口径：data 只输出训练复盘需要的非敏感字段。动作组仅保留动作 ID 和公开
-- 训练数值，排除备注、设备来源、心率、重量、时间戳和所有内部字段。
--
-- security_invoker = false：视图以创建者（postgres）身份执行，绕开基表 RLS，
-- 由 WHERE 里固定的 user_id 兜底。只授 anon SELECT，别的一律不给。
-- Supabase 的 linter 会对 security definer 视图报警，此处是刻意为之。
--
-- 执行：Supabase SQL Editor 直接跑，或 supabase db push。
-- 建完后 PostgREST 需要重载一次 schema（脚本末尾已带）。

create or replace view public.sport_feed
with (security_invoker = false) as
select
  r.id,
  r.updated_at,
  jsonb_strip_nulls(jsonb_build_object(
    'kind', r.data->'kind',
    'schema_version', r.data->'schema_version',
    'date', r.data->'date',
    'training_day', r.data->'training_day',
    'status', r.data->'status',
    'duration_min', r.data->'duration_min',
    'exercises', coalesce(exercises.public_exercises, '[]'::jsonb)
  )) || case when r.data->>'mood' in ('不错', '还阔以', '一般般', '练爽了', '起飞', '突破', '摸鱼')
    then jsonb_build_object('mood', r.data->'mood')
    else '{}'::jsonb end as data
from workbench_records r
left join lateral (
  select jsonb_agg(jsonb_build_object(
    'exercise_id', exercise.value->'exercise_id',
    'sets', coalesce(sets.public_sets, '[]'::jsonb)
  ) order by exercise.ordinality) as public_exercises
  from jsonb_array_elements(case when jsonb_typeof(r.data->'exercises') = 'array'
    then r.data->'exercises' else '[]'::jsonb end) with ordinality as exercise(value, ordinality)
  left join lateral (
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'reps', item.value->'reps',
      'duration_min', item.value->'duration_min',
      'distance_km', item.value->'distance_km',
      'steps', item.value->'steps',
      'jump_count', item.value->'jump_count',
      'avg_step_rate_spm', item.value->'avg_step_rate_spm',
      'floors', item.value->'floors'
    )) order by item.ordinality) as public_sets
    from jsonb_array_elements(case when jsonb_typeof(exercise.value->'sets') = 'array'
      then exercise.value->'sets' else '[]'::jsonb end) with ordinality as item(value, ordinality)
  ) sets on true
) exercises on true
where r.module_key = 'sport'
  and r.deleted_at is null
  and r.data->>'status' = 'completed'
  and r.user_id = '98468eac-04e1-49cd-b0c6-4ec34f3cb653';

comment on view public.sport_feed is
  '只读：sport 记录的非敏感训练摘要，供 jing-portfolio 构建读取';

grant select on public.sport_feed to anon, authenticated;

notify pgrst, 'reload schema';
