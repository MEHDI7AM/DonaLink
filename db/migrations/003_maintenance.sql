-- Bookkeeping for the maintenance job (expiry warnings and collection reminders are sent once).
ALTER TABLE collection_appointments ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;
ALTER TABLE donations               ADD COLUMN IF NOT EXISTS expiry_warned_at timestamptz;

-- The job looks these up every run.
CREATE INDEX IF NOT EXISTS donations_deadline_idx ON donations (collection_deadline) WHERE status IN ('active', 'paused');
CREATE INDEX IF NOT EXISTS appointments_confirmed_date_idx ON collection_appointments (date) WHERE status = 'confirmed';
