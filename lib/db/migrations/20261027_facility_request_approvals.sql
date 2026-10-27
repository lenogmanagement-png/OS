-- Apply after 20261027_facility_request_management.sql. No default grants or backfill.
-- Configuration authority is evidence of independently verified EXISTING authority;
-- it has no application bootstrap endpoint. Never seed merely to unlock the screen.
BEGIN;
CREATE TABLE IF NOT EXISTS facility_approval_configuration_authorities (
 user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
 authority_reference text NOT NULL CHECK (length(trim(authority_reference)) > 0),
 verified_by_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 verified_at timestamptz NOT NULL DEFAULT now(), enabled boolean NOT NULL DEFAULT true,
 CHECK (user_id <> verified_by_id)
);
CREATE TABLE IF NOT EXISTS facility_request_approvers (
 user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
 categories text[] NOT NULL CHECK (cardinality(categories)>0 AND categories <@ ARRAY['transport','logistics','office','facility_booking']::text[]),
 enabled boolean NOT NULL DEFAULT true,
 configured_by_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE facility_request_workflows ADD COLUMN IF NOT EXISTS intake_channel text NOT NULL DEFAULT 'request' CHECK (intake_channel IN ('request','booking'));
ALTER TABLE facility_request_workflows ADD COLUMN IF NOT EXISTS approval_decision text CHECK (approval_decision IN ('approved','rejected'));
ALTER TABLE facility_request_workflows ADD COLUMN IF NOT EXISTS decided_by_id integer REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE facility_request_workflows ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE facility_request_workflows ADD COLUMN IF NOT EXISTS decision_remarks text;
ALTER TABLE facility_request_workflows DROP CONSTRAINT IF EXISTS facility_workflow_approval_check;
ALTER TABLE facility_request_workflows ADD CONSTRAINT facility_workflow_approval_check CHECK (status NOT IN ('In Progress','Completed','Closed') OR NOT approval_required OR approval_decision='approved' AND approval_decision IS NOT NULL);
ALTER TABLE facility_request_workflows DROP CONSTRAINT IF EXISTS facility_workflow_decision_check;
ALTER TABLE facility_request_workflows ADD CONSTRAINT facility_workflow_decision_check CHECK (
 (approval_decision IS NULL AND decided_by_id IS NULL AND decided_at IS NULL AND decision_remarks IS NULL)
 OR (approval_decision IS NOT NULL AND decided_by_id IS NOT NULL AND decided_at IS NOT NULL AND decision_remarks IS NOT NULL AND length(trim(decision_remarks))>0)
);
-- Existing rejected rows from an earlier manual workflow need no fabricated decision.
-- New application decisions always stamp all decision fields transactionally.
COMMIT;
