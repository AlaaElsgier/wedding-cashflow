-- MySQL 5.7 / MariaDB compatible. Safe to run repeatedly.
CREATE TABLE IF NOT EXISTS users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  phone         VARCHAR(20)  NOT NULL,
  name          VARCHAR(80)  NOT NULL,
  currency      VARCHAR(8)   NOT NULL DEFAULT 'د.ل',
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  failed_logins INT UNSIGNED NOT NULL DEFAULT 0,
  locked_until  DATETIME NULL,
  created_at    DATETIME NOT NULL,
  last_login_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id         CHAR(64) NOT NULL,            -- sha256 of the cookie token (the token itself is never stored)
  user_id    BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_sessions_user (user_id),
  KEY ix_sessions_exp (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One plan per user (same model as the original planner): opening balance, first month, length in months, minimum balance.
CREATE TABLE IF NOT EXISTS plans (
  user_id       BIGINT UNSIGNED NOT NULL,
  start_balance BIGINT NOT NULL DEFAULT 0,
  start_month   CHAR(7) NULL,                  -- 'YYYY-MM'; NULL until the user picks one (client defaults to the current month)
  months        SMALLINT UNSIGNED NOT NULL DEFAULT 12,
  buffer        BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at    DATETIME NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_plans_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  label   VARCHAR(30) NOT NULL,
  color   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cat_user_label (user_id, label),
  CONSTRAINT fk_cat_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per entry. A repeating entry is ONE row: `date` is its first month, `times` its length (NULL = until the plan ends),
-- `skip` = occurrence numbers removed from a single month, `done` = occurrence numbers marked as done (JSON text, kept portable).
CREATE TABLE IF NOT EXISTS entries (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(120) NOT NULL,
  amount     DECIMAL(15,3) NOT NULL,
  type       ENUM('in','out') NOT NULL,
  date       CHAR(10) NOT NULL,                -- 'YYYY-MM-DD'
  cat        VARCHAR(24) NOT NULL DEFAULT 'other',   -- built-in id (wedding, house, living, income, other) or 'c<categories.id>'
  is_on      TINYINT(1) NOT NULL DEFAULT 1,
  is_repeat  TINYINT(1) NOT NULL DEFAULT 0,
  times      SMALLINT UNSIGNED NULL,
  skip       TEXT NOT NULL,
  done       TEXT NOT NULL,
  note       VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_entries_user (user_id, date),
  CONSTRAINT fk_entries_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
