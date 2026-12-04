-- Raid damage taken over a kill (report.graph DamageTaken, Total series): fetched once, never again.
-- dtps_json = [v0, v1, ...] damage taken per second, sampled every step_ms from t0_ms after the pull ("[]" = WCL had none)
CREATE TABLE kill_damage (
  report_code TEXT NOT NULL,
  fight_id INTEGER NOT NULL,
  t0_ms INTEGER NOT NULL,
  step_ms REAL NOT NULL,
  dtps_json TEXT NOT NULL,
  PRIMARY KEY (report_code, fight_id)
);
