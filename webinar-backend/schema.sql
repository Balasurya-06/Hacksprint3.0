CREATE TABLE IF NOT EXISTS webinar_state (id boolean PRIMARY KEY CHECK(id), room text);
INSERT INTO webinar_state VALUES(true,NULL) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS webinar_guest (room text, identity text, admin boolean DEFAULT false, owner boolean DEFAULT false, blocked int[] DEFAULT '{}', PRIMARY KEY(room,identity));
CREATE TABLE IF NOT EXISTS webinar_attempt (bucket text PRIMARY KEY, attempts int DEFAULT 1, expires timestamptz);
