-- English artwork per program; public pages fall back to thumbnail_url when null.
ALTER TABLE programs ADD COLUMN IF NOT EXISTS thumbnail_url_en TEXT;
