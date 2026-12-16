CREATE TABLE public.account_notes (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_notes TO authenticated;
GRANT ALL ON public.account_notes TO service_role;

ALTER TABLE public.account_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Only the admin manages account notes" ON public.account_notes
  FOR ALL TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));