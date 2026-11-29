-- 잉크투성이 joins the puzzlebox rankings: the three game CHECKs gain 'inky'. SQLite cannot alter a
-- CHECK, so each table is rebuilt under its own name with its rows and indexes; foreign keys are
-- deferred so puzzlebox_best may point at puzzlebox_runs while it is swapped. D1 only (Supabase is
-- retired): inky writes no outbox rows.
-- Generated from docs/supabase-exit/d1-schema/schema.src.sql by gen_schema.py: edit the source
-- and regenerate (check.py fails when they differ). Once applied to a remote database, never
-- change this file; add a new migration section to the source instead.

PRAGMA defer_foreign_keys = on;

CREATE TABLE puzzlebox_runs_new (
  -- Supabase identity value in steps 2-4; a random integer in [2^40, 2^53) when the Worker writes.
  id INTEGER PRIMARY KEY,
  game TEXT NOT NULL CHECK (game IN ('connections', 'beta-quiz', 'inky')),
  board TEXT NOT NULL CHECK (board GLOB '[1-9]' OR board GLOB '[1-9][0-9]' OR board GLOB '[1-9][0-9][0-9]'),
  user_id TEXT NOT NULL CHECK ((user_id GLOB '????????-????-????-????-????????????' AND user_id NOT GLOB '*[^0-9a-f-]*' AND length(replace(user_id, '-', '')) = 32)),
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  score INTEGER NOT NULL,
  perfect INTEGER NOT NULL CHECK (perfect IN (0, 1)),
  -- Normalized replay the scorer returned ({guesses, rocks, rocksLeft, shown} or {questions, answers}).
  run TEXT NOT NULL CHECK (json_valid(run) AND json_type(run) = 'object' AND length(CAST(run AS BLOB)) <= 1048576),
  created_at TEXT NOT NULL CHECK ((substr(created_at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND substr(created_at, 11, 9) GLOB 'T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]' AND substr(created_at, 20) GLOB '.[0-9][0-9][0-9][0-9][0-9][0-9]Z'))
) STRICT;
-- X1 3-second burst check and 500-per-day cap: this user's runs by time.
INSERT INTO puzzlebox_runs_new SELECT * FROM puzzlebox_runs;
DROP TABLE puzzlebox_runs;
ALTER TABLE puzzlebox_runs_new RENAME TO puzzlebox_runs;
CREATE INDEX IF NOT EXISTS puzzlebox_runs_user_created ON puzzlebox_runs (user_id, created_at);

CREATE TABLE puzzlebox_best_new (
  game TEXT NOT NULL CHECK (game IN ('connections', 'beta-quiz', 'inky')),
  board TEXT NOT NULL CHECK (board GLOB '[1-9]' OR board GLOB '[1-9][0-9]' OR board GLOB '[1-9][0-9][0-9]'),
  user_id TEXT NOT NULL REFERENCES puzzlebox_players (user_id),
  score INTEGER NOT NULL,
  perfect INTEGER NOT NULL CHECK (perfect IN (0, 1)),
  -- No ON DELETE action: puzzlebox runs are never deleted.
  run_id INTEGER NOT NULL REFERENCES puzzlebox_runs (id),
  achieved_at TEXT NOT NULL CHECK ((substr(achieved_at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND substr(achieved_at, 11, 9) GLOB 'T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]' AND substr(achieved_at, 20) GLOB '.[0-9][0-9][0-9][0-9][0-9][0-9]Z')),
  attempts INTEGER NOT NULL CHECK (attempts >= 1),
  PRIMARY KEY (game, board, user_id)
) STRICT, WITHOUT ROWID;
INSERT INTO puzzlebox_best_new SELECT * FROM puzzlebox_best;
DROP TABLE puzzlebox_best;
ALTER TABLE puzzlebox_best_new RENAME TO puzzlebox_best;
CREATE INDEX IF NOT EXISTS puzzlebox_best_user_game ON puzzlebox_best (user_id, game);
CREATE INDEX IF NOT EXISTS puzzlebox_best_run ON puzzlebox_best (run_id);

CREATE TABLE puzzlebox_board_stats_new (
  game TEXT NOT NULL CHECK (game IN ('connections', 'beta-quiz', 'inky')),
  board TEXT NOT NULL CHECK (board GLOB '[1-9]' OR board GLOB '[1-9][0-9]' OR board GLOB '[1-9][0-9][0-9]'),
  players INTEGER NOT NULL DEFAULT 0,
  cleared INTEGER NOT NULL DEFAULT 0,
  perfect INTEGER NOT NULL DEFAULT 0,
  score_sum INTEGER NOT NULL DEFAULT 0,
  mistakes_sum INTEGER NOT NULL DEFAULT 0,
  rocks_sum INTEGER NOT NULL DEFAULT 0,
  purple_first INTEGER NOT NULL DEFAULT 0,
  -- Display-only integer arrays, updated element-wise by one UPDATE.
  level_solved TEXT NOT NULL DEFAULT '[0,0,0,0]' CHECK (json_valid(level_solved)
    AND json_type(level_solved) = 'array' AND json_array_length(level_solved) = 4),
  question_wrong TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(question_wrong)
    AND json_type(question_wrong) = 'array' AND json_array_length(question_wrong) <= 30),
  wrong_picks TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(wrong_picks)
    AND json_type(wrong_picks) = 'array' AND json_array_length(wrong_picks) <= 120),
  speed_sum INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, board)
) STRICT, WITHOUT ROWID;
INSERT INTO puzzlebox_board_stats_new SELECT * FROM puzzlebox_board_stats;
DROP TABLE puzzlebox_board_stats;
ALTER TABLE puzzlebox_board_stats_new RENAME TO puzzlebox_board_stats;

PRAGMA defer_foreign_keys = off;
