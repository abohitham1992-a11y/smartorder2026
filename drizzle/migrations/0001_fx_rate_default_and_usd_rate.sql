ALTER TABLE public.user_settings ALTER COLUMN fx_rate SET DEFAULT 412;
ALTER TABLE public.user_settings ADD COLUMN usd_rate numeric NOT NULL DEFAULT 3.83;