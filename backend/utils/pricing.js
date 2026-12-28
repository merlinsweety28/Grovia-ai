export const SQL_IS_DISCOUNTED =
    "(p.original_price IS NOT NULL AND p.original_price > p.price AND COALESCE(p.discount_percentage, 0) > 0)";

export const SQL_SELLING_PRICE = "COALESCE(m.discounted_price, p.price)::numeric";

/**
 * Validates selling price (`price`) and optional `original_price`,
 * automatically computing `discount_percentage`.
 *
 * Also supports legacy callers sending `discounted_price` without `original_price`.
 */
export function resolveProductPricing({ price, original_price, discounted_price, fallbackPrice, fallbackOriginalPrice } = {}) {
    const rawPrice = price !== undefined && price !== "" && price !== null ? Number(price) : Number(fallbackPrice);
    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
        return { error: "Valid selling price is required" };
    }

    const hasExplicitOriginal = original_price !== undefined;
    const rawOriginalInput = hasExplicitOriginal ? original_price : fallbackOriginalPrice;
    const hasLegacyDiscount =
        !hasExplicitOriginal &&
        discounted_price !== undefined &&
        discounted_price !== "" &&
        discounted_price !== null;

    if (hasLegacyDiscount) {
        const legacyDiscount = Number(discounted_price);
        if (!Number.isFinite(legacyDiscount) || legacyDiscount < 0 || legacyDiscount > rawPrice) {
            return { error: "Discounted price must be between 0 and regular price" };
        }
        if (legacyDiscount < rawPrice && rawPrice > 0) {
            const pct = Math.min(100, Math.round(((rawPrice - legacyDiscount) / rawPrice) * 10000) / 100);
            return {
                price: Number(legacyDiscount.toFixed(2)),
                original_price: Number(rawPrice.toFixed(2)),
                discount_percentage: pct,
            };
        }
        return {
            price: Number(rawPrice.toFixed(2)),
            original_price: null,
            discount_percentage: 0,
        };
    }

    if (rawOriginalInput === undefined || rawOriginalInput === "" || rawOriginalInput === null) {
        return {
            price: Number(rawPrice.toFixed(2)),
            original_price: null,
            discount_percentage: 0,
        };
    }

    const originalPrice = Number(rawOriginalInput);
    if (!Number.isFinite(originalPrice) || originalPrice < 0) {
        return { error: "Original price must be a valid non-negative number" };
    }
    if (originalPrice < rawPrice) {
        return { error: "Original price cannot be less than selling price" };
    }
    if (originalPrice === rawPrice || originalPrice === 0) {
        return {
            price: Number(rawPrice.toFixed(2)),
            original_price: null,
            discount_percentage: 0,
        };
    }

    const discountPercentage = Math.min(100, Math.round(((originalPrice - rawPrice) / originalPrice) * 10000) / 100);
    return {
        price: Number(rawPrice.toFixed(2)),
        original_price: Number(originalPrice.toFixed(2)),
        discount_percentage: discountPercentage,
    };
}
