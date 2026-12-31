// Storefront category chip definitions mapped directly to live Neon PostgreSQL queries.
// Never mutates or renames existing product categories in the database.

export const STORE_CATEGORIES = [
  { key: "all", label: "All Products", sql: "TRUE" },
  { key: "fresh_produce", label: "Fresh Produce", sql: "p.category IN ('Fruits', 'Vegetables')" },
  { key: "fruits", label: "Fruits", sql: "p.category = 'Fruits'" },
  { key: "vegetables", label: "Vegetables", sql: "p.category = 'Vegetables'" },
  { key: "dairy_eggs", label: "Dairy & Eggs", sql: "p.category = 'Dairy' OR p.name ILIKE '%egg%'" },
  {
    key: "bakery_breakfast",
    label: "Bakery & Breakfast",
    sql: "(p.category = 'Bakery' OR p.name ILIKE ANY (ARRAY['%oats%', '%wheat%', '%bread%', '%biscuit%', '%cookie%', '%cracker%', '%cereal%', '%corn%']))",
  },
  { key: "beverages_juices", label: "Beverages & Juices", sql: "p.category = 'Beverages'" },
  { key: "snacks_drinks", label: "Snacks & Drinks", sql: "p.category IN ('Snacks', 'Beverages')" },
  { key: "pantry_grains", label: "Pantry & Grains", sql: "p.category IN ('Grains', 'Grains, Flours & Dals', 'Pantry')" },
  {
    key: "spices_masalas",
    label: "Spices & Masalas",
    sql: "(p.category ILIKE '%spice%' OR p.category ILIKE '%masala%' OR p.name ILIKE ANY (ARRAY['%spice%', '%masala%', '%turmeric%', '%pepper%', '%cumin%', '%coriander%', '%chilli%']))",
  },
  { key: "household_care", label: "Household & Care", sql: "p.category IN ('Household', 'Cleaning & Laundry', 'Personal Care & Toiletries')" },
  { key: "combo_meals", label: "Combo Meals", isComboLink: true, staticCount: 4 },
];

export const STORE_CATEGORY_MAP = Object.fromEntries(
  STORE_CATEGORIES.map((c) => [c.key, c])
);
