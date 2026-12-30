-- Add database-backed egg products without changing existing catalog prices.
-- Product names are checked case-insensitively so rerunning this is safe.
WITH egg_products(name, category, price, stock, description, brand, unit) AS (
  VALUES
    ('White Eggs (6 Pack)', 'Dairy', 48.00::numeric, 60, 'Clean, quality white eggs with a delicate flavour. Convenient pack of 6.', 'Grovia Fresh', 'pack of 6 eggs'),
    ('Brown Eggs (10 Pack)', 'Dairy', 85.00::numeric, 48, 'Naturally brown-shelled eggs with rich flavour, packed fresh in a tray of 10.', 'Grovia Fresh', 'pack of 10 eggs'),
    ('Country Eggs (Nattu Kozhi Muttai, 6 Pack)', 'Dairy', 120.00::numeric, 36, 'Traditional country hen eggs, carefully selected and packed fresh. Pack of 6.', 'Grovia Fresh', 'pack of 6 eggs'),
    ('Organic Eggs (12 Pack)', 'Dairy', 180.00::numeric, 24, 'Organic farm eggs from responsibly raised hens, packed in a protective tray of 12.', 'Green Meadow Organic', 'pack of 12 eggs'),
    ('Farm Fresh Eggs (30 Pack)', 'Dairy', 270.00::numeric, 20, 'Fresh, everyday eggs from local farms in a value tray of 30.', 'Grovia Farm', 'pack of 30 eggs')
)
INSERT INTO products (name, category, price, stock, description, brand)
SELECT e.name, e.category, e.price, e.stock, e.description, e.brand
FROM egg_products e
WHERE NOT EXISTS (
  SELECT 1 FROM products p WHERE LOWER(BTRIM(p.name)) = LOWER(BTRIM(e.name))
);

WITH egg_products(name, unit) AS (
  VALUES
    ('White Eggs (6 Pack)', 'pack of 6 eggs'),
    ('Brown Eggs (10 Pack)', 'pack of 10 eggs'),
    ('Country Eggs (Nattu Kozhi Muttai, 6 Pack)', 'pack of 6 eggs'),
    ('Organic Eggs (12 Pack)', 'pack of 12 eggs'),
    ('Farm Fresh Eggs (30 Pack)', 'pack of 30 eggs')
)
INSERT INTO product_meta (product_id, unit, image_url, is_available, updated_at)
SELECT p.id, e.unit,
       'https://images.unsplash.com/photo-1506976785307-8732e854ad03?auto=format&fit=crop&w=900&q=80',
       TRUE, NOW()
FROM products p
JOIN egg_products e ON LOWER(BTRIM(p.name)) = LOWER(BTRIM(e.name))
WHERE NOT EXISTS (
  SELECT 1 FROM product_meta m WHERE m.product_id = p.id
);
