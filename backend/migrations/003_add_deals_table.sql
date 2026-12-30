-- Migration 003: Dedicated admin-controlled deals table
-- Only active, non-expired deals in this table display discounts.
-- Normal products always display their original prices.

CREATE TABLE IF NOT EXISTS product_deals (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    deal_type VARCHAR(40) NOT NULL DEFAULT 'hot_deal',
    original_price NUMERIC(10, 2) NOT NULL CHECK (original_price >= 0),
    discount_percentage NUMERIC(5, 2) NOT NULL CHECK (discount_percentage > 0 AND discount_percentage <= 100),
    discounted_price NUMERIC(10, 2) NOT NULL CHECK (discounted_price >= 0 AND discounted_price <= original_price),
    start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expiry_date TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INTEGER REFERENCES app_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_deals_valid_dates CHECK (expiry_date > start_date),
    CONSTRAINT product_deals_valid_type CHECK (
        deal_type IN ('hot_deal', 'flash_sale', 'bestseller', 'limited_time')
    )
);

CREATE INDEX IF NOT EXISTS idx_product_deals_product_id ON product_deals(product_id);
CREATE INDEX IF NOT EXISTS idx_product_deals_active_window ON product_deals(is_active, start_date, expiry_date);
CREATE INDEX IF NOT EXISTS idx_product_deals_type ON product_deals(deal_type);
