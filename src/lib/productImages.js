// Product images are sourced strictly from verified real URLs stored in Neon
// PostgreSQL (product_meta.image_url). When a product does not yet have a
// verified matching photo (or the image fails to load), a clean inline SVG
// placeholder is used — never an unrelated generic grocery photograph.

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getCategoryPalette(category) {
  const cat = String(category || "").toLowerCase();
  if (cat.includes("fruit")) return { bg: "#eef7ee", accent: "#2f7a46", text: "#1e4f2d" };
  if (cat.includes("vegetable")) return { bg: "#edf6f0", accent: "#2a6f4c", text: "#194530" };
  if (cat.includes("dairy")) return { bg: "#eef5fb", accent: "#35669a", text: "#1e3d5e" };
  if (cat.includes("bakery")) return { bg: "#faf3ea", accent: "#9a632c", text: "#5f3b17" };
  if (cat.includes("beverage")) return { bg: "#eef6f6", accent: "#286e75", text: "#164348" };
  if (cat.includes("snack")) return { bg: "#fbf3eb", accent: "#a35b2a", text: "#633516" };
  if (cat.includes("spice") || cat.includes("masala") || cat.includes("oil")) {
    return { bg: "#fbf2e9", accent: "#a15022", text: "#612f13" };
  }
  if (cat.includes("grain") || cat.includes("flour") || cat.includes("dal") || cat.includes("pantry")) {
    return { bg: "#f6f3ea", accent: "#7f6834", text: "#4c3e1e" };
  }
  if (cat.includes("clean") || cat.includes("household") || cat.includes("personal")) {
    return { bg: "#eff4f7", accent: "#3b657d", text: "#213a49" };
  }
  return { bg: "#f2f5f2", accent: "#3b6e52", text: "#1f3d2d" };
}

export function buildProductPlaceholder(product) {
  const name = String(product?.name || "Grovia Item").trim();
  const category = String(product?.category || "Grovia Catalog").trim();
  const shortName = name.length > 26 ? `${name.slice(0, 24)}…` : name;
  const shortCat = category.length > 28 ? `${category.slice(0, 26)}…` : category;
  const { bg, accent, text } = getCategoryPalette(category);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
  <rect width="480" height="360" fill="${bg}"/>
  <circle cx="240" cy="142" r="46" fill="${accent}" opacity="0.14"/>
  <rect x="218" y="122" width="44" height="40" rx="8" fill="none" stroke="${accent}" stroke-width="3.5"/>
  <path d="M226 150l10-12 8 9 7-8 5 11" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="240" y="222" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="22" font-weight="600" fill="${text}">${escapeXml(shortName)}</text>
  <text x="240" y="250" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="14" fill="${accent}" opacity="0.9">${escapeXml(shortCat)}</text>
  <text x="240" y="280" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="12" fill="${text}" opacity="0.55">Photo pending verification</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const FALLBACK_GROCERY_IMAGE = buildProductPlaceholder({
  name: "Product",
  category: "Grovia",
});

export function getFallbackProductImage(product) {
  return buildProductPlaceholder(product);
}

export function getProductImage(product) {
  const custom = String(product?.image_url || "").trim();
  if (custom && /^(https?:\/\/|\/)/i.test(custom)) {
    return custom;
  }
  return buildProductPlaceholder(product);
}
