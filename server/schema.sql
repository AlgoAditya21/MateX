CREATE TABLE IF NOT EXISTS players (
  id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  name text NOT NULL,
  rating integer NOT NULL DEFAULT 1200,
  wins integer NOT NULL DEFAULT 0,
  games integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS match_results (
  id uuid PRIMARY KEY,
  white_id uuid NOT NULL REFERENCES players (id),
  black_id uuid NOT NULL REFERENCES players (id),
  winner char(1) CHECK (winner IN ('w', 'b')),
  reason text NOT NULL,
  rated boolean NOT NULL,
  pgn text NOT NULL,
  rating_delta integer NOT NULL DEFAULT 0,
  played_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS players_rating_rank
  ON players (rating DESC, wins DESC, id) WHERE games > 0;
CREATE INDEX IF NOT EXISTS players_wins_rank
  ON players (wins DESC, rating DESC, id) WHERE games > 0;

ALTER TABLE match_results ADD COLUMN IF NOT EXISTS time_control text NOT NULL DEFAULT 'blitz';

CREATE INDEX IF NOT EXISTS match_results_white_history
  ON match_results (white_id, played_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS match_results_black_history
  ON match_results (black_id, played_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS match_results_expiry
  ON match_results (played_at, id);

CREATE TABLE IF NOT EXISTS computer_match_results (
  id uuid NOT NULL,
  player_id uuid NOT NULL REFERENCES players (id),
  winner char(1) CHECK (winner IN ('w', 'b')),
  reason text NOT NULL,
  pgn text NOT NULL,
  time_control text NOT NULL,
  played_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, id)
);

CREATE INDEX IF NOT EXISTS computer_match_results_history ON computer_match_results (player_id, played_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS computer_match_results_expiry ON computer_match_results (played_at, player_id, id);

CREATE TABLE IF NOT EXISTS live_games (
  id uuid PRIMARY KEY,
  state jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS live_game_players (
  player_id uuid PRIMARY KEY REFERENCES players (id),
  game_id uuid NOT NULL REFERENCES live_games (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS live_game_players_game ON live_game_players (game_id);

ALTER TABLE players ADD COLUMN IF NOT EXISTS username text;
CREATE UNIQUE INDEX IF NOT EXISTS players_username ON players (username);

CREATE TABLE IF NOT EXISTS account_credentials (
  player_id uuid PRIMARY KEY REFERENCES players (id),
  email text UNIQUE,
  password_hash text,
  google_subject text UNIQUE,
  CHECK ((email IS NOT NULL AND password_hash IS NOT NULL AND google_subject IS NULL)
     OR (email IS NULL AND password_hash IS NULL AND google_subject IS NOT NULL))
);

ALTER TABLE account_credentials ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE account_credentials ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE account_credentials ADD COLUMN IF NOT EXISTS last_signed_in_at timestamptz;
CREATE INDEX IF NOT EXISTS account_credentials_sign_in_expiry ON account_credentials (last_signed_in_at, player_id)
  WHERE last_signed_in_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS account_sign_ins (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES account_credentials (player_id),
  signed_in_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX IF NOT EXISTS account_sign_ins_expiry ON account_sign_ins (signed_in_at, id);

CREATE TABLE IF NOT EXISTS account_sessions (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES account_credentials (player_id),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS account_sessions_expiry ON account_sessions (expires_at);

CREATE TABLE IF NOT EXISTS friendships (
  pair_key text PRIMARY KEY,
  sender uuid NOT NULL REFERENCES players (id),
  recipient uuid NOT NULL REFERENCES players (id),
  accepted boolean NOT NULL DEFAULT false,
  CHECK (sender <> recipient)
);

CREATE TABLE IF NOT EXISTS player_blocks (
  owner uuid NOT NULL REFERENCES players (id),
  target uuid NOT NULL REFERENCES players (id),
  PRIMARY KEY (owner, target),
  CHECK (owner <> target)
);

CREATE TABLE IF NOT EXISTS challenge_preferences (
  player_id uuid PRIMARY KEY REFERENCES players (id),
  policy text NOT NULL CHECK (policy IN ('anyone', 'friends', 'nobody'))
);

CREATE TABLE IF NOT EXISTS player_reports (
  id uuid PRIMARY KEY,
  reporter uuid NOT NULL REFERENCES players (id),
  target uuid NOT NULL REFERENCES players (id),
  reason text NOT NULL,
  details text NOT NULL,
  reported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter, target, reason),
  CHECK (reporter <> target)
);
