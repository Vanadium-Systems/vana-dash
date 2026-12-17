ALTER TABLE email_threads
  ADD COLUMN IF NOT EXISTS ai_category text,
  ADD COLUMN IF NOT EXISTS ai_priority text,
  ADD COLUMN IF NOT EXISTS ai_confidence numeric(3, 2),
  ADD COLUMN IF NOT EXISTS ai_needs_reply boolean,
  ADD COLUMN IF NOT EXISTS ai_classified_message_id uuid,
  ADD COLUMN IF NOT EXISTS ai_summary text,
  ADD COLUMN IF NOT EXISTS ai_summary_last_message_id uuid,
  ADD COLUMN IF NOT EXISTS ai_updated_at timestamptz;

ALTER TABLE email_threads
  DROP CONSTRAINT IF EXISTS ck_email_threads_ai_category;
ALTER TABLE email_threads
  ADD CONSTRAINT ck_email_threads_ai_category
  CHECK (ai_category IS NULL OR ai_category IN ('lead', 'support', 'invoice', 'noise'));

ALTER TABLE email_threads
  DROP CONSTRAINT IF EXISTS ck_email_threads_ai_priority;
ALTER TABLE email_threads
  ADD CONSTRAINT ck_email_threads_ai_priority
  CHECK (ai_priority IS NULL OR ai_priority IN ('low', 'normal', 'high'));
