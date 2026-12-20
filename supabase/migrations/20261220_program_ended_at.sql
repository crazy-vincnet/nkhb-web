-- Ended corners: NULL = on air, a date = ended on that day (still public, shown with an Ended badge).
ALTER TABLE programs ADD COLUMN IF NOT EXISTS ended_at DATE;
