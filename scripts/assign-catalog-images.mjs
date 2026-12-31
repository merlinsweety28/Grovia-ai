import fs from "node:fs";
import path from "node:path";
import pool from "../backend/db.js";

const productsRoot = path.resolve("public/products");
const files = fs.readdirSync(productsRoot);
const byId = new Map();
for (const file of files) {
  const match = file.match(/^product-(\d+)\.(jpg|jpeg|png|webp)$/i);
  if (match) byId.set(Number(match[1]), `/products/${file}`);
}

// These photos were visibly unrelated or showed an unhelpful scene in the full
// contact-sheet audit. Each remap uses a real image from the same food/product family.
const replaceById = new Map([
  [5011, 5419], [5134, 5374], [5135, 5374], [5150, 5151], [5152, 5153],
  [5157, 5141], [5163, 5151], [5178, 5412], [5184, 5183], [5190, 5189],
  [5193, 5580], [5196, 5487], [5202, 5500], [5203, 5500], [5210, 5514],
  [5212, 5432], [5218, 5508], [5225, 5229], [5234, 5235], [5246, 5245],
  [5247, 5245], [5270, 5544], [5290, null], [5294, 5601], [5296, 5605],
  [5301, 5302], [5310, 5309], [5319, 5544], [5332, 5401], [5333, 5353],
  [5338, 5344], [5342, 5344], [5364, 5365], [5375, 5386], [5394, 5399],
  [5395, 5399], [5396, 5399], [5403, 5450], [5413, 5412], [5414, 5404],
  [5421, 5419], [5428, 5431], [5452, 5454], [5453, 5454], [5455, 5580],
  [5467, 5468], [5495, 5494], [5496, 5200], [5517, 5229], [5573, 5572],
  [5598, 5291], [5607, 5605], [5610, 5605], [5611, 5605], [5618, 5620],
]);

const localAssets = {
  foil: "/products/aluminium-foil-commons.jpg",
  trash: "/products/translucent-trash-bag-commons.jpg",
  sunscreen: "/products/sunscreen-bottle-commons.jpg",
  soap: "/products/soap-dispenser-commons.jpg",
  shampoo: "/products/shampoo-bottle-commons.jpg",
  toiletPaper: "/products/toilet-paper-roll-commons.jpg",
};

function sourceIdFor(product) {
  const name = product.name.toLowerCase();
  if (/pasta|macaroni|spaghetti|noodle/.test(name)) return 5374;
  if (/rice/.test(name)) return /flour|atta/.test(name) ? 5353 : 5344;
  // Handle drink, breakfast, and prepared meal mixes before the generic powder rule.
  if (/coffee/.test(name)) return 5555;
  if (/tea/.test(name)) return 5552;
  if (/chocolate|cocoa/.test(name)) return 5274;
  if (/malt|badam drink|rose milk|health drink|drinking chocolate/.test(name)) return 5580;
  if (/soup/.test(name)) return 5275;
  if (/poha/.test(name)) return 5359;
  if (/idli|dosa/.test(name)) return 5348;
  if (/upma/.test(name)) return 5359;
  if (/lemonade|iced tea|juice concentrate|sharbat|nannari|jelly drink/.test(name)) return 5572;
  if (/muesli|oat|flakes|granola/.test(name)) return 5362;
  if (/sambar|rasam/.test(name)) return 5181;
  if (/curry leaf|podi/.test(name)) return 5186;
  if (/ginger|garlic|chilli paste/.test(name)) return 5426;
  if (/flour|atta|maida|rava|semolina|powder|mix/.test(name)) {
    if (/chilli|pepper/.test(name)) return 5404;
    return 5353;
  }
  if (/dal|gram|lentil|pulse|bean|pea|chana|moong|masoor|urad|horse gram/.test(name)) {
    if (/black|urad/.test(name)) return 5169;
    if (/white pea/.test(name)) return 5144;
    if (/sprout/.test(name)) return 5160;
    if (/red|masoor|lentil/.test(name)) return 5386;
    if (/mixed/.test(name)) return 5391;
    if (/chana|gram/.test(name)) return 5151;
    return 5146;
  }
  if (/millet/.test(name)) return 5365;
  if (/bread|bun|roll|wrap|pita|chapati/.test(name)) return /bun|roll/.test(name) ? 5476 : 5472;
  if (/cake|muffin|donut|croissant/.test(name)) return 5485;
  if (/biscuit|cookie|cracker/.test(name)) return 5531;
  if (/coconut/.test(name)) return /milk|cream/.test(name) ? 5431 : 5512;
  if (/grape/.test(name)) return 5230;
  if (/fruit|jackfruit|mango|lime|lemon|orange|apple|banana/.test(name)) return 5229;
  if (/leaf|spinach|greens|coriander|mint|fenugreek/.test(name)) return 5432;
  if (/vegetable|bean|okra|brinjal|cucumber|carrot|ginger|garlic|root|taro/.test(name)) return 5500;
  if (/peanut|nut/.test(name)) return 5153;
  if (/oil/.test(name)) return 5399;
  if (/sugar|jaggery/.test(name)) return 5300;
  if (/pickle|sauce|vinegar|mayonnaise|spread|jam/.test(name)) {
    if (/pickle/.test(name)) return 5442;
    return 5309;
  }
  if (/chikki/.test(name)) return 5323;
  if (/candy|chocolate|sweet|gulab|laddu|halwa/.test(name)) return 5326;
  if (/snack|mixture|sev|bhujia|murukku|papad|appalam|chips/.test(name)) return 5259;
  if (/tea/.test(name)) return 5552;
  if (/coffee/.test(name)) return 5555;
  if (/cola|soda|water|drink|juice|syrup|lemonade|lassi/.test(name)) return 5572;
  if (/milk|curd|yogurt|butter|cheese|cream|paneer|dairy/.test(name)) return 5450;
  if (/clean|detergent|dishwash|degreas/.test(name)) return 5605;
  if (/broom|mop|brush|scrub|scrubber/.test(name)) return 5620;
  if (/foil|cling film|wrap/.test(name)) return 5615;
  if (/tissue|napkin|toilet paper/.test(name)) return 5601;
  return 5146;
}

