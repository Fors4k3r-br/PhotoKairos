-- Os índices de retenção complementam os índices por conta.
CREATE INDEX IF NOT EXISTS quota_age ON daily_quotas(quota_date);
CREATE INDEX IF NOT EXISTS usage_age ON usage_events(created_at);
CREATE INDEX IF NOT EXISTS reward_age ON reward_events(created_at);
CREATE INDEX IF NOT EXISTS intent_age ON reward_intents(status,expires_ms);
CREATE INDEX IF NOT EXISTS receipt_age ON reward_transactions(received_at);

CREATE TABLE IF NOT EXISTS edition_history (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  previous_edition TEXT NOT NULL,
  new_edition TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS history_user ON edition_history(user_id);
CREATE TRIGGER IF NOT EXISTS record_edition AFTER UPDATE OF edition ON users
WHEN OLD.edition <> NEW.edition BEGIN
  INSERT INTO edition_history(user_id,previous_edition,new_edition)
  VALUES(NEW.id,OLD.edition,NEW.edition);
END;
