CREATE TABLE IF NOT EXISTS accounts(
 id text PRIMARY KEY, email text UNIQUE NOT NULL, password_hash text NOT NULL,
 balance bigint NOT NULL DEFAULT 0, reserved bigint NOT NULL DEFAULT 0,
 CHECK (balance >= reserved AND reserved >= 0)
);
CREATE TABLE IF NOT EXISTS api_keys(
 id text PRIMARY KEY, owner text NOT NULL REFERENCES accounts, digest text UNIQUE NOT NULL,
 prefix text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS payments(
 id text PRIMARY KEY, owner text NOT NULL REFERENCES accounts, amount bigint NOT NULL CHECK (amount>0),
 mode text NOT NULL, reference text UNIQUE, url text, reason text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed','expired')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS jobs(
 id text PRIMARY KEY, owner text NOT NULL REFERENCES accounts, idem text NOT NULL,
 payload_hash text NOT NULL, messages jsonb NOT NULL, scenario text NOT NULL, mode text NOT NULL,
 price bigint NOT NULL CHECK(price>0), cost bigint NOT NULL DEFAULT 0, result text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','succeeded','failed','review','replaced')),
 provider text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '', category text NOT NULL DEFAULT '',
 previous text REFERENCES jobs, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner,idem),
 CHECK ((status='succeeded' AND cost=price AND result<>'') OR (status<>'succeeded' AND cost=0))
);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS sandbox_auto_approved boolean NOT NULL DEFAULT false
 CHECK (NOT sandbox_auto_approved OR (mode='sandbox' AND status='completed' AND reference IS NOT NULL AND url IS NOT NULL));
CREATE UNIQUE INDEX IF NOT EXISTS one_retry_per_job ON jobs(previous);
CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(created_at) WHERE status='queued';
CREATE TABLE IF NOT EXISTS attempts(
 job_id text NOT NULL REFERENCES jobs, step integer NOT NULL CHECK(step IN (1,2)),
 provider text NOT NULL, status text NOT NULL DEFAULT 'processing',
 reason text NOT NULL DEFAULT '', category text NOT NULL DEFAULT '',
 started_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(job_id,step)
);
CREATE TABLE IF NOT EXISTS ledger(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner text NOT NULL REFERENCES accounts,
 payment_id text UNIQUE REFERENCES payments, job_id text UNIQUE REFERENCES jobs,
 amount bigint NOT NULL, balance_after bigint NOT NULL CHECK(balance_after>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((payment_id IS NOT NULL AND job_id IS NULL AND amount>0)
 OR (payment_id IS NULL AND job_id IS NOT NULL AND amount<0))
);
CREATE TABLE IF NOT EXISTS deployments(
 id text PRIMARY KEY, owner text NOT NULL REFERENCES accounts, name text NOT NULL,
 action text NOT NULL DEFAULT 'start', fixture boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','deploying','running','failed','stopped')),
 health text NOT NULL DEFAULT 'Belum diperiksa', reason text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT 'trail-text';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT ''
 CHECK (delivery_mode IN ('','inbox','offline_once','lost_ack'));
CREATE TABLE IF NOT EXISTS deliveries(
 job_id text PRIMARY KEY REFERENCES jobs, owner text NOT NULL REFERENCES accounts,
 secret text NOT NULL, status text NOT NULL DEFAULT 'queued'
 CHECK(status IN ('queued','sending','blocked','unconfirmed','delivered')),
 attempt integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deliveries_ready ON deliveries(updated_at) WHERE status='queued';
CREATE INDEX IF NOT EXISTS deliveries_owner ON deliveries(owner,updated_at DESC);
CREATE TABLE IF NOT EXISTS delivery_attempts(
 job_id text NOT NULL REFERENCES deliveries, step integer NOT NULL CHECK(step>0),
 status text NOT NULL DEFAULT 'sending', http_status integer, reason text NOT NULL DEFAULT '',
 started_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(job_id,step)
);
CREATE TABLE IF NOT EXISTS inbox(
 job_id text PRIMARY KEY REFERENCES deliveries, receipt text UNIQUE NOT NULL, result text NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS template text NOT NULL DEFAULT 'web';
CREATE INDEX IF NOT EXISTS payments_owner_created ON payments(owner,created_at DESC);
CREATE INDEX IF NOT EXISTS ledger_owner_id ON ledger(owner,id DESC);
CREATE INDEX IF NOT EXISTS api_keys_owner_created ON api_keys(owner,created_at DESC);
CREATE INDEX IF NOT EXISTS deployments_owner_created ON deployments(owner,created_at DESC);
CREATE INDEX IF NOT EXISTS jobs_owner_created ON jobs(owner,created_at DESC);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ai_demo_grant text NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS operator boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS ai_daily_usage(
 day date NOT NULL, scope text NOT NULL, used integer NOT NULL CHECK(used>0),
 PRIMARY KEY(day,scope)
);
CREATE TABLE IF NOT EXISTS job_reviews(
 job_id text PRIMARY KEY REFERENCES jobs, actor text NOT NULL,
 action text NOT NULL CHECK(action IN ('confirm_failed','retry')),
 note text NOT NULL, replacement text REFERENCES jobs, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_review_queue ON jobs(updated_at) WHERE status='review';

CREATE OR REPLACE FUNCTION uptrail_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('ut_changed',NEW.owner);
 IF TG_TABLE_NAME IN ('jobs','deployments','deliveries') THEN
   IF NEW.status='queued' THEN
     PERFORM pg_notify('ut_' || TG_TABLE_NAME,'queued');
   END IF;
 END IF;
 RETURN NEW;
END $$;
DO $$
DECLARE rel text;
BEGIN
 FOREACH rel IN ARRAY ARRAY['jobs','deployments','api_keys','payments','deliveries'] LOOP
   IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='uptrail_changes' AND tgrelid=rel::regclass) THEN
     EXECUTE format('CREATE TRIGGER uptrail_changes AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION uptrail_changed()',rel);
   END IF;
 END LOOP;
END $$;
