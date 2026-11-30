-- The scan gate also closes when the engine's signature data cannot be trusted, and a verdict can be asked for again
-- without losing the earlier one.
ALTER TABLE file_scans DROP CONSTRAINT file_scans_last_problem_check;
ALTER TABLE file_scans ADD CONSTRAINT file_scans_last_problem_check CHECK (last_problem IN
  ('not_configured','unreachable','timeout','no_result','file_missing','digest_mismatch','signature_not_loaded','signature_old','signature_unknown','probe_failed'));

CREATE TABLE file_scan_history (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sha256            text NOT NULL REFERENCES file_scans(sha256),
  status            text NOT NULL CHECK (status IN ('clean','blocked')),
  finding           text,
  engine            text,
  signature_version text,
  signature_date    text,
  scanned_at        timestamptz NOT NULL,
  superseded_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  requested_by      uuid NOT NULL REFERENCES users(id),
  basis             text NOT NULL CHECK (basis IN ('newer_signature','suspected_file')),
  note              text NOT NULL CHECK (length(note) >= 10),
  UNIQUE (sha256, scanned_at)
);
CREATE TRIGGER file_scan_history_guard BEFORE UPDATE OR DELETE ON file_scan_history FOR EACH ROW EXECUTE FUNCTION append_only_guard();
GRANT SELECT, INSERT ON file_scan_history TO goverhub_app;

-- A verdict changes only by going back to waiting, and only after it has been written to the history.
CREATE OR REPLACE FUNCTION file_scan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'pending' THEN RETURN NEW; END IF;
    IF NEW.status = 'pending' AND NEW.sha256 = OLD.sha256 AND NEW.storage_key = OLD.storage_key
       AND EXISTS (SELECT 1 FROM file_scan_history h WHERE h.sha256 = OLD.sha256 AND h.scanned_at = OLD.scanned_at AND h.status = OLD.status) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'a scan verdict is final';
END $$;
