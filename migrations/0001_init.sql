-- Slice Stack: jugadores, partidas, actividad, eventos, amigos y grupos (mismo molde que Orbit Hop).
-- Plazos (DEC-064): partidas 30 días; el resto 12 meses; todo se borra tras 12 meses sin entrar.
-- Los borra el cron diario del Worker (purge en src/server/worker.ts).

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,           -- id de Telegram
  name TEXT NOT NULL,               -- nombre + inicial del apellido, para el ranking
  lang TEXT,                        -- idioma de Telegram (en, es, ...), sin el @usuario
  created_at INTEGER NOT NULL,      -- ms
  last_seen INTEGER NOT NULL,
  -- Tutorial fantasma de la primera partida (DEC-058): 1 cuando lo vio entero o lo cortó.
  tutorial_done INTEGER NOT NULL DEFAULT 0,
  -- Código del jugador para el link de la tarjeta (no es su ID de Telegram).
  ref_code TEXT,
  -- 1 = recibe el aviso "te pasaron" (interruptor Alerts del menú).
  alerts_on INTEGER NOT NULL DEFAULT 1,
  -- 1 = el jugador permitió que el bot le escriba (allows_write_to_pm o requestWriteAccess).
  can_write INTEGER NOT NULL DEFAULT 0,
  -- Última tarjeta preparada (savePreparedInlineMessage): se reusa mientras sea el mismo día y piso y no venza.
  share_key TEXT,
  share_id TEXT,
  share_exp INTEGER                 -- segundos (expiration_date de Telegram)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_ref_code ON users (ref_code);

-- Una fila por partida, Daily o Practice. Las de Practice también se rehacen en el servidor.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  mode TEXT NOT NULL,               -- daily, practice
  day TEXT NOT NULL,                -- AAAA-MM-DD UTC
  seed INTEGER NOT NULL,
  rules TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  status TEXT NOT NULL,             -- open, done, rejected, abandoned
  reason TEXT,                      -- por qué se rechazó
  clean INTEGER NOT NULL DEFAULT 0, -- 1: el servidor rehizo la partida y dio igual
  floor INTEGER NOT NULL DEFAULT 0, -- pisos apilados (el puntaje)
  perfects INTEGER NOT NULL DEFAULT 0,
  taps INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  grows INTEGER NOT NULL DEFAULT 0, -- veces que el bloque volvió a crecer
  golds INTEGER NOT NULL DEFAULT 0, -- pisos dorados (cada 10)
  width INTEGER NOT NULL DEFAULT 0, -- ancho del último bloque
  cut_px INTEGER NOT NULL DEFAULT 0,-- px cortados en total
  cause TEXT,                       -- miss o time (60 min)
  duration_ms INTEGER NOT NULL DEFAULT 0, -- reloj del juego
  wall_ms INTEGER NOT NULL DEFAULT 0,     -- tiempo real de empezar a terminar
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_user_day ON runs (user_id, day, mode);
CREATE INDEX IF NOT EXISTS runs_day ON runs (day);

-- Mejor resultado del Daily por jugador y día: pisos, desempatan los perfectos, después el primero.
CREATE TABLE IF NOT EXISTS daily_best (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  floor INTEGER NOT NULL,
  perfects INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (day, user_id)
);
CREATE INDEX IF NOT EXISTS daily_best_rank ON daily_best (day, floor DESC, perfects DESC, at);

-- Una fila por jugador y día activo (retención).
CREATE TABLE IF NOT EXISTS activity (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  source TEXT,                      -- de dónde entró el primer toque del día (start_param)
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

-- Una fila por jugador, día y tipo de evento, con contador.
CREATE TABLE IF NOT EXISTS events (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'server', -- server o reported (lo avisó el juego)
  PRIMARY KEY (user_id, day, event)
) WITHOUT ROWID;

-- Amigos por tarjeta: una fila por sentido, (A, B) y (B, A). Se borran con el jugador.
CREATE TABLE IF NOT EXISTS friends (
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  since INTEGER NOT NULL,           -- ms
  PRIMARY KEY (user_id, friend_id)
) WITHOUT ROWID;

-- Quien abrió el juego desde un grupo. chat_instance identifica el chat sin decir cuál es.
CREATE TABLE IF NOT EXISTS group_members (
  chat_instance TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  joined_at INTEGER NOT NULL,       -- ms
  PRIMARY KEY (chat_instance, user_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS group_members_user ON group_members (user_id);
