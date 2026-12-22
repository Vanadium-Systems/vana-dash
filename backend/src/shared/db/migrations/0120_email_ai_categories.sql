-- offer, accounting, alert and jobs join the AI categories.
ALTER TABLE email_threads
  DROP CONSTRAINT IF EXISTS ck_email_threads_ai_category;
ALTER TABLE email_threads
  ADD CONSTRAINT ck_email_threads_ai_category
  CHECK (ai_category IS NULL OR ai_category IN ('lead', 'offer', 'support', 'invoice', 'accounting', 'alert', 'jobs', 'noise'));