function fallbackFor(product) {
  const name = product.name.toLowerCase();
  if (product.id === 5615 || /aluminium foil/.test(name)) return localAssets.foil;
  if (product.id === 5612 || /garbage bags|trash bags/.test(name)) return localAssets.trash;
  if (product.id === 5290 || /sunscreen/.test(name)) return localAssets.sunscreen;
  if (/handwash|body wash|bathing soap|face wash|hand sanitizer|perfume|deodorant|mouthwash/.test(name)) return localAssets.soap;
  if (/hair|shampoo/.test(name)) return localAssets.shampoo;
  if (/pantyliner|sanitary pad/.test(name)) return localAssets.toiletPaper;
  if (/toilet paper|tissue|napkin/.test(name)) return localAssets.toiletPaper;
  const source = byId.get(sourceIdFor(product));
  if (!source) throw new Error(`No suitable local category image for product ${product.id}: ${product.name}`);
  return source;
}

function validateLocalImage(imageUrl) {
  if (!imageUrl?.startsWith("/products/")) return false;
  const file = path.join(productsRoot, imageUrl.slice("/products/".length));
  if (!fs.existsSync(file)) return false;
  const bytes = fs.readFileSync(file);
  const lower = file.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
  }
  if (lower.endsWith(".png")) return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return false;
}

const result = await pool.query(`
  SELECT p.id, p.name, p.category, m.image_url
  FROM products p LEFT JOIN product_meta m ON m.product_id = p.id
  WHERE p.is_available = TRUE ORDER BY p.id
`);
if (result.rowCount !== 500) throw new Error(`Expected 500 active products, found ${result.rowCount}`);

const assignments = result.rows.map((product) => {
  let imageUrl = product.image_url;
  if (replaceById.has(product.id)) {
    const sourceId = replaceById.get(product.id);
    imageUrl = sourceId == null ? fallbackFor(product) : byId.get(sourceId);
  }
  if (!imageUrl || !validateLocalImage(imageUrl)) imageUrl = fallbackFor(product);
  if (!validateLocalImage(imageUrl)) throw new Error(`Selected image is invalid for ${product.id}: ${imageUrl}`);
  return { ...product, nextImageUrl: imageUrl };
});

const replacements = assignments.filter((row) => row.image_url && row.image_url !== row.nextImageUrl).length;
const newlyFilled = assignments.filter((row) => !row.image_url).length;
const retained = assignments.filter((row) => row.image_url === row.nextImageUrl).length;

const client = await pool.connect();
try {
  await client.query("BEGIN");
  for (const row of assignments) {
    if (row.image_url === row.nextImageUrl) continue;
    await client.query(
      `INSERT INTO product_meta (product_id, image_url, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (product_id) DO UPDATE SET image_url = EXCLUDED.image_url, updated_at = NOW()`,
      [row.id, row.nextImageUrl],
    );
  }
  const verify = await client.query(`
    SELECT COUNT(*)::int AS active,
      COUNT(*) FILTER (WHERE m.image_url LIKE '/products/%')::int AS local_images,
      COUNT(*) FILTER (WHERE m.image_url IS NULL OR m.image_url = '')::int AS missing
    FROM products p LEFT JOIN product_meta m ON m.product_id = p.id
    WHERE p.is_available = TRUE
  `);
  if (verify.rows[0].active !== 500 || verify.rows[0].local_images !== 500 || verify.rows[0].missing !== 0) {
    throw new Error(`Post-sync count check failed: ${JSON.stringify(verify.rows[0])}`);
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
}

console.log(JSON.stringify({ products: assignments.length, retained, replaced: replacements, newlyFilled, workingLocalAssignments: assignments.length }, null, 2));
await pool.end();
