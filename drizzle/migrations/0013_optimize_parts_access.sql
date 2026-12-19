CREATE INDEX part_price_rules_supplier_idx ON public.part_price_rules(supplier_id);
DROP POLICY part_requests_read ON public.part_requests;
CREATE POLICY part_requests_read ON public.part_requests FOR SELECT TO authenticated USING (
  public.is_office() OR requested_by = (select auth.uid()) OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.assignee_id = (select auth.uid()))
);