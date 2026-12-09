-- Reporting view only. The app reads quotation_bv and adds the company
-- share in application code (COMPANY_BV_RATIO). Nothing selects this view.

DROP VIEW IF EXISTS public.quotation_bv_with_company;
