-- Uploaded files wait for a malware scan before anyone opens them, and a verification record keeps every version of its document.

-- One verdict per content (sha256). No row, or 'pending', means: not scanned, therefore closed. Existing files get 'pending',
-- never a retroactive "clean": they are scanned like any new file.
CREATE TABLE file_scans (
  sha256            text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key       text NOT NULL,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','clean','blocked')),
  queued_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts          int NOT NULL DEFAULT 0,
  last_attempt_at   timestamptz,
  last_problem      text CHECK (last_problem IN ('not_configured','unreachable','timeout','no_result','file_missing','digest_mismatch')),
  next_attempt_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  finding           text,
  engine            text,
  signature_version text,
  signature_date    text,
  scanned_at        timestamptz,
  CONSTRAINT file_scans_verdict_complete CHECK ((status = 'pending') = (scanned_at IS NULL)),
  CONSTRAINT file_scans_blocked_named CHECK (status <> 'blocked' OR finding IS NOT NULL)
);
CREATE INDEX file_scans_due ON file_scans (next_attempt_at) WHERE status = 'pending';

CREATE OR REPLACE FUNCTION file_scan_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'pending' THEN RAISE EXCEPTION 'a scan verdict is final'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER file_scan_guard BEFORE UPDATE OR DELETE ON file_scans FOR EACH ROW EXECUTE FUNCTION file_scan_guard();
GRANT SELECT, INSERT, UPDATE ON file_scans TO goverhub_app;

INSERT INTO file_scans (sha256, storage_key)
SELECT DISTINCT ON (sha) sha, key FROM (
  SELECT sha256 AS sha, storage_key AS key FROM evidence WHERE status = 'stored' AND storage_key IS NOT NULL
  UNION ALL SELECT file_sha256, file_storage_key FROM professional_verifications WHERE file_storage_key IS NOT NULL
  UNION ALL SELECT substring(photo_key FROM '[0-9a-f]{64}$'), photo_key FROM network_profiles WHERE photo_key IS NOT NULL
) f WHERE sha ~ '^[0-9a-f]{64}$' ORDER BY sha, key;

-- A reviewer may ask for a correction; the expert then adds a new version to the same application.
ALTER TABLE professional_verifications DROP CONSTRAINT professional_verifications_status_check;
ALTER TABLE professional_verifications
  ADD CONSTRAINT professional_verifications_status_check CHECK (status IN ('pending','changes_requested','verified','rejected')),
  -- A renewal of an already decided document is its own application; the earlier decision stays with the earlier file.
  ADD COLUMN replaces_id uuid REFERENCES professional_verifications(id);

CREATE TABLE professional_verification_files (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id uuid NOT NULL REFERENCES professional_verifications(id),
  version         int NOT NULL CHECK (version >= 1),
  file_name       text,
  mime            text NOT NULL,
  sha256          text NOT NULL,
  size            bigint NOT NULL,
  storage_key     text NOT NULL,
  uploaded_by     uuid NOT NULL REFERENCES users(id),
  uploaded_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (verification_id, version),
  UNIQUE (verification_id, sha256)
);
INSERT INTO professional_verification_files (verification_id, version, mime, sha256, size, storage_key, uploaded_by, uploaded_at)
SELECT v.id, 1, v.file_mime, v.file_sha256, v.file_size, v.file_storage_key, pp.user_id, v.file_stored_at
  FROM professional_verifications v JOIN professional_profiles pp ON pp.id = v.profile_id WHERE v.file_sha256 IS NOT NULL;

-- Every decision names the version it was taken on (NULL: the application had no file). Never edited.
CREATE TABLE professional_verification_decisions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id uuid NOT NULL REFERENCES professional_verifications(id),
  file_version    int,
  file_sha256     text,
  decision        text NOT NULL CHECK (decision IN ('verified','rejected','changes_requested')),
  check_method    text,
  notes           text NOT NULL DEFAULT '',
  decided_by      uuid NOT NULL REFERENCES users(id),
  decided_at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX professional_verification_decisions_record ON professional_verification_decisions (verification_id, decided_at);
-- Decisions recorded before this change are copied as they were; nothing is added to them.
INSERT INTO professional_verification_decisions (verification_id, file_version, file_sha256, decision, check_method, notes, decided_by, decided_at)
SELECT id, CASE WHEN file_sha256 IS NULL THEN NULL ELSE 1 END, file_sha256, status, check_method, COALESCE(notes, ''), checked_by, checked_at
  FROM professional_verifications WHERE status IN ('verified','rejected') AND checked_by IS NOT NULL AND checked_at IS NOT NULL;

CREATE OR REPLACE FUNCTION append_only_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER professional_verification_files_guard BEFORE UPDATE OR DELETE ON professional_verification_files FOR EACH ROW EXECUTE FUNCTION append_only_guard();
CREATE TRIGGER professional_verification_decisions_guard BEFORE UPDATE OR DELETE ON professional_verification_decisions FOR EACH ROW EXECUTE FUNCTION append_only_guard();

-- The file columns of the record show its newest version: they change only while the application is open, and only to a version
-- that is on record. A decided record keeps the file it was decided on.
CREATE OR REPLACE FUNCTION professional_verification_file_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.file_mime, NEW.file_sha256, NEW.file_size, NEW.file_storage_key, NEW.file_stored_at)
     IS DISTINCT FROM ROW(OLD.file_mime, OLD.file_sha256, OLD.file_size, OLD.file_storage_key, OLD.file_stored_at)
     AND (OLD.status NOT IN ('pending','changes_requested')
          OR NOT EXISTS (SELECT 1 FROM professional_verification_files f WHERE f.verification_id = NEW.id AND f.sha256 = NEW.file_sha256 AND f.storage_key = NEW.file_storage_key
                           AND f.version = (SELECT max(version) FROM professional_verification_files m WHERE m.verification_id = NEW.id))) THEN
    RAISE EXCEPTION 'professional verification file is immutable';
  END IF;
  IF OLD.status IN ('verified','rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'professional verification decision is final';
  END IF;
  RETURN NEW;
END $$;

GRANT SELECT, INSERT ON professional_verification_files, professional_verification_decisions TO goverhub_app;
