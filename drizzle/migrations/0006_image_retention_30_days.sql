CREATE OR REPLACE FUNCTION public.merchant_image_retention()
RETURNS interval LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT interval '30 days' $$;
REVOKE ALL ON FUNCTION public.merchant_image_retention() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merchant_image_retention() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.valid_merchant_image_paths(_paths text[])
RETURNS TABLE(path text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT name FROM storage.objects WHERE bucket_id='merchant-images' AND name=ANY(_paths) AND split_part(name,'/',1)=auth.uid()::text AND public.is_approved(auth.uid()) AND created_at > now()-public.merchant_image_retention() $$;

CREATE OR REPLACE FUNCTION public.expired_merchant_image_paths()
RETURNS TABLE(path text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT name FROM storage.objects WHERE bucket_id='merchant-images' AND created_at <= now()-public.merchant_image_retention() ORDER BY created_at,id LIMIT 100 $$;

CREATE OR REPLACE FUNCTION public.strip_expired_merchant_images()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$ BEGIN
IF jsonb_typeof(NEW.data->'images')='array' THEN
NEW.data := jsonb_set(NEW.data,'{images}',COALESCE((SELECT jsonb_agg(image ORDER BY ord) FROM jsonb_array_elements(NEW.data->'images') WITH ORDINALITY AS a(image,ord)
WHERE NOT (jsonb_typeof(image)='string' AND left(image#>>'{}',3)='sb:') OR EXISTS (SELECT 1 FROM storage.objects s WHERE s.bucket_id='merchant-images' AND s.name=substring(image#>>'{}' FROM 4) AND split_part(s.name,'/',1)=NEW.user_id::text AND s.created_at > now()-public.merchant_image_retention())),'[]'::jsonb));
END IF;
RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.prune_expired_merchant_images(_paths text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$ DECLARE p text; BEGIN
FOREACH p IN ARRAY _paths LOOP
IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='merchant-images' AND name=p AND created_at <= now()-public.merchant_image_retention()) THEN
UPDATE public.orders SET data=jsonb_set(data,'{images}',COALESCE((SELECT jsonb_agg(image ORDER BY ord) FROM jsonb_array_elements(data->'images') WITH ORDINALITY a(image,ord) WHERE image<>to_jsonb('sb:'||p)),'[]'::jsonb)),updated_at=now() WHERE (data->'images') @> jsonb_build_array('sb:'||p);
UPDATE public.shipments SET data=jsonb_set(data,'{images}',COALESCE((SELECT jsonb_agg(image ORDER BY ord) FROM jsonb_array_elements(data->'images') WITH ORDINALITY a(image,ord) WHERE image<>to_jsonb('sb:'||p)),'[]'::jsonb)),updated_at=now() WHERE (data->'images') @> jsonb_build_array('sb:'||p);
END IF;
END LOOP;
END $$;