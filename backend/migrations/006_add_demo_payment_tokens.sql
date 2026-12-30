-- Migration 006: Demo QR payment confirmation tokens & invoice demo status label
-- Safe additive migration: preserves all 5,000+ products, orders, and users.

ALTER TABLE payments
    ADD COLUMN IF NOT EXISTS demo_token VARCHAR(80) UNIQUE,
    ADD COLUMN IF NOT EXISTS demo_token_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scan_status VARCHAR(40) NOT NULL DEFAULT 'waiting_for_scan',
    ADD COLUMN IF NOT EXISTS scanned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_payments_demo_token
    ON payments(demo_token)
    WHERE demo_token IS NOT NULL;

ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS payment_status_label VARCHAR(60) NOT NULL DEFAULT 'SIMULATED SUCCESS';
