CREATE TABLE public.service_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_key text NOT NULL,
  label text NOT NULL,
  pricing text NOT NULL DEFAULT 'Horaire' CHECK (pricing IN ('Horaire','Forfait')),
  price numeric NOT NULL CHECK (price >= 0),
  vat_rate numeric NOT NULL DEFAULT 20 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  audience text NOT NULL DEFAULT 'Tous' CHECK (audience IN ('Tous','Particulier','Professionnel','Assurance')),
  active boolean NOT NULL DEFAULT true,
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_rates_lookup_idx ON public.service_rates (service_key, audience, effective_from DESC, created_at DESC);
GRANT SELECT ON public.service_rates TO authenticated;
GRANT ALL ON public.service_rates TO service_role;
ALTER TABLE public.service_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_rates_office_read ON public.service_rates FOR SELECT TO authenticated USING ((SELECT public.is_office()));

INSERT INTO public.service_rates (service_key, label, pricing, price, vat_rate, audience, effective_from) VALUES
  ('T1', 'Main-d’œuvre T1', 'Horaire', 95, 20, 'Tous', DATE '2026-01-01'),
  ('T2', 'Main-d’œuvre T2', 'Horaire', 105, 20, 'Tous', DATE '2026-01-01'),
  ('T3', 'Main-d’œuvre T3', 'Horaire', 105, 20, 'Tous', DATE '2026-01-01'),
  ('Peinture', 'Peinture', 'Horaire', 85, 20, 'Tous', DATE '2026-01-01'),
  ('Ingrédients', 'Ingrédients peinture', 'Horaire', 75, 20, 'Tous', DATE '2026-01-01');

CREATE OR REPLACE FUNCTION public.save_service_rate(p_data jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text; result uuid; v_label text; v_price numeric; v_vat numeric; v_from date;
BEGIN
  IF NOT public.has_role(auth.uid(), 'responsable') THEN
    RAISE EXCEPTION 'La grille tarifaire est réservée au responsable';
  END IF;
  v_label := btrim(coalesce(p_data->>'label', ''));
  IF length(v_label) = 0 OR length(v_label) > 120 THEN RAISE EXCEPTION 'Renseignez le nom de la prestation'; END IF;
  IF coalesce(p_data->>'pricing', '') NOT IN ('Horaire','Forfait') THEN RAISE EXCEPTION 'Type de tarif invalide'; END IF;
  IF coalesce(p_data->>'audience', '') NOT IN ('Tous','Particulier','Professionnel','Assurance') THEN RAISE EXCEPTION 'Clientèle invalide'; END IF;
  BEGIN
    v_price := (p_data->>'price')::numeric;
    v_vat := (p_data->>'vat_rate')::numeric;
    v_from := (p_data->>'effective_from')::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Tarif, TVA ou date invalide';
  END;
  IF v_price IS NULL OR v_price < 0 OR v_price > 1000000 THEN RAISE EXCEPTION 'Tarif HT invalide'; END IF;
  IF v_vat IS NULL OR v_vat < 0 OR v_vat > 100 THEN RAISE EXCEPTION 'Taux de TVA invalide'; END IF;
  IF v_from IS NULL THEN RAISE EXCEPTION 'Renseignez la date d''entrée en vigueur'; END IF;
  k := nullif(btrim(coalesce(p_data->>'service_key', '')), '');
  IF k IS NULL THEN
    k := 'P-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  ELSIF NOT EXISTS (SELECT 1 FROM public.service_rates WHERE service_key = k) THEN
    RAISE EXCEPTION 'Prestation introuvable';
  END IF;
  INSERT INTO public.service_rates (service_key, label, pricing, price, vat_rate, audience, active, effective_from, created_by)
  VALUES (k, v_label, p_data->>'pricing', round(v_price, 2), v_vat, p_data->>'audience',
          coalesce((p_data->>'active')::boolean, true), v_from, auth.uid())
  RETURNING id INTO result;
  RETURN result;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_service_rate(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_service_rate(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_invoices()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Une facture définitive ne peut être ni modifiée ni supprimée';
END $$;
REVOKE EXECUTE ON FUNCTION public.protect_invoices() FROM public, anon, authenticated;
CREATE TRIGGER invoices_immutable BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.protect_invoices();

CREATE INDEX IF NOT EXISTS quotes_created_at_idx ON public.quotes (created_at DESC, id);
CREATE INDEX IF NOT EXISTS invoices_issued_at_idx ON public.invoices (issued_at DESC, id);
CREATE INDEX IF NOT EXISTS invoices_quote_id_idx ON public.invoices (quote_id);