CREATE TABLE reward_intents (
  operation_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quota_date TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','credited'))
);
CREATE INDEX reward_pending ON reward_intents(user_id,status,expires_ms);
CREATE TABLE reward_transactions (
  transaction_id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL UNIQUE REFERENCES reward_intents(operation_id) ON DELETE CASCADE,
  quota_date TEXT NOT NULL,
  completed_ms INTEGER NOT NULL,
  ad_unit TEXT NOT NULL,
  bonus_photos INTEGER NOT NULL,
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- O INSERT condicional e o gatilho formam uma única transação SQLite.
CREATE TRIGGER reward_credit AFTER INSERT ON reward_transactions BEGIN
  UPDATE reward_intents SET status='credited' WHERE operation_id=NEW.operation_id AND status='pending';
  SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'invalid intent') END;
  INSERT INTO daily_quotas(user_id,quota_date,bonus_photos,reward_count)
    VALUES((SELECT user_id FROM reward_intents WHERE operation_id=NEW.operation_id),NEW.quota_date,NEW.bonus_photos,1)
    ON CONFLICT(user_id,quota_date) DO UPDATE SET bonus_photos=bonus_photos+excluded.bonus_photos,
      reward_count=reward_count+1,updated_at=CURRENT_TIMESTAMP;
END;
