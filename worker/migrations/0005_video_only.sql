-- Abate somente a parcela gratuita já usada na data da troca.
-- Não gera saldo, não muda o histórico e não vale para novos cadastros.
ALTER TABLE daily_quotas ADD COLUMN legacy_used INTEGER NOT NULL DEFAULT 0
  CHECK (legacy_used BETWEEN 0 AND 10 AND legacy_used <= used_photos);

UPDATE daily_quotas
SET legacy_used = MIN(10, used_photos)
WHERE quota_date = DATE('now', '-3 hours') AND used_photos > 0;
