-- Keep predefined offer pricing with a customer's cart line without changing
-- product prices or inserting promotional records.
ALTER TABLE cart_items
  ADD COLUMN IF NOT EXISTS promotion_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS promotion_original_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS promotion_discounted_price NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS promotion_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_cart_items_promotion_expiry
  ON cart_items(promotion_expires_at) WHERE promotion_code IS NOT NULL;
