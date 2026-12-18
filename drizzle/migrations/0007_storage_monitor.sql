CREATE TABLE public.storage_monitor_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  limit_gb numeric NOT NULL DEFAULT 1 CHECK (limit_gb > 0),
  webhook_url text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.storage_monitor_settings TO authenticated;
GRANT ALL ON public.storage_monitor_settings TO service_role;
ALTER TABLE public.storage_monitor_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin manages storage monitor settings" ON public.storage_monitor_settings
  FOR ALL TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
INSERT INTO public.storage_monitor_settings (id) VALUES (true);

CREATE TABLE public.storage_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  threshold integer NOT NULL,
  percent numeric NOT NULL,
  used_bytes bigint NOT NULL,
  limit_bytes bigint NOT NULL,
  webhook_status text NOT NULL DEFAULT 'none',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX storage_alerts_threshold_created_idx ON public.storage_alerts (threshold, created_at DESC);
GRANT SELECT ON public.storage_alerts TO authenticated;
GRANT ALL ON public.storage_alerts TO service_role;
ALTER TABLE public.storage_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin reads storage alerts" ON public.storage_alerts
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.storage_usage()
RETURNS TABLE(image_bytes bigint, image_count bigint, data_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    (SELECT COALESCE(SUM(COALESCE((metadata->>'size')::bigint, 0)), 0)::bigint FROM storage.objects WHERE bucket_id = 'merchant-images'),
    (SELECT COUNT(*) FROM storage.objects WHERE bucket_id = 'merchant-images'),
    (pg_total_relation_size('public.orders') + pg_total_relation_size('public.shipments')
      + pg_total_relation_size('public.user_settings') + pg_total_relation_size('public.profiles')
      + pg_total_relation_size('public.account_notes'))::bigint
$$;
REVOKE ALL ON FUNCTION public.storage_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storage_usage() TO service_role;

CREATE OR REPLACE FUNCTION public.record_storage_alert(_threshold integer, _percent numeric, _used_bytes bigint, _limit_bytes bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE new_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('storage_alerts'));
  IF EXISTS (SELECT 1 FROM public.storage_alerts WHERE threshold = _threshold AND created_at > now() - interval '24 hours') THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.storage_alerts (threshold, percent, used_bytes, limit_bytes)
  VALUES (_threshold, _percent, _used_bytes, _limit_bytes) RETURNING id INTO new_id;
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.record_storage_alert(integer, numeric, bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_storage_alert(integer, numeric, bigint, bigint) TO service_role;