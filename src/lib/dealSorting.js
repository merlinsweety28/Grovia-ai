function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function timestampValue(value) {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function comparePromotions(a, b, sort) {
  const tieBreak = () => String(a.name || a.code || "").localeCompare(String(b.name || b.code || ""));
  if (sort === "discount_desc") {
    const aDiscount = numericValue(a.discountPercent);
    const bDiscount = numericValue(b.discountPercent);
    return (bDiscount ?? -Infinity) - (aDiscount ?? -Infinity) || tieBreak();
  }
  if (sort === "ending_soon") {
    const aExpiry = timestampValue(a.expiresAt);
    const bExpiry = timestampValue(b.expiresAt);
    return (aExpiry ?? Infinity) - (bExpiry ?? Infinity) || tieBreak();
  }
  if (sort === "price_asc" || sort === "price_desc") {
    const aPrice = numericValue(a.discountedPrice);
    const bPrice = numericValue(b.discountedPrice);
    const aSafe = aPrice ?? (sort === "price_asc" ? Infinity : -Infinity);
    const bSafe = bPrice ?? (sort === "price_asc" ? Infinity : -Infinity);
    return (sort === "price_asc" ? aSafe - bSafe : bSafe - aSafe) || tieBreak();
  }
  const aCreated = timestampValue(a.createdAt) ?? timestampValue(a.startsAt);
  const bCreated = timestampValue(b.createdAt) ?? timestampValue(b.startsAt);
  return (bCreated ?? -Infinity) - (aCreated ?? -Infinity) || tieBreak();
}

export function sortFeaturedPromotions(promotions, sort) {
  return [...promotions].sort((a, b) => comparePromotions(a, b, sort));
}
