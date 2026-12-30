const ACTIVE_FROM = "2026-12-01T00:00:00.000Z";
const ACTIVE_UNTIL = "2027-01-31T23:59:59.999Z";

export const PREDEFINED_PROMOTIONS = [
  { code: "WINTER-RICE-01", productId: 1, name: "Rice", category: "Grains", originalPrice: 65.21, discountPercent: 15, badge: "PANTRY PICK", imageCategory: "Grains" },
  { code: "WINTER-MILK-02", productId: 2, name: "Milk", category: "Dairy", originalPrice: 34.38, discountPercent: 10, badge: "DAILY ESSENTIAL", imageCategory: "Dairy" },
  { code: "WINTER-APPLE-03", productId: 3, name: "Apple", category: "Fruits", originalPrice: 136.18, discountPercent: 15, badge: "FRESH FIND", imageCategory: "Fruits" },
  { code: "WINTER-TOMATO-04", productId: 4, name: "Tomato", category: "Vegetables", originalPrice: 44.35, discountPercent: 20, badge: "MARKET SAVER", imageCategory: "Vegetables" },
  { code: "WINTER-CREAM-07", productId: 7, name: "Daily Cream 3", category: "Dairy", originalPrice: 137.98, discountPercent: 18, badge: "CREAMY DEAL", imageCategory: "Dairy" },
  { code: "WINTER-OATS-08", productId: 8, name: "Daily Oats 4", category: "Grains", originalPrice: 83.98, discountPercent: 20, badge: "BREAKFAST DEAL", imageCategory: "Grains" },
  { code: "WINTER-TEA-09", productId: 9, name: "Daily Green Tea 5", category: "Beverages", originalPrice: 505.76, discountPercent: 15, badge: "TEA TIME", imageCategory: "Beverages" },
  { code: "WINTER-CHIPS-10", productId: 10, name: "Special Chips 6", category: "Snacks", originalPrice: 190.14, discountPercent: 25, badge: "SNACK BREAK", imageCategory: "Snacks" },
  { code: "WINTER-GUAVA-12", productId: 12, name: "Natural Guava 8", category: "Fruits", originalPrice: 121.70, discountPercent: 15, badge: "FRESH PICK", imageCategory: "Fruits" },
  { code: "WINTER-SOAP-95", productId: 95, name: "Premium Soap 91", category: "Personal Care", originalPrice: 24.69, discountPercent: 20, badge: "CARE ESSENTIAL", imageCategory: "Household" },
].map((offer) => ({
  ...offer,
  discountedPrice: Number((offer.originalPrice * (1 - offer.discountPercent / 100)).toFixed(2)),
  startsAt: ACTIVE_FROM,
  expiresAt: ACTIVE_UNTIL,
  dealType: "limited_time",
}));

export function isPromotionActive(offer, now = Date.now()) {
  return now >= new Date(offer.startsAt).getTime() && now <= new Date(offer.expiresAt).getTime();
}
