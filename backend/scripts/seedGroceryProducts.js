import pool from "../db.js";

const GROCERY_PRODUCTS = [
  // Cleaning & Laundry
  {
    name: "Harpic Power Plus Toilet Cleaner",
    category: "Cleaning & Laundry",
    brand: "Harpic",
    price: 99,
    stock: 60,
    unit: "500 ml",
    description: "Harpic disinfectant toilet cleaner liquid for bathroom cleaning and stain removal.",
  },
  {
    name: "Lizol Disinfectant Surface & Floor Cleaner",
    category: "Cleaning & Laundry",
    brand: "Lizol",
    price: 115,
    stock: 55,
    unit: "500 ml",
    description: "Lizol citrus floor cleaner and disinfectant surface cleaner liquid.",
  },
  {
    name: "Vim Dishwash Gel Liquid",
    category: "Cleaning & Laundry",
    brand: "Vim",
    price: 105,
    stock: 80,
    unit: "500 ml",
    description: "Vim lemon dishwash liquid gel for utensils and kitchenware.",
  },
  {
    name: "Pril Lime Dishwash Liquid",
    category: "Cleaning & Laundry",
    brand: "Pril",
    price: 95,
    stock: 45,
    unit: "425 ml",
    description: "Pril lime dishwash liquid for tough grease removal on dishes.",
  },
  {
    name: "Surf Excel Easy Wash Detergent Powder",
    category: "Cleaning & Laundry",
    brand: "Surf Excel",
    price: 135,
    stock: 70,
    unit: "1 kg",
    description: "Surf Excel laundry detergent powder for bright and clean clothes.",
  },

  // Personal Care & Toiletries
  {
    name: "Dove Cream Beauty Bathing Bar",
    category: "Personal Care & Toiletries",
    brand: "Dove",
    price: 65,
    stock: 90,
    unit: "100 g",
    description: "Dove moisturizing bathing soap bar for soft skin.",
  },
  {
    name: "Lifebuoy Total 10 Soap",
    category: "Personal Care & Toiletries",
    brand: "Lifebuoy",
    price: 36,
    stock: 110,
    unit: "125 g",
    description: "Lifebuoy antibacterial bathing soap.",
  },
  {
    name: "Colgate Strong Teeth Toothpaste",
    category: "Personal Care & Toiletries",
    brand: "Colgate",
    price: 95,
    stock: 85,
    unit: "150 g",
    description: "Colgate anticavity toothpaste for daily oral care.",
  },
  {
    name: "Head & Shoulders Cool Menthol Shampoo",
    category: "Personal Care & Toiletries",
    brand: "Head & Shoulders",
    price: 185,
    stock: 50,
    unit: "180 ml",
    description: "Head & Shoulders anti-dandruff shampoo.",
  },

  // Grains, Flours & Dals
  {
    name: "Sona Masoori Raw Rice",
    category: "Grains, Flours & Dals",
    brand: "India Gate",
    price: 320,
    stock: 90,
    unit: "5 kg",
    description: "Premium Sona Masoori raw rice for daily meals.",
  },
  {
    name: "Ponni Boiled Rice",
    category: "Grains, Flours & Dals",
    brand: "Grovia Select",
    price: 295,
    stock: 100,
    unit: "5 kg",
    description: "South Indian Ponni boiled rice, soft and aromatic.",
  },
  {
    name: "Basmati Rice Classic",
    category: "Grains, Flours & Dals",
    brand: "Daawat",
    price: 145,
    stock: 75,
    unit: "1 kg",
    description: "Long grain Basmati rice for biryani and pulao.",
  },
  {
    name: "Toor Dal (Thuvaram Paruppu)",
    category: "Grains, Flours & Dals",
    brand: "Tata Sampann",
    price: 165,
    stock: 80,
    unit: "1 kg",
    description: "Unpolished Toor dal / Thuvaram paruppu for sambar and dal.",
  },
  {
    name: "Pottukadalai (Roasted Gram)",
    category: "Grains, Flours & Dals",
    brand: "Grovia Select",
    price: 72,
    stock: 65,
    unit: "500 g",
    description: "Pottukadalai / Roasted gram / Dalia split for chutney and snacks.",
  },
  {
    name: "Aval (Thick Poha / Flattened Rice)",
    category: "Grains, Flours & Dals",
    brand: "Grovia Select",
    price: 48,
    stock: 70,
    unit: "500 g",
    description: "Aval / Poha / Flattened rice for breakfast upma and snacks.",
  },
  {
    name: "Semiya (Roasted Vermicelli)",
    category: "Grains, Flours & Dals",
    brand: "Bambino",
    price: 42,
    stock: 85,
    unit: "400 g",
    description: "Semiya / Vermicelli for upma, kheer, and payasam.",
  },
  {
    name: "Aashirvaad Whole Wheat Atta",
    category: "Grains, Flours & Dals",
    brand: "Aashirvaad",
    price: 265,
    stock: 60,
    unit: "5 kg",
    description: "Whole wheat flour / atta for soft rotis and chapatis.",
  },

  // Oils, Spices & Masalas
  {
    name: "Gold Winner Refined Sunflower Oil",
    category: "Oils, Spices & Masalas",
    brand: "Gold Winner",
    price: 155,
    stock: 90,
    unit: "1 L",
    description: "Refined sunflower cooking oil.",
  },
  {
    name: "Idhayam Gingelly Sesame Oil",
    category: "Oils, Spices & Masalas",
    brand: "Idhayam",
    price: 340,
    stock: 50,
    unit: "1 L",
    description: "Pure gingelly / sesame cooking oil (Nallennai).",
  },
  {
    name: "Kallu Uppu (Crystal Salt)",
    category: "Oils, Spices & Masalas",
    brand: "Grovia Select",
    price: 22,
    stock: 120,
    unit: "1 kg",
    description: "Kallu uppu / Crystal salt / Rock sea salt for traditional cooking.",
  },
  {
    name: "Tata Iodized Cooking Salt",
    category: "Oils, Spices & Masalas",
    brand: "Tata",
    price: 28,
    stock: 150,
    unit: "1 kg",
    description: "Tata iodized cooking salt / table salt.",
  },
  {
    name: "Aachi Turmeric Powder (Manjal Thool)",
    category: "Oils, Spices & Masalas",
    brand: "Aachi",
    price: 45,
    stock: 95,
    unit: "200 g",
    description: "Pure turmeric powder / manjal thool.",
  },
  {
    name: "Aachi Chilli Powder (Milagai Thool)",
    category: "Oils, Spices & Masalas",
    brand: "Aachi",
    price: 68,
    stock: 90,
    unit: "200 g",
    description: "Red chilli powder / milagai thool.",
  },

  // Beverages, Sides & Puja
  {
    name: "Bru Instant Coffee",
    category: "Beverages, Sides & Puja",
    brand: "Bru",
    price: 145,
    stock: 70,
    unit: "100 g",
    description: "Bru instant coffee powder.",
  },
  {
    name: "3 Roses Dust Tea",
    category: "Beverages, Sides & Puja",
    brand: "3 Roses",
    price: 165,
    stock: 65,
    unit: "250 g",
    description: "Brooke Bond 3 Roses tea powder.",
  },
  {
    name: "Karpuram (Pure Camphor Tablets)",
    category: "Beverages, Sides & Puja",
    brand: "Cycle",
    price: 55,
    stock: 80,
    unit: "50 g",
    description: "Karpuram / Camphor tablets for daily puja and aarti.",
  },
  {
    name: "Cycle Three in One Agarbatti",
    category: "Beverages, Sides & Puja",
    brand: "Cycle",
    price: 60,
    stock: 85,
    unit: "100 g",
    description: "Fragrant agarbatti / incense sticks for puja.",
  },

  // Snacks
  {
    name: "Lay's Classic Salted Potato Chips",
    category: "Snacks",
    brand: "Lay's",
    price: 20,
    stock: 140,
    unit: "50 g",
    description: "Lay's classic salted potato chips / packaged chips.",
  },
  {
    name: "Bingo Mad Angles Achaari Masti Chips",
    category: "Snacks",
    brand: "Bingo",
    price: 20,
    stock: 120,
    unit: "60 g",
    description: "Bingo crispy triangle chips / packaged snacks.",
  },
  {
    name: "Kerala Style Banana Chips",
    category: "Snacks",
    brand: "Grovia Select",
    price: 65,
    stock: 75,
    unit: "200 g",
    description: "Crispy salted banana chips fried in coconut oil.",
  },
  {
    name: "Kurkure Masala Munch",
    category: "Snacks",
    brand: "Kurkure",
    price: 20,
    stock: 130,
    unit: "75 g",
    description: "Kurkure masala munch crunchy snack.",
  },
  {
    name: "South Indian Spicy Mixture",
    category: "Snacks",
    brand: "Haldiram's",
    price: 55,
    stock: 80,
    unit: "200 g",
    description: "Crispy South Indian mixture namkeen.",
  },
  {
    name: "Butter Murukku",
    category: "Snacks",
    brand: "A2B",
    price: 75,
    stock: 60,
    unit: "200 g",
    description: "Crunchy traditional butter murukku snack.",
  },
  {
    name: "Britannia Good Day Butter Biscuits",
    category: "Snacks",
    brand: "Britannia",
    price: 35,
    stock: 110,
    unit: "150 g",
    description: "Britannia Good Day butter cookies and biscuits.",
  },
  {
    name: "Cadbury Dairy Milk Chocolate",
    category: "Snacks",
    brand: "Cadbury",
    price: 45,
    stock: 100,
    unit: "50 g",
    description: "Cadbury Dairy Milk smooth milk chocolate bar.",
  },

  // Dairy
  {
    name: "Aavin Full Cream Milk",
    category: "Dairy",
    brand: "Aavin",
    price: 32,
    stock: 100,
    unit: "500 ml",
    description: "Fresh Aavin full cream milk.",
  },
  {
    name: "Fresh Thick Curd (Thayir)",
    category: "Dairy",
    brand: "Aavin",
    price: 35,
    stock: 80,
    unit: "400 g",
    description: "Fresh thick curd / yogurt / thayir.",
  },
  {
    name: "Amul Pasteurised Butter",
    category: "Dairy",
    brand: "Amul",
    price: 58,
    stock: 70,
    unit: "100 g",
    description: "Amul salted pasteurised butter.",
  },
  {
    name: "Amul Processed Cheese Slices",
    category: "Dairy",
    brand: "Amul",
    price: 135,
    stock: 55,
    unit: "200 g",
    description: "Amul cheese slices for sandwiches and burgers.",
  },
  {
    name: "Fresh Malai Paneer",
    category: "Dairy",
    brand: "Amul",
    price: 95,
    stock: 60,
    unit: "200 g",
    description: "Soft fresh malai paneer.",
  },

  // Vegetables
  {
    name: "Fresh Onion (Vengayam)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 42,
    stock: 150,
    unit: "1 kg",
    description: "Fresh red onions / vengayam.",
  },
  {
    name: "Fresh Tomato (Thakkali)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 36,
    stock: 140,
    unit: "1 kg",
    description: "Fresh ripe tomatoes / thakkali.",
  },
  {
    name: "Fresh Potato (Urulaikizhangu)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 38,
    stock: 140,
    unit: "1 kg",
    description: "Fresh potatoes / urulaikizhangu.",
  },
  {
    name: "Fresh Ooty Carrot",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 54,
    stock: 90,
    unit: "500 g",
    description: "Fresh crunchy Ooty carrots.",
  },
  {
    name: "Green Chilli (Pachai Milagai)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 24,
    stock: 100,
    unit: "250 g",
    description: "Fresh green chilli / pachai milagai.",
  },
  {
    name: "Fresh Garlic (Poondu)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 65,
    stock: 85,
    unit: "250 g",
    description: "Fresh garlic bulbs / poondu.",
  },
  {
    name: "Fresh Ginger (Inji)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 38,
    stock: 90,
    unit: "250 g",
    description: "Fresh ginger root / inji.",
  },

  // Fruits
  {
    name: "Fresh Yelakki Banana (Vazhaipazham)",
    category: "Fruits",
    brand: "Farm Fresh",
    price: 55,
    stock: 100,
    unit: "500 g",
    description: "Sweet Yelakki bananas / vazhaipazham.",
  },
  {
    name: "Shimla Red Apple",
    category: "Fruits",
    brand: "Farm Fresh",
    price: 165,
    stock: 70,
    unit: "1 kg",
    description: "Crisp red Shimla apples.",
  },
  {
    name: "Fresh Nagpur Orange",
    category: "Fruits",
    brand: "Farm Fresh",
    price: 95,
    stock: 75,
    unit: "1 kg",
    description: "Juicy fresh oranges.",
  },
  {
    name: "Fresh Green Grapes",
    category: "Fruits",
    brand: "Farm Fresh",
    price: 85,
    stock: 65,
    unit: "500 g",
    description: "Sweet seedless green grapes.",
  },

  // Other Essentials
  {
    name: "Farm Fresh White Eggs",
    category: "Dairy",
    brand: "Farm Fresh",
    price: 48,
    stock: 120,
    unit: "6 pcs",
    description: "Farm fresh white eggs pack of 6.",
  },
  {
    name: "Britannia White Sandwich Bread",
    category: "Bakery",
    brand: "Britannia",
    price: 45,
    stock: 80,
    unit: "400 g",
    description: "Soft white sandwich bread loaf.",
  },
  {
    name: "Maggi 2-Minute Masala Noodles",
    category: "Snacks",
    brand: "Maggi",
    price: 56,
    stock: 130,
    unit: "280 g",
    description: "Maggi 2-minute masala instant noodles pack of 4.",
  },
  {
    name: "Bambino Penne Pasta",
    category: "Grains, Flours & Dals",
    brand: "Bambino",
    price: 68,
    stock: 70,
    unit: "400 g",
    description: "Durum wheat penne pasta.",
  },
  {
    name: "Fresh Coconut (Thengai)",
    category: "Vegetables",
    brand: "Farm Fresh",
    price: 38,
    stock: 110,
    unit: "1 pc",
    description: "Fresh whole coconut / thengai for cooking and puja.",
  },
];

async function seed() {
  let inserted = 0;
  let skipped = 0;

  for (const item of GROCERY_PRODUCTS) {
    const existing = await pool.query(
      "SELECT id FROM products WHERE LOWER(name) = LOWER($1) LIMIT 1",
      [item.name]
    );

    if (existing.rows.length > 0) {
      skipped++;
      continue;
    }

    const res = await pool.query(
      `INSERT INTO products (name, category, price, original_price, stock, description, brand)
       VALUES ($1, $2, $3, $3, $4, $5, $6)
       RETURNING id`,
      [item.name, item.category, item.price, item.stock, item.description, item.brand]
    );

    const productId = res.rows[0].id;
    await pool.query(
      `INSERT INTO product_meta (product_id, unit, is_available, updated_at)
       VALUES ($1, $2, TRUE, NOW())
       ON CONFLICT (product_id) DO UPDATE SET
         unit = COALESCE(EXCLUDED.unit, product_meta.unit),
         is_available = TRUE,
         updated_at = NOW()`,
      [productId, item.unit]
    );
    inserted++;
  }

  console.log(`Seed complete: ${inserted} inserted, ${skipped} already existed.`);
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
