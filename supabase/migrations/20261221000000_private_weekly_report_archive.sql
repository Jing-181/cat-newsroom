-- 双报共用一个私有归档，不改写旧 AI 周报或训练数据。
CREATE TABLE IF NOT EXISTS public.private_weekly_reports (
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('monday-brief', 'fitness-review')),
  week_start DATE NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  week_end DATE NOT NULL CHECK (week_end = week_start + 6),
  markdown TEXT NOT NULL CHECK (length(markdown) BETWEEN 1 AND 150000),
  payload JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object'),
  PRIMARY KEY (user_id, kind, week_start)
);

ALTER TABLE public.private_weekly_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.private_weekly_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.private_weekly_reports TO authenticated;

DROP POLICY IF EXISTS private_weekly_reports_owner ON public.private_weekly_reports;
CREATE POLICY private_weekly_reports_owner ON public.private_weekly_reports
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id AND (SELECT auth.jwt() ->> 'is_anonymous') = 'false')
  WITH CHECK ((SELECT auth.uid()) = user_id AND (SELECT auth.jwt() ->> 'is_anonymous') = 'false');

-- 隐藏退出使用的旧视图，保留原始历史表。
REVOKE SELECT ON public.training_reports_feed FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
