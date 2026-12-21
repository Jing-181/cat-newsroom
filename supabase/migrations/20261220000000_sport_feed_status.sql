-- 统一公开运动出口的数据投影，避免旧版视图原样透传 data。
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
from public.workbench_records r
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
  '只读运动出口，仅输出非敏感训练摘要和白名单状态词，省略助手填充状态';

notify pgrst, 'reload schema';
