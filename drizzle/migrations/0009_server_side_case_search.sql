CREATE OR REPLACE FUNCTION public.search_cases(
  p_query text DEFAULT '',p_status text DEFAULT '',p_category text DEFAULT '',p_technician uuid DEFAULT NULL,
  p_date date DEFAULT NULL,p_page integer DEFAULT 1,p_page_size integer DEFAULT 8
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE normalized text:=regexp_replace(lower(coalesce(p_query,'')),'[^a-z0-9à-ÿ]','','g');
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs'; END IF;
  RETURN (WITH visible AS (
    SELECT c.*,coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id) FROM public.tasks t WHERE t.case_id=c.id),'[]'::jsonb) AS tasks,
      CASE WHEN c.returned_at IS NOT NULL THEN 'Restitué'
        WHEN c.quote_validated_at IS NULL THEN 'Devis à valider'
        WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id) AND NOT EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id AND t.status<>'Terminée') THEN 'Prêt à restituer'
        WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id AND t.status='En attente de pièces') THEN 'En attente de pièces'
        WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id AND t.status IN ('En cours de réparation','Terminée')) THEN 'En réparation'
        ELSE 'À planifier' END AS computed_status
    FROM public.cases c WHERE public.can_read_case(c.id)
  ), filtered AS (
    SELECT v.* FROM visible v
    WHERE (normalized='' OR regexp_replace(lower(v.plate||' '||v.brand||' '||v.model||' '||v.client_name),'[^a-z0-9à-ÿ]','','g') LIKE '%'||normalized||'%')
      AND (coalesce(p_status,'')='' OR v.computed_status=p_status)
      AND (coalesce(p_category,'')='' OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=v.id AND t.category=p_category))
      AND (p_technician IS NULL OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=v.id AND t.assignee_id=p_technician))
      AND (p_date IS NULL OR v.entry_date=p_date)
  ), page AS (
    SELECT * FROM filtered ORDER BY entry_date DESC,created_at DESC,id
    LIMIT greatest(1,least(50,coalesce(p_page_size,8))) OFFSET (greatest(1,coalesce(p_page,1))-1)*greatest(1,least(50,coalesce(p_page_size,8)))
  ) SELECT jsonb_build_object(
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(page)) FROM page),'[]'::jsonb),
    'total',(SELECT count(*) FROM filtered),
    'counts',(SELECT jsonb_build_object(
      'active',count(*) FILTER(WHERE returned_at IS NULL),
      'repair',count(*) FILTER(WHERE returned_at IS NULL AND computed_status='En réparation'),
      'waiting',count(*) FILTER(WHERE returned_at IS NULL AND computed_status='En attente de pièces'),
      'ready',count(*) FILTER(WHERE returned_at IS NULL AND computed_status='Prêt à restituer')
    ) FROM visible)
  ));
END $$;
REVOKE EXECUTE ON FUNCTION public.search_cases(text,text,text,uuid,date,integer,integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_cases(text,text,text,uuid,date,integer,integer) TO authenticated;
