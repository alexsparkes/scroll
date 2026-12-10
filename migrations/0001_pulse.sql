-- Anonymous Crowd Pulse schema for Cloudflare D1 (zero accounts, zero PII).
CREATE TABLE IF NOT EXISTS article_scores (
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (lang, title)
);

CREATE INDEX IF NOT EXISTS idx_article_scores_top
  ON article_scores (lang, score DESC);

CREATE TABLE IF NOT EXISTS daily_scores (
  lang TEXT NOT NULL,
  day TEXT NOT NULL,
  score INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lang, day, score)
);
