DO $do$
DECLARE f regprocedure; d text;
  old_guard text := $g$IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;$g$;
  new_guard text := $g$IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les devis et factures sont réservés à l''administrateur'; END IF;$g$;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.quote_action(text,uuid,jsonb)'::regprocedure,
    'public.claim_quote_send(uuid)'::regprocedure,
    'public.finish_quote_send(uuid,uuid,text,text,text)'::regprocedure
  ] LOOP
    d := pg_get_functiondef(f);
    IF position(old_guard IN d) = 0 THEN RAISE EXCEPTION 'Contrôle d''accès introuvable dans %', f; END IF;
    EXECUTE replace(d, old_guard, new_guard);
  END LOOP;
END $do$;

DROP POLICY archive_files_insert ON storage.objects;
CREATE POLICY archive_files_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'archives' AND (SELECT public.has_role((SELECT auth.uid()), 'responsable')));