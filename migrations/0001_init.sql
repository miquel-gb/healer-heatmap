-- Nivel "kill": no cambia nunca; se purga por zona al cambiar de temporada
CREATE TABLE kills (
  report_code TEXT NOT NULL,
  fight_id INTEGER NOT NULL,
  zone_id INTEGER,
  encounter_id INTEGER,
  difficulty INTEGER,
  guild TEXT,
  region TEXT,
  kill_date INTEGER,
  duration_ms INTEGER,
  comp_signature TEXT,          -- p.ej. "DiscPriest|HolyPaladin|RestoDruid|RestoShaman"
  phases_json TEXT,             -- [{id, start_ms}]
  status TEXT,                  -- details_ok | casts_ok | boss_ok
  fetched_at INTEGER,
  PRIMARY KEY (report_code, fight_id)
);
CREATE INDEX kills_by_zone ON kills (zone_id);

CREATE TABLE kill_healers (report_code TEXT NOT NULL, fight_id INTEGER NOT NULL, actor_id INTEGER, class_id INTEGER, spec_id INTEGER, name TEXT);
CREATE INDEX kill_healers_by_kill ON kill_healers (report_code, fight_id);

CREATE TABLE casts (report_code TEXT NOT NULL, fight_id INTEGER NOT NULL, actor_id INTEGER, spell_id INTEGER, t_ms INTEGER, target_id INTEGER);
CREATE INDEX casts_by_kill ON casts (report_code, fight_id);

CREATE TABLE boss_events (report_code TEXT NOT NULL, fight_id INTEGER NOT NULL, ability_id INTEGER, t_ms INTEGER, kind TEXT); -- cast | debuff
CREATE INDEX boss_events_by_kill ON boss_events (report_code, fight_id);

-- Nivel "ranking": caduca
CREATE TABLE rankings (
  encounter_id INTEGER NOT NULL,
  difficulty INTEGER NOT NULL,
  metric TEXT NOT NULL,
  filter TEXT NOT NULL,
  kill_ids_json TEXT,           -- [[report_code, fight_id], ...] (<= 25, en orden)
  fetched_at INTEGER,
  PRIMARY KEY (encounter_id, difficulty, metric, filter)
);

-- Bloqueo para no repetir la misma carga en paralelo
CREATE TABLE locks (key TEXT PRIMARY KEY, expires_at INTEGER);

-- Metadatos de juego (caché 24 h): zonas, clases/specs
CREATE TABLE game_meta (key TEXT PRIMARY KEY, json TEXT, fetched_at INTEGER);
