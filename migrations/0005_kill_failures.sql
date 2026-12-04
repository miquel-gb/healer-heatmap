-- Kills that could not be fetched (private/deleted report, not a kill…): skipped until retry_after,
-- so a repeated load does not spend points on them again
CREATE TABLE kill_failures (
  report_code TEXT NOT NULL,
  fight_id INTEGER NOT NULL,
  error TEXT,
  retry_after INTEGER NOT NULL,
  PRIMARY KEY (report_code, fight_id)
);
