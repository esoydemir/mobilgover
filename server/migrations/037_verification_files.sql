-- The expert can attach the document itself to a verification record, so the reviewer opens and compares the file
-- instead of judging typed fields only. One file per record: a renewed document is a new record, as before.
ALTER TABLE professional_verifications
  ADD COLUMN file_mime text,
  ADD COLUMN file_sha256 text,
  ADD COLUMN file_size bigint,
  ADD COLUMN file_storage_key text,
  ADD COLUMN file_stored_at timestamptz,
  ADD CONSTRAINT professional_verifications_file_complete
    CHECK (num_nulls(file_mime, file_sha256, file_size, file_storage_key, file_stored_at) IN (0, 5));

-- A stored file is never swapped or removed, and a decided record never gains one: what the reviewer saw is what stays.
CREATE OR REPLACE FUNCTION professional_verification_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.file_mime, NEW.file_sha256, NEW.file_size, NEW.file_storage_key, NEW.file_stored_at)
     IS DISTINCT FROM ROW(OLD.file_mime, OLD.file_sha256, OLD.file_size, OLD.file_storage_key, OLD.file_stored_at)
     AND (OLD.file_sha256 IS NOT NULL OR OLD.status <> 'pending') THEN
    RAISE EXCEPTION 'professional verification file is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER professional_verification_file_guard BEFORE UPDATE ON professional_verifications
  FOR EACH ROW EXECUTE FUNCTION professional_verification_file_guard();
