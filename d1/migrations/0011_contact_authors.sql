-- 작은 우편함 threads show each message's profile token and nickname. The inquirer's profile is copied
-- onto the inquiry (its first message) and onto each of their replies when written, as stories and
-- comments copy theirs. Operator replies carry none: they show the operator profile the site ships
-- (data/contact-operator-profile.json). Older rows stay NULL and show the unset token.
-- Generated from docs/supabase-exit/d1-schema/schema.src.sql by gen_schema.py: edit the source
-- and regenerate (check.py fails when they differ). Once applied to a remote database, never
-- change this file; add a new migration section to the source instead.

ALTER TABLE contact_inquiries ADD COLUMN nickname TEXT CHECK (length(nickname) BETWEEN 1 AND 24);
ALTER TABLE contact_inquiries ADD COLUMN avatar_id TEXT
  CHECK (length(avatar_id) BETWEEN 1 AND 40 AND avatar_id NOT GLOB '*[^A-Z0-9_]*');
ALTER TABLE contact_inquiries ADD COLUMN avatar_kind TEXT CHECK (avatar_kind IN ('character', 'boss'));
ALTER TABLE contact_inquiries ADD COLUMN palette_id TEXT
  CHECK (length(palette_id) BETWEEN 1 AND 40 AND palette_id NOT GLOB '*[^-a-z0-9_]*');
ALTER TABLE contact_inquiries ADD COLUMN palette_swapped INTEGER NOT NULL DEFAULT 0 CHECK (palette_swapped IN (0, 1));

ALTER TABLE contact_inquiry_messages ADD COLUMN nickname TEXT CHECK (length(nickname) BETWEEN 1 AND 24);
ALTER TABLE contact_inquiry_messages ADD COLUMN avatar_id TEXT
  CHECK (length(avatar_id) BETWEEN 1 AND 40 AND avatar_id NOT GLOB '*[^A-Z0-9_]*');
ALTER TABLE contact_inquiry_messages ADD COLUMN avatar_kind TEXT CHECK (avatar_kind IN ('character', 'boss'));
ALTER TABLE contact_inquiry_messages ADD COLUMN palette_id TEXT
  CHECK (length(palette_id) BETWEEN 1 AND 40 AND palette_id NOT GLOB '*[^-a-z0-9_]*');
ALTER TABLE contact_inquiry_messages ADD COLUMN palette_swapped INTEGER NOT NULL DEFAULT 0 CHECK (palette_swapped IN (0, 1));
