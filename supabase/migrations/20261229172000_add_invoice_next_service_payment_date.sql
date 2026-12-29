-- Next service-fee collection date shown in the invoice service note.
-- Independent from the invoice's own due_date. New invoices seed it from
-- due_date once; existing invoices seed it from their due_date when this
-- column is first added. Clearing it afterwards stays empty.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invoices'
      AND column_name = 'next_service_payment_date'
  ) THEN
    ALTER TABLE public.invoices
      ADD COLUMN next_service_payment_date date;

    UPDATE public.invoices
    SET next_service_payment_date = due_date
    WHERE due_date IS NOT NULL;
  END IF;
END $$;

COMMENT ON COLUMN public.invoices.next_service_payment_date IS
  'Collection date for the next service-fee period. Independent from due_date after creation.';
