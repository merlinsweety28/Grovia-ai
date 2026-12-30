import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pool from "../db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationSql = fs.readFileSync(
  path.resolve(__dirname, "../migrations/004_add_combos_tables.sql"),
  "utf8"
);

// Helper: find an existing product by exact/normalized name (avoid duplicates!)
// or insert it once with realistic price & stock if genuinely missing.
async function getOrCreateProduct(client, spec) {
  const existingExact = await client.query(
    "SELECT id, name, category, COALESCE(original_price, price) AS price, stock FROM products WHERE LOWER(TRIM(name)) = LOWER($1) LIMIT 1",
    [spec.name]
  );
  if (existingExact.rows.length > 0) {
    return existingExact.rows[0];
  }

  if (spec.matchExisting) {
    const existingMatch = await client.query(
      "SELECT id, name, category, COALESCE(original_price, price) AS price, stock FROM products WHERE name ILIKE $1 AND stock > 5 ORDER BY id ASC LIMIT 1",
      [spec.matchExisting]
    );
    if (existingMatch.rows.length > 0) {
      return existingMatch.rows[0];
    }
  }

  const inserted = await client.query(
    `INSERT INTO products (name, category, price, original_price, discount_percentage, stock, description, brand)
     VALUES ($1, $2, $3, $3, 0, $4, $5, $6)
     RETURNING id, name, category, price, stock`,
    [spec.name, spec.category, spec.price, spec.stock, spec.description, spec.brand || "Grovia Kitchen"]
  );
  const prod = inserted.rows[0];

  await client.query(
    `INSERT INTO product_meta (product_id, unit, image_url, is_available, updated_at)
     VALUES ($1, $2, $3, TRUE, NOW())
     ON CONFLICT (product_id) DO NOTHING`,
    [prod.id, spec.unit || "pack", spec.image_url || null]
  );

  return prod;
}

