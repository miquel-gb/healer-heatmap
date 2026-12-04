-- Fight start relative to the report start (ms): events queries and cast times need it
ALTER TABLE kills ADD COLUMN fight_start_ms INTEGER;
-- Version (fingerprint) of the CD catalog the stored casts were fetched with; NULL = no casts yet
ALTER TABLE kills ADD COLUMN casts_catalog TEXT;
