-- 010_ai_agent_upgrades.sql
-- Enable trigram similarity for fuzzy grocery search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram indexes for fast fuzzy matching across 5,000+ products
CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING gin (LOWER(name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_brand_trgm ON products USING gin (LOWER(COALESCE(brand, '')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_category_trgm ON products USING gin (LOWER(COALESCE(category, '')) gin_trgm_ops);

-- Full-text search index
CREATE INDEX IF NOT EXISTS idx_products_fts ON products USING gin (
    to_tsvector('english', COALESCE(name, '') || ' ' || COALESCE(brand, '') || ' ' || COALESCE(category, '') || ' ' || COALESCE(description, ''))
);

-- Persistent conversation state for multi-turn memory
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS state JSONB DEFAULT '{}'::jsonb;

-- Customer support requests table
CREATE TABLE IF NOT EXISTS support_requests (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES app_users(id) ON DELETE CASCADE,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    subject VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(80) DEFAULT 'general',
    status VARCHAR(40) DEFAULT 'open',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_requests_user ON support_requests(user_id, created_at DESC);