const COMBO_DEFS = [
  {
    slug: "biryani-combo",
    name: "Biryani Combo",
    description: "Everything you need to cook fragrant, restaurant-style dum biryani at home.",
    image_url: "https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=80",
    discount_percentage: 10,
    ingredients: [
      { name: "Basmati Rice", category: "Grains", price: 140, stock: 80, unit: "1 kg", quantity: 1, description: "Long-grain aromatic basmati rice ideal for biryani." },
      { name: "Fresh Mint Leaves", category: "Vegetables", price: 25, stock: 60, unit: "1 bunch", quantity: 1, description: "Fresh aromatic mint leaves for layering biryani." },
      { name: "Fresh Coriander Leaves", category: "Vegetables", price: 20, stock: 70, unit: "1 bunch", quantity: 1, description: "Crisp green coriander leaves for garnish and aroma." },
      { name: "Red Onions", matchExisting: "%onion%", category: "Vegetables", price: 45, stock: 120, unit: "1 kg", quantity: 1, description: "Fresh onions for golden caramelized birista." },
      { name: "Biryani Masala", category: "Spices", price: 65, stock: 90, unit: "100 g", quantity: 1, description: "Authentic blend of whole and ground biryani spices." },
      { name: "Ginger Garlic Paste", category: "Spices", price: 55, stock: 85, unit: "200 g", quantity: 1, description: "Rich, smooth ginger garlic paste for marination." },
    ],
  },
  {
    slug: "pasta-combo",
    name: "Pasta Combo",
    description: "A complete Italian dinner kit with pasta, tangy sauce, herbs, veggies, and cheese.",
    image_url: "https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=900&q=80",
    discount_percentage: 8,
    ingredients: [
      { name: "Penne Pasta", category: "Grains", price: 95, stock: 90, unit: "500 g", quantity: 1, description: "Durum wheat semolina penne pasta." },
      { name: "Italian Pasta Sauce", category: "Pantry", price: 125, stock: 65, unit: "400 g", quantity: 1, description: "Slow-simmered tomato basil pasta sauce." },
      { name: "Dried Oregano", category: "Spices", price: 60, stock: 75, unit: "40 g", quantity: 1, description: "Aromatic Mediterranean dried oregano seasoning." },
      { name: "Red Chilli Flakes", category: "Spices", price: 50, stock: 80, unit: "50 g", quantity: 1, description: "Crushed spicy red chilli flakes for pasta & pizza." },
      { name: "Mixed Fresh Vegetables", matchExisting: "%carrot%", category: "Vegetables", price: 55, stock: 70, unit: "500 g", quantity: 1, description: "Fresh seasonal vegetables for pasta tossing." },
      { name: "Cheddar Cheese", matchExisting: "%cheese%", category: "Dairy", price: 130, stock: 55, unit: "200 g", quantity: 1, description: "Creamy melting cheese for pasta toppings." },
    ],
  },
  {
    slug: "south-indian-breakfast-combo",
    name: "South Indian Breakfast Combo",
    description: "Start your morning right with fresh batter, coconut, and authentic sambar & chutney essentials.",
    image_url: "https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=900&q=80",
    discount_percentage: 10,
    ingredients: [
      { name: "Idli Dosa Batter", category: "Dairy", price: 75, stock: 60, unit: "1 kg", quantity: 1, description: "Freshly fermented stone-ground idli and dosa batter." },
      { name: "Fresh Coconut", category: "Fruits", price: 45, stock: 80, unit: "1 piece", quantity: 1, description: "Whole fresh coconut for authentic white chutney." },
      { name: "Sambar Masala", category: "Spices", price: 60, stock: 95, unit: "100 g", quantity: 1, description: "Traditional South Indian sambar spice blend." },
      { name: "Roasted Chana Dal", category: "Grains", price: 65, stock: 75, unit: "500 g", quantity: 1, description: "Crispy split roasted gram for coconut chutney." },
    ],
  },
  {
    slug: "vegetable-curry-combo",
    name: "Vegetable Curry Combo",
    description: "Farm-fresh vegetables paired with onions, tomatoes, and aromatic Indian curry spices.",
    image_url: "https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=900&q=80",
    discount_percentage: 12,
    ingredients: [
      { name: "Farm Fresh Tomatoes", matchExisting: "%tomato%", category: "Vegetables", price: 40, stock: 110, unit: "1 kg", quantity: 1, description: "Ripe juicy tomatoes for rich curry gravies." },
      { name: "Red Onions", matchExisting: "%onion%", category: "Vegetables", price: 45, stock: 120, unit: "1 kg", quantity: 1, description: "Fresh onions for everyday Indian curries." },
      { name: "Fresh Green Beans", matchExisting: "%beans%", category: "Vegetables", price: 50, stock: 85, unit: "500 g", quantity: 1, description: "Tender green beans for mixed vegetable curry." },
      { name: "Fresh Potatoes", matchExisting: "%potato%", category: "Vegetables", price: 35, stock: 130, unit: "1 kg", quantity: 1, description: "Starchy golden potatoes for hearty curries." },
      { name: "Curry Garam Masala", category: "Spices", price: 70, stock: 90, unit: "100 g", quantity: 1, description: "Warm aromatic garam masala spice blend." },
      { name: "Turmeric Powder", category: "Spices", price: 45, stock: 100, unit: "100 g", quantity: 1, description: "Pure bright golden turmeric powder." },
    ],
  },
];

const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query(migrationSql);

  for (const def of COMBO_DEFS) {
    const comboRes = await client.query(
      `INSERT INTO combos (slug, name, description, image_url, discount_percentage, is_active, updated_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         image_url = EXCLUDED.image_url,
         updated_at = NOW()
       RETURNING id`,
      [def.slug, def.name, def.description, def.image_url, def.discount_percentage]
    );
    const comboId = comboRes.rows[0].id;

    for (const ing of def.ingredients) {
      const prod = await getOrCreateProduct(client, ing);
      await client.query(
        `INSERT INTO combo_items (combo_id, product_id, quantity, unit_label)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (combo_id, product_id) DO UPDATE SET
           quantity = EXCLUDED.quantity,
           unit_label = EXCLUDED.unit_label`,
        [comboId, prod.id, ing.quantity, ing.unit]
      );
    }
  }

  await client.query("COMMIT");

  const summary = await pool.query(`
    SELECT c.id, c.name, c.discount_percentage, COUNT(ci.id)::int AS items
    FROM combos c
    LEFT JOIN combo_items ci ON ci.combo_id = c.id
    GROUP BY c.id
    ORDER BY c.id ASC
  `);
  console.log("COMBOS_SEEDED:", JSON.stringify(summary.rows));
  const totalProds = await pool.query("SELECT COUNT(*)::int AS total FROM products");
  console.log("TOTAL_PRODUCTS_AFTER_SEED:", totalProds.rows[0].total);
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Seed combos failed:", err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
