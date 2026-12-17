ALTER TABLE prospect_voice_notes
  ADD COLUMN IF NOT EXISTS transcript text,
  ADD COLUMN IF NOT EXISTS transcript_status text,
  ADD COLUMN IF NOT EXISTS transcript_error text,
  ADD COLUMN IF NOT EXISTS transcribed_at timestamptz;

ALTER TABLE prospect_voice_notes
  DROP CONSTRAINT IF EXISTS ck_prospect_voice_notes_transcript_status;
ALTER TABLE prospect_voice_notes
  ADD CONSTRAINT ck_prospect_voice_notes_transcript_status
  CHECK (transcript_status IS NULL OR transcript_status IN ('pending', 'processing', 'done', 'failed'));
