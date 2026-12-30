-- Additive customer features: persistent wishlist, verified review linkage,
-- and expanded order tracking states. Existing products and orders are retained.
CREATE TABLE IF NOT EXISTS wishlist_items (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_wishlist_user_created ON wishlist_items(user_id, created_at DESC);

ALTER TABLE product_reviews
  ADD COLUMN IF NOT EXISTS order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_purchase BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (
  status IN ('placed', 'payment_pending', 'payment_failed', 'confirmed', 'packed',
             'ready_for_pickup', 'out_for_delivery', 'shipped', 'delivered',
             'completed', 'cancelled')
);
