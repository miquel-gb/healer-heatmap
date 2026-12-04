-- Version (fingerprint) of the boss ability catalog the stored boss_events were fetched with; NULL = none yet
ALTER TABLE kills ADD COLUMN boss_catalog TEXT;
