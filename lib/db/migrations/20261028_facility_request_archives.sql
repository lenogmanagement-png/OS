BEGIN;
-- Additive only. No grants, backfills, submission updates or sequence changes.
CREATE TABLE IF NOT EXISTS facility_request_deletion_authorities (
 user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
 authority_reference text NOT NULL,
 verified_by_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 verified_at timestamptz NOT NULL DEFAULT now(), enabled boolean NOT NULL DEFAULT true,
 CONSTRAINT facility_deletion_authority_evidence CHECK (length(trim(authority_reference)) > 0 AND user_id <> verified_by_id)
);
CREATE TABLE IF NOT EXISTS facility_request_archives (
 submission_id integer PRIMARY KEY REFERENCES facility_request_workflows(submission_id) ON DELETE RESTRICT,
 deleted boolean NOT NULL DEFAULT true,
 deleted_by_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 deleted_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL,
 CONSTRAINT facility_archive_reason CHECK (length(trim(reason)) BETWEEN 1 AND 5000)
);
COMMIT;
