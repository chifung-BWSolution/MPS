-- Persist manual service-note template overrides (launch date, amount, periods, total).
-- Missing keys mean "follow invoice defaults"; null means no manual overrides.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS service_renewal_template jsonb;

COMMENT ON COLUMN public.invoices.service_renewal_template IS
  'Optional manual overrides for the invoice service-note template: launchDate, monthlyAmount, periodCount, totalAmount. Null or missing keys follow invoice defaults.';
