/* Ordered schema migrations. Never edit a shipped migration: add a new one.
   Statements are separated by ";\n". Money is NUMERIC(38,0) in integer base units. */
export const MIGRATIONS = [
  {
    id: '001_init',
    sql: `
CREATE TABLE users (
  id serial PRIMARY KEY,
  wallet text NOT NULL UNIQUE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 40),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 400),
  skills jsonb NOT NULL DEFAULT '[]',
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  suspended_reason text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  step_up_at timestamptz,
  revoked_at timestamptz,
  ip text,
  user_agent text
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE auth_nonces (
  nonce text PRIMARY KEY,
  wallet text NOT NULL,
  message text NOT NULL,
  purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login','step_up')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_invites (
  id serial PRIMARY KEY,
  wallet text NOT NULL,
  invited_by int NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE UNIQUE INDEX admin_invites_pending ON admin_invites(wallet) WHERE status = 'pending';

CREATE TABLE categories (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{1,30}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 40),
  description text NOT NULL DEFAULT '',
  hue text NOT NULL DEFAULT '#2f8cff' CHECK (hue ~ '^#[0-9a-fA-F]{6}$'),
  icon text NOT NULL DEFAULT 'grid',
  is_security boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE currencies (
  code text PRIMARY KEY,
  name text NOT NULL,
  decimals int NOT NULL CHECK (decimals BETWEEN 0 AND 18),
  enabled boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT ''
);

CREATE TABLE settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by int REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bounties (
  id serial PRIMARY KEY,
  ref text NOT NULL UNIQUE,
  sponsor_id int NOT NULL REFERENCES users(id),
  sponsor_name text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  category_id text NOT NULL REFERENCES categories(id),
  skills jsonb NOT NULL DEFAULT '[]',
  currency text NOT NULL REFERENCES currencies(code),
  positions int NOT NULL CHECK (positions BETWEEN 1 AND 50),
  gross_units numeric(38,0) NOT NULL CHECK (gross_units > 0),
  reward_units numeric(38,0) NOT NULL CHECK (reward_units > 0),
  fee_units numeric(38,0) NOT NULL CHECK (fee_units >= 0),
  fee_bps int NOT NULL CHECK (fee_bps BETWEEN 0 AND 5000),
  fee_policy text NOT NULL CHECK (fee_policy IN ('deducted','on_top')),
  deadline timestamptz NOT NULL,
  claim_mode text NOT NULL DEFAULT 'apply' CHECK (claim_mode IN ('apply','claim')),
  submission_requirements text NOT NULL DEFAULT '',
  acceptance jsonb NOT NULL DEFAULT '[]',
  reference_links jsonb NOT NULL DEFAULT '[]',
  eligibility text NOT NULL DEFAULT '',
  contact text NOT NULL DEFAULT '',
  security jsonb,
  security_verified_by int REFERENCES users(id),
  security_verified_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','awaiting_funding','open','in_progress','under_review','completed','paused','cancelled','disputed')),
  status_before text,
  funding_status text NOT NULL DEFAULT 'unfunded' CHECK (funding_status IN ('unfunded','funding_pending','funded','refunded')),
  is_test boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  hidden_reason text,
  published_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (gross_units = reward_units + fee_units)
);
CREATE INDEX bounties_status_idx ON bounties(status);
CREATE INDEX bounties_sponsor_idx ON bounties(sponsor_id);
CREATE INDEX bounties_category_idx ON bounties(category_id);

CREATE TABLE bounty_reviewers (
  bounty_id int NOT NULL REFERENCES bounties(id) ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users(id),
  added_by int NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bounty_id, user_id)
);

CREATE TABLE bounty_events (
  id serial PRIMARY KEY,
  bounty_id int NOT NULL REFERENCES bounties(id),
  actor_id int REFERENCES users(id),
  from_status text,
  to_status text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bounty_events_bounty_idx ON bounty_events(bounty_id);

CREATE TABLE applications (
  id serial PRIMARY KEY,
  bounty_id int NOT NULL REFERENCES bounties(id),
  contributor_id int NOT NULL REFERENCES users(id),
  proposal text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','withdrawn')),
  decided_by int REFERENCES users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bounty_id, contributor_id)
);
CREATE INDEX applications_contributor_idx ON applications(contributor_id);

CREATE TABLE submissions (
  id serial PRIMARY KEY,
  bounty_id int NOT NULL REFERENCES bounties(id),
  application_id int NOT NULL REFERENCES applications(id),
  contributor_id int NOT NULL REFERENCES users(id),
  version int NOT NULL DEFAULT 1,
  description text NOT NULL,
  links jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','under_review','revision_requested','approved','rejected','disputed')),
  review_note text,
  reviewed_by int REFERENCES users(id),
  reviewed_at timestamptz,
  receipt text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, version)
);
CREATE UNIQUE INDEX submissions_one_active ON submissions(application_id) WHERE status IN ('submitted','under_review');
CREATE INDEX submissions_bounty_idx ON submissions(bounty_id);

CREATE TABLE security_reports (
  id serial PRIMARY KEY,
  ref text NOT NULL UNIQUE,
  bounty_id int NOT NULL REFERENCES bounties(id),
  researcher_id int NOT NULL REFERENCES users(id),
  title text NOT NULL,
  asset text NOT NULL,
  component text NOT NULL DEFAULT '',
  version text NOT NULL DEFAULT '',
  vuln_category text NOT NULL,
  suggested_severity text NOT NULL CHECK (suggested_severity IN ('critical','high','medium','low','informational')),
  description text NOT NULL,
  impact text NOT NULL,
  expected text NOT NULL DEFAULT '',
  observed text NOT NULL DEFAULT '',
  repro_steps text NOT NULL,
  remediation text NOT NULL DEFAULT '',
  contact text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','triaging','needs_info','accepted','duplicate','out_of_scope','rejected','resolved')),
  final_severity text CHECK (final_severity IN ('critical','high','medium','low','informational')),
  severity_rationale text,
  duplicate_of int REFERENCES security_reports(id),
  reviewer_id int REFERENCES users(id),
  disclosure text NOT NULL DEFAULT 'private' CHECK (disclosure IN ('private','coordinating','disclosed')),
  reward_units numeric(38,0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_reports_bounty_idx ON security_reports(bounty_id);

CREATE TABLE report_comments (
  id serial PRIMARY KEY,
  report_id int NOT NULL REFERENCES security_reports(id),
  author_id int NOT NULL REFERENCES users(id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE files (
  id text PRIMARY KEY,
  owner_id int NOT NULL REFERENCES users(id),
  purpose text NOT NULL CHECK (purpose IN ('submission','report','dispute','payment')),
  parent_id int,
  original_name text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  sha256 text NOT NULL,
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_parent_idx ON files(purpose, parent_id);

CREATE TABLE payments (
  id serial PRIMARY KEY,
  ref text NOT NULL UNIQUE,
  bounty_id int NOT NULL REFERENCES bounties(id),
  kind text NOT NULL CHECK (kind IN ('funding','payout','refund')),
  method text NOT NULL CHECK (method IN ('manual','test','xeris')),
  network text NOT NULL,
  currency text NOT NULL REFERENCES currencies(code),
  expected_units numeric(38,0) NOT NULL CHECK (expected_units > 0),
  actual_units numeric(38,0),
  fee_units numeric(38,0) NOT NULL DEFAULT 0,
  network_fee_units numeric(38,0),
  payer_id int REFERENCES users(id),
  recipient_id int REFERENCES users(id),
  payer_wallet text,
  recipient_wallet text,
  tx_hash text,
  evidence text,
  evidence_by int REFERENCES users(id),
  submission_id int REFERENCES submissions(id),
  report_id int REFERENCES security_reports(id),
  status text NOT NULL CHECK (status IN ('unfunded','funding_pending','funded','payout_pending','paid','failed','refunded','disputed')),
  status_before text,
  verified_by int REFERENCES users(id),
  verified_at timestamptz,
  verification jsonb,
  idempotency_key text NOT NULL UNIQUE,
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payments_tx_unique ON payments(network, tx_hash) WHERE tx_hash IS NOT NULL;
CREATE UNIQUE INDEX payments_one_payout_per_submission ON payments(submission_id) WHERE kind = 'payout' AND status <> 'failed';
CREATE UNIQUE INDEX payments_one_payout_per_report ON payments(report_id) WHERE kind = 'payout' AND status <> 'failed';
CREATE INDEX payments_bounty_idx ON payments(bounty_id);
CREATE INDEX payments_recipient_idx ON payments(recipient_id);

CREATE TABLE payment_events (
  id serial PRIMARY KEY,
  payment_id int NOT NULL REFERENCES payments(id),
  from_status text,
  to_status text NOT NULL,
  actor_id int REFERENCES users(id),
  note text,
  data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_payment_idx ON payment_events(payment_id);

CREATE TABLE disputes (
  id serial PRIMARY KEY,
  ref text NOT NULL UNIQUE,
  bounty_id int NOT NULL REFERENCES bounties(id),
  opener_id int NOT NULL REFERENCES users(id),
  submission_id int REFERENCES submissions(id),
  payment_id int REFERENCES payments(id),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','resolved','rejected')),
  outcome text,
  resolution text,
  resolved_by int REFERENCES users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX disputes_one_active ON disputes(bounty_id, COALESCE(submission_id, 0), COALESCE(payment_id, 0)) WHERE status IN ('open','under_review');

CREATE TABLE notifications (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id),
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);

CREATE TABLE audit_logs (
  id serial PRIMARY KEY,
  actor_id int REFERENCES users(id),
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}',
  ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created_idx ON audit_logs(created_at DESC);
CREATE INDEX audit_logs_resource_idx ON audit_logs(resource_type, resource_id);

CREATE TABLE rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count int NOT NULL
)`,
  },
  {
    /* signed Xeris transfers are checked, stored, then submitted by the server (the wallet only signs) */
    id: '002_xeris_signed_tx',
    sql: `ALTER TABLE payments ADD COLUMN IF NOT EXISTS signed_tx text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS submit_slot numeric(20,0)`,
  },
];
