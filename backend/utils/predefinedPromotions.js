export const PREDEFINED_PROMOTIONS = new Map([
  ["WINTER-RICE-01", { productId: 1, originalPrice: 65.21, discountPercent: 15, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-MILK-02", { productId: 2, originalPrice: 34.38, discountPercent: 10, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-APPLE-03", { productId: 3, originalPrice: 136.18, discountPercent: 15, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-TOMATO-04", { productId: 4, originalPrice: 44.35, discountPercent: 20, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-CREAM-07", { productId: 7, originalPrice: 137.98, discountPercent: 18, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-OATS-08", { productId: 8, originalPrice: 83.98, discountPercent: 20, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-TEA-09", { productId: 9, originalPrice: 505.76, discountPercent: 15, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-CHIPS-10", { productId: 10, originalPrice: 190.14, discountPercent: 25, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-GUAVA-12", { productId: 12, originalPrice: 121.70, discountPercent: 15, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
  ["WINTER-SOAP-95", { productId: 95, originalPrice: 24.69, discountPercent: 20, startsAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-31T23:59:59.999Z" }],
]);

export function resolvePredefinedPromotion(code, productId, now = Date.now()) {
  const promotion = PREDEFINED_PROMOTIONS.get(String(code || ""));
  if (!promotion || promotion.productId !== Number(productId)) return null;
  if (now < Date.parse(promotion.startsAt) || now > Date.parse(promotion.expiresAt)) return null;
  return { ...promotion, discountedPrice: Number((promotion.originalPrice * (1 - promotion.discountPercent / 100)).toFixed(2)) };
}
