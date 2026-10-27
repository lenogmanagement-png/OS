-- Additive Facility-only migration. Apply explicitly; application startup never runs it.
-- No data backfill and no automatic staff or approval grants.
BEGIN;
CREATE TABLE IF NOT EXISTS facility_request_staff (
 user_id integer PRIMARY KEY, categories text[] NOT NULL,
 coordinate boolean NOT NULL DEFAULT false, process boolean NOT NULL DEFAULT false, close boolean NOT NULL DEFAULT false,
 configured_by_id integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT facility_staff_scope_check CHECK (cardinality(categories)>0 AND categories <@ ARRAY['transport','logistics','office','facility_booking']::text[])
);
CREATE TABLE IF NOT EXISTS facility_form_workflow_policies (
 template_id integer PRIMARY KEY REFERENCES facility_form_templates(id) ON DELETE RESTRICT,
 approval_required boolean NOT NULL DEFAULT false, configured_by_id integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS facility_request_workflows (
 submission_id integer PRIMARY KEY REFERENCES facility_form_submissions(id) ON DELETE RESTRICT,
 form_name text NOT NULL, category text NOT NULL,
 approval_required boolean NOT NULL,
 status text NOT NULL DEFAULT 'Submitted' CONSTRAINT facility_workflow_status_check CHECK (status IN ('Submitted','Under Review','Awaiting Approval','In Progress','Completed','Closed','Rejected')),
 assignee_id integer, primary_booking_id integer UNIQUE REFERENCES facility_bookings(id) ON DELETE RESTRICT,
 revision integer NOT NULL DEFAULT 0 CONSTRAINT facility_workflow_revision_check CHECK (revision>=0), completion_remarks text, closure_remarks text, rejection_remarks text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT facility_workflow_approval_check CHECK (status NOT IN ('In Progress','Completed','Closed') OR NOT approval_required),
 CONSTRAINT facility_workflow_completion_check CHECK (status NOT IN ('Completed','Closed') OR (completion_remarks IS NOT NULL AND length(trim(completion_remarks))>0)),
 CONSTRAINT facility_workflow_closure_check CHECK (status <> 'Closed' OR (closure_remarks IS NOT NULL AND length(trim(closure_remarks))>0)),
 CONSTRAINT facility_workflow_pending_check CHECK (status <> 'Awaiting Approval' OR approval_required),
 CONSTRAINT facility_workflow_rejection_check CHECK (status <> 'Rejected' OR (rejection_remarks IS NOT NULL AND length(trim(rejection_remarks))>0))
);
CREATE TABLE IF NOT EXISTS facility_request_events (
 id serial PRIMARY KEY, submission_id integer NOT NULL REFERENCES facility_request_workflows(submission_id) ON DELETE RESTRICT,
 actor_id integer NOT NULL, actor_name text NOT NULL, type text NOT NULL,
 visibility text NOT NULL DEFAULT 'employee' CONSTRAINT facility_event_visibility_check CHECK (visibility IN ('employee','internal')),
 remarks text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facility_request_queue_idx ON facility_request_workflows(category,status);
CREATE INDEX IF NOT EXISTS facility_request_assignee_idx ON facility_request_workflows(assignee_id);
CREATE INDEX IF NOT EXISTS facility_request_history_idx ON facility_request_events(submission_id,id);
CREATE TABLE IF NOT EXISTS facility_request_config_events (id serial PRIMARY KEY, actor_id integer NOT NULL, type text NOT NULL, target_id integer NOT NULL, metadata jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
COMMIT;
