ALTER TABLE contracts ADD COLUMN IF NOT EXISTS return_close_date text;

-- Enforce the first closure even for concurrent saves and legacy clients.
CREATE OR REPLACE FUNCTION preserve_srf_first_closure() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.parent_contract_id IS NOT NULL THEN
    IF NULLIF(btrim(OLD.srf_closure_date), '') IS NOT NULL
       AND NEW.srf_closure_date IS DISTINCT FROM OLD.srf_closure_date THEN
      IF NULLIF(btrim(NEW.srf_closure_date), '') IS NOT NULL
         AND NEW.return_close_date IS NOT DISTINCT FROM OLD.return_close_date THEN
        NEW.return_close_date := NEW.srf_closure_date;
      END IF;
      NEW.srf_closure_date := OLD.srf_closure_date;
    END IF;
    IF OLD.srf_closed_at IS NOT NULL THEN
      NEW.srf_closed_at := OLD.srf_closed_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS preserve_srf_first_closure ON contracts;
CREATE TRIGGER preserve_srf_first_closure BEFORE UPDATE ON contracts
FOR EACH ROW EXECUTE FUNCTION preserve_srf_first_closure();
