-- Grovia Safe Additive Migration: Deals & Discounts
-- Adds original_price and discount_percentage to the existing `products` table.
-- Keeps `products.price` as the canonical selling price.
-- Does NOT delete, truncate, or reset any existing product records.

ALTER TABLE products
    ADD COLUMN IF NOT EXISTS original_price NUMERIC(10, 2)
        CHECK (original_price IS NULL OR original_price >= 0),
    ADD COLUMN IF NOT EXISTS discount_percentage NUMERIC(5, 2) DEFAULT 0
        CHECK (discount_percentage IS NULL OR (discount_percentage >= 0 AND discount_percentage <= 100));

-- Safely backfill any existing legacy product_meta.discounted_price records
-- (only where original_price is still NULL and discounted_price < price).
UPDATE products p
SET original_price = p.price,
    price = m.discounted_price,
    discount_percentage = ROUND(((p.price - m.discounted_price) / p.price) * 100, 2)
FROM product_meta m
WHERE m.product_id = p.id
  AND p.original_price IS NULL
  AND m.discounted_price IS NOT NULL
  AND p.price > 0
  AND m.discounted_price < p.price;

-- Clear migrated legacy values so products.price is the single source of truth.
UPDATE product_meta m
SET discounted_price = NULL
FROM products p
WHERE m.product_id = p.id
  AND m.discounted_price IS NOT NULL
  AND p.original_price IS NOT NULL
  AND p.price = m.discounted_price;

CREATE INDEX IF NOT EXISTS idx_products_discount_pct
    ON products (discount_percentage DESC)
    WHERE original_price IS NOT NULL AND discount_percentage > 0;
