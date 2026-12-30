// Curated high-resolution grocery product photographs (Unsplash CDN).
// Used when a Neon PostgreSQL product does not have a custom image_url set.
const u = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=640&q=80`;

const KEYWORD_IMAGES = [
  // Fruits
  { match: ["apple"], url: u("1560806887-1e4cd0b6cbd6") },
  { match: ["banana"], url: u("1571771894821-ce9b6c11b08e") },
  { match: ["mango"], url: u("1553279768-865429fa0078") },
  { match: ["orange", "citrus"], url: u("1547514701-42782101795e") },
  { match: ["grape"], url: u("1537640538966-79f369143f8f") },
  { match: ["papaya"], url: u("1517282009859-f000ec3b26fe") },
  { match: ["guava"], url: u("1536511132770-e5058c7e8c46") },
  { match: ["pineapple"], url: u("1550258987-190a2d41a8ba") },

  // Vegetables
  { match: ["tomato"], url: u("1592924357228-91a4daadcfea") },
  { match: ["potato"], url: u("1518977676601-b53f82aba655") },
  { match: ["onion"], url: u("1508747703725-719777637510") },
  { match: ["carrot"], url: u("1598170845058-32b9d6a5da37") },
  { match: ["bean"], url: u("1567375698348-5d9d5ae99de0") },
  { match: ["cabbage"], url: u("1594282486552-05b4d80fbb9f") },
  { match: ["spinach", "leafy", "greens"], url: u("1576045057995-568f588f82fb") },
  { match: ["cucumber"], url: u("1449300079323-02e209d9d3a6") },

  // Dairy & Eggs
  { match: ["milk"], url: u("1563636619-e9143da7973b") },
  { match: ["egg"], url: u("1506976785307-8732e854ad03") },
  { match: ["butter"], url: u("1589985270826-4b7bb135bc9d") },
  { match: ["cheese", "paneer"], url: u("1486297678162-eb2a19b0a32d") },
  { match: ["curd", "yogurt", "cream"], url: u("1488477181946-6428a0291777") },

  // Bakery, Grains & Staples
  { match: ["pasta", "penne", "spaghetti"], url: u("1621996346565-e3dbc646d9a9") },
  { match: ["sauce"], url: u("1572441713132-c542fc4fe282") },
  { match: ["batter", "idli", "dosa"], url: u("1630383249896-424e482df921") },
  { match: ["mint", "coriander", "herb", "oregano"], url: u("1576045057995-568f588f82fb") },
  { match: ["ginger", "garlic"], url: u("1615485500704-8e990f9900f7") },
  { match: ["bread", "bun", "bakery"], url: u("1509440159596-0249088772ff") },
  { match: ["rice"], url: u("1586201375761-83865001e31c") },
  { match: ["wheat", "flour", "atta"], url: u("1509440159596-0249088772ff") },
  { match: ["oat", "cereal"], url: u("1517673132405-a56a62b18caf") },
  { match: ["barley", "millet", "quinoa", "dal", "lentil", "pulse"], url: u("1586201375761-83865001e31c") },
  { match: ["corn"], url: u("1551754655-cd27e38d2076") },
  { match: ["oil"], url: u("1474979266404-7eaacbcd87c5") },
  { match: ["spice", "masala", "turmeric", "pepper", "cumin", "coriander", "chilli", "flake"], url: u("1596040033229-a9821ebd058d") },

  // Beverages
  { match: ["green tea"], url: u("1556881286-fc6915169721") },
  { match: ["coffee"], url: u("1509042239860-f550ce710b93") },
  { match: ["tea"], url: u("1544787219-7f47ccb76574") },
  { match: ["coconut water", "coconut"], url: u("1525385133512-2f3bdd039054") },
  { match: ["juice"], url: u("1600271886742-f049cd451bba") },

  // Snacks
  { match: ["biscuit", "cookie"], url: u("1499636136210-6f4ee915583e") },
  { match: ["chip", "crisp"], url: u("1566478989037-eec170784d0b") },
  { match: ["popcorn"], url: u("1578849278619-e73505e9610f") },
  { match: ["cracker"], url: u("1558961363-fa8fdf82db35") },

  // Household
  { match: ["soap"], url: u("1600857544200-b2f666a9a2ec") },
  { match: ["detergent", "dishwash", "cleaner"], url: u("1585421514738-01798e348b17") },
  { match: ["tissue", "paper"], url: u("1584556812952-905ffd0c611a") },
];

const CATEGORY_IMAGES = {
  fruits: u("1619566636858-adf3ef46400b"),
  vegetables: u("1540420773420-3366772f4999"),
  dairy: u("1550583724-b2692b85b150"),
  grains: u("1574323347407-f5e1ad6d020b"),
  beverages: u("1544145945-f90425340c7e"),
  snacks: u("1621939514649-280e2ee25f60"),
  household: u("1583947215259-38e31be8751f"),
};

export const FALLBACK_GROCERY_IMAGE = u("1542838132-92c53300491e");

export function getFallbackProductImage(product) {
  const cat = String(product?.category || "").trim().toLowerCase();
  if (cat && CATEGORY_IMAGES[cat]) return CATEGORY_IMAGES[cat];
  return FALLBACK_GROCERY_IMAGE;
}

export function getProductImage(product) {
  const custom = String(product?.image_url || "").trim();
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom;
  }

  const name = String(product?.name || "").toLowerCase();
  for (const entry of KEYWORD_IMAGES) {
    if (entry.match.some((kw) => name.includes(kw))) {
      return entry.url;
    }
  }

  return getFallbackProductImage(product);
}
