CREATE TABLE IF NOT EXISTS webinar_state (id boolean PRIMARY KEY CHECK(id), room text);
INSERT INTO webinar_state VALUES(true,NULL) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS webinar_guest (room text, identity text, admin boolean DEFAULT false, owner boolean DEFAULT false, blocked int[] DEFAULT '{}', PRIMARY KEY(room,identity));
CREATE TABLE IF NOT EXISTS webinar_attempt (bucket text PRIMARY KEY, attempts int DEFAULT 1, expires timestamptz);

ALTER TABLE webinar_guest ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT 'Participant';
CREATE TABLE IF NOT EXISTS webinar_message (
  room text NOT NULL,
  id uuid NOT NULL,
  author text NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (room, id)
);
ALTER TABLE webinar_message ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS webinar_message_recent ON webinar_message(room, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS webinar_viewer (
  room text NOT NULL,
  visit uuid NOT NULL,
  identity text NOT NULL,
  name text NOT NULL,
  seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(room, visit)
);
