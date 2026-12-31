import pool from "../db.js";
import { SQL_IS_DISCOUNTED, SQL_SELLING_PRICE } from "../utils/pricing.js";

const STOP_WORDS = new Set([
    "the", "and", "for", "with", "under", "below", "less", "than", "above", "over",
    "show", "give", "find", "list", "suggest", "recommend", "help", "me", "my", "our",
    "what", "which", "are", "is", "in", "on", "of", "to", "a", "an", "can", "i", "do",
    "have", "need", "want", "please", "available", "products", "product", "items",
    "item", "grocery", "groceries", "compare", "prices", "price", "cheap", "affordable",
    "budget", "family", "four", "week", "weekly", "daily", "healthy", "plan", "meal",
    "meals", "currently", "low", "stock", "prepare", "make", "cook", "reduce", "expenses",
    "rupees", "rs", "inr", "breakfast", "lunch", "dinner", "ideas", "options",
    "ingredients", "ingredient", "recipe", "recipes", "dish", "dishes", "style",
    "priced", "cost", "costs", "costing", "exactly", "exact", "worth", "equal", "equals",
    "tell", "looking", "category", "categories", "all", "any", "only", "that", "this",
    "from", "most", "within", "max", "maximum",
    "deal", "deals", "discount", "discounts", "discounted", "offer", "offers",
    "sale", "promo", "promotion", "promotions", "markdown", "saving", "savings",
    "off", "best", "top", "today", "todays", "active", "current", "percent",
    "purchase", "buy", "order", "now", "these", "here", "plain", "maligai", "names",
    "see", "want", "search", "similar", "original", "found", "least", "english",
]);

const CATEGORY_EXACT_MAP = new Map([
    ["beverage", "Beverages"],
    ["beverages", "Beverages"],
    ["dairy", "Dairy"],
    ["fruit", "Fruits"],
    ["fruits", "Fruits"],
    ["grain", "Grains"],
    ["grains", "Grains"],
    ["household", "Household"],
    ["snack", "Snacks"],
    ["snacks", "Snacks"],
    ["veg", "Vegetables"],
    ["veggie", "Vegetables"],
    ["veggies", "Vegetables"],
    ["vegetable", "Vegetables"],
    ["vegetables", "Vegetables"],
]);

export function extractQueryContext(message) {
    const raw = String(message || "");
    const lower = raw.toLowerCase();

    // Detect explicit Deals / Discounts / Sale queries
    const wantsDeals = /\b(?:deal|deals|discount|discounts|discounted|offer|offers|sale|on\s+sale|promo|promotion|promotions|markdown|save\s+money|savings|percent\s+off)\b|%\s*off/i.test(lower);

    // Only treat a query as a basket/combination request when explicitly asked
    const lineCount = String(message || "").split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const commaCount = String(message || "").split(",").filter((l) => l.trim().length > 0).length;
    const wordCount = lower.split(/\s+/).filter(Boolean).length;
    const isPastedList = lineCount >= 3 || commaCount >= 3 || wordCount >= 18;
    const wantsBasket = isPastedList || (!wantsDeals && /\b(?:basket|combo|combination|bundle|grocery\s+list|shopping\s+list|weekly\s+list|monthly\s+list|meal\s*plan|meal\s*ideas|meals|high[- ]protein|breakfast|lunch|dinner|recipe|recipes|dish|dishes|biryani|total(?:l)?ing|add\s+up|sum\s+to|mix\s+of|plan\s+for)\b/i.test(lower));

    // Extract budget cap (e.g. "under ₹2,000", "under 500", "below rs 300")
    let maxPrice = null;
    const priceMatch = lower.match(/(?:under|below|less\s+than|at\s+most|up\s*to|within|max(?:imum)?|budget(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (priceMatch) {
        const parsed = Number(priceMatch[1].replace(/,/g, ""));
        if (Number.isFinite(parsed) && parsed > 0) maxPrice = parsed;
    }

    // Exact-price requests are distinct from budget ceilings or basket requests.
    let exactPrice = null;
    if (!wantsBasket) {
        const explicitExactMatch = lower.match(
            /(?:priced\s+(?:at\s+)?(?:exactly\s+)?|price\s+(?:is\s+|of\s+)?(?:exactly\s+)?|exactly\s+(?:at\s+)?|exact(?:ly)?\s+price\s+(?:of\s+|is\s+)?|costs?\s+(?:at\s+)?|costing\s+|worth\s+|equal(?:s)?\s+to\s+|=\s*)(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i
        );
        if (explicitExactMatch) {
            const parsed = Number(explicitExactMatch[1].replace(/,/g, ""));
            if (Number.isFinite(parsed) && parsed >= 0) exactPrice = parsed;
        } else if (maxPrice === null) {
            const currencyExactMatch = lower.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
            if (currencyExactMatch) {
                const parsed = Number(currencyExactMatch[1].replace(/,/g, ""));
                if (Number.isFinite(parsed) && parsed >= 0) exactPrice = parsed;
            }
        }
    } else if (maxPrice === null) {
        // For explicit basket/combo requests with a currency target, treat it as a budget cap
        const basketBudgetMatch = lower.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
        if (basketBudgetMatch) {
            const parsed = Number(basketBudgetMatch[1].replace(/,/g, ""));
            if (Number.isFinite(parsed) && parsed > 0) maxPrice = parsed;
        }
    }

    const wantsLowStock = /low\s+(?:in\s+)?stock|running\s*out|out\s*of\s*stock|restock/.test(lower);
    const wantsAvailable = /\bavailable\b|\bin\s*stock\b/.test(lower);

    // Strip currency+number expressions before tokenizing so tokens like "rs150" never appear
    const strippedForTokens = lower.replace(/(?:₹|rs\.?|inr)\s*[\d,]+(?:\.\d{1,2})?/gi, " ");
    const candidateWords = strippedForTokens
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !/^\d+$/.test(w));

    const categoryHints = [];
    const rawTokens = [];
    for (const w of candidateWords) {
        if (CATEGORY_EXACT_MAP.has(w)) {
            categoryHints.push(CATEGORY_EXACT_MAP.get(w));
            continue;
        }
        if (!STOP_WORDS.has(w)) {
            rawTokens.push(w);
        }
    }

    // For recipe/dish queries like biryani, keep broad hints
    const extraTokens = [];
    if (/biryani/.test(lower)) {
        categoryHints.push("Grains", "Vegetables");
        extraTokens.push("rice", "tomato", "onion", "curd");
    }

    const uniqueCategories = [...new Set(categoryHints)];
    const tokens = [...new Set([...extraTokens, ...rawTokens])].slice(0, wantsBasket ? 160 : 6);

    let queryMode = "GENERAL_CATALOG";
    if (wantsLowStock) queryMode = "LOW_STOCK_LOOKUP";
    else if (wantsBasket) queryMode = "BASKET_OR_PLAN";
    else if (wantsDeals) queryMode = "DEALS_LOOKUP";
    else if (exactPrice !== null) queryMode = "EXACT_PRICE_LOOKUP";
    else if (tokens.length > 0) queryMode = "PRODUCT_LOOKUP";
    else if (uniqueCategories.length > 0 && maxPrice !== null) queryMode = "CATEGORY_PRICE_LOOKUP";
    else if (uniqueCategories.length > 0) queryMode = "CATEGORY_LOOKUP";
    else if (maxPrice !== null) queryMode = "PRICE_RANGE_LOOKUP";

    return {
        queryMode,
        maxPrice,
        exactPrice,
        wantsLowStock,
        wantsDeals,
        wantsAvailable,
        wantsBasket,
        categoryHints: uniqueCategories,
        tokens,
        lower,
    };
}

/**
 * Controlled, parameterized database lookups for Grovia AI.
 * Never executes arbitrary SQL from LLM or user input.
 */
export async function retrieveDatabaseContext(message) {
    const ctx = extractQueryContext(message);

    // Always include live catalog overview stats
    const catSummaryRes = await pool.query(
        `SELECT category, COUNT(*)::int AS count,
                MIN(COALESCE(m.discounted_price, p.price))::numeric(10,2) AS min_price,
                MAX(COALESCE(m.discounted_price, p.price))::numeric(10,2) AS max_price
         FROM products p
         LEFT JOIN product_meta m ON m.product_id = p.id
         WHERE p.category IS NOT NULL
         GROUP BY category
         ORDER BY category ASC`
    );

    let products = [];
    let totalMatches = 0;

    if (ctx.wantsLowStock) {
        const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total FROM products WHERE COALESCE(stock, 0) <= 10`
        );
        totalMatches = countRes.rows[0].total;
        const res = await pool.query(
            `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                    COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                    m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                    COALESCE(m.is_available, TRUE) AS is_available
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE COALESCE(p.stock, 0) <= 10
             ORDER BY COALESCE(p.stock, 0) ASC, p.id ASC
             LIMIT 20`
        );
        products = res.rows;
    } else if (ctx.wantsDeals && !ctx.wantsBasket) {
        // Strictly return ONLY discounted products matching any requested category/budget/search filters
        const conditions = [SQL_IS_DISCOUNTED];
        const values = [];

        if (ctx.wantsAvailable) {
            conditions.push("COALESCE(m.is_available, TRUE) = TRUE");
            conditions.push("COALESCE(p.stock, 0) > 0");
        }
        if (ctx.categoryHints.length > 0) {
            values.push(ctx.categoryHints.map((c) => c.toLowerCase()));
            conditions.push(`LOWER(p.category) = ANY($${values.length}::text[])`);
        }
        const tokenClauses = [];
        for (const token of ctx.tokens) {
            values.push(`%${token}%`);
            tokenClauses.push(
                `(p.name ILIKE $${values.length} OR COALESCE(p.description, '') ILIKE $${values.length} OR COALESCE(p.brand, '') ILIKE $${values.length})`
            );
        }
        if (tokenClauses.length > 0) {
            conditions.push(`(${tokenClauses.join(" OR ")})`);
        }
        if (ctx.maxPrice !== null) {
            values.push(ctx.maxPrice.toFixed(2));
            conditions.push(`${SQL_SELLING_PRICE} <= $${values.length}::numeric`);
        }
        if (ctx.exactPrice !== null) {
            values.push(ctx.exactPrice.toFixed(2));
            conditions.push(`ROUND(${SQL_SELLING_PRICE}, 2) = $${values.length}::numeric`);
        }

        const whereSql = conditions.join(" AND ");
        const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE ${whereSql}`,
            values
        );
        totalMatches = countRes.rows[0].total;

        const res = await pool.query(
            `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                    COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                    m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                    COALESCE(m.is_available, TRUE) AS is_available
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE ${whereSql}
             ORDER BY COALESCE(p.discount_percentage, 0) DESC, ${SQL_SELLING_PRICE} ASC, p.id ASC
             LIMIT 48`,
            values
        );
        products = res.rows;
    } else if (ctx.wantsBasket || ctx.queryMode === "GENERAL_CATALOG") {
        // Explicit basket/plan request or open-ended query: fetch diverse affordable staples across categories
        const values = [];
        const whereParts = ["TRUE"];
        if (ctx.wantsAvailable) {
            whereParts.push("COALESCE(m.is_available, TRUE) = TRUE");
            whereParts.push("COALESCE(p.stock, 0) > 0");
        }
        if (ctx.maxPrice !== null) {
            values.push(ctx.maxPrice.toFixed(2));
            whereParts.push(`COALESCE(m.discounted_price, p.price)::numeric <= $${values.length}::numeric`);
        }
        if (ctx.categoryHints.length > 0 && ctx.tokens.length === 0) {
            values.push(ctx.categoryHints.map((c) => c.toLowerCase()));
            whereParts.push(`LOWER(p.category) = ANY($${values.length}::text[])`);
        }
        const basketMatchClauses = [];
        const basketRankTerms = [];
        if (ctx.wantsBasket && ctx.tokens.length > 0) {
            for (const token of ctx.tokens) {
                values.push(`%${token}%`);
                const parameter = `$${values.length}`;
                basketMatchClauses.push(
                    `(p.name ILIKE ${parameter} OR COALESCE(p.description, '') ILIKE ${parameter} OR COALESCE(p.brand, '') ILIKE ${parameter})`
                );
                basketRankTerms.push(
                    `CASE WHEN p.name ILIKE ${parameter} THEN 3 WHEN COALESCE(p.brand, '') ILIKE ${parameter} THEN 2 WHEN COALESCE(p.description, '') ILIKE ${parameter} THEN 1 ELSE 0 END`
                );
            }
            whereParts.push(`(${basketMatchClauses.join(" OR ")})`);
        }
        const whereSql = whereParts.join(" AND ");
        const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE ${whereSql}`,
            values
        );
        totalMatches = countRes.rows[0].total;
        const res = ctx.wantsBasket && basketRankTerms.length > 0
            ? await pool.query(
                `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                        COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                        m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                        COALESCE(m.is_available, TRUE) AS is_available
                 FROM products p
                 LEFT JOIN product_meta m ON m.product_id = p.id
                 WHERE ${whereSql}
                 ORDER BY (${basketRankTerms.join(" + ")}) DESC,
                          CASE WHEN p.original_price IS NOT NULL AND p.original_price > p.price AND COALESCE(p.discount_percentage, 0) > 0 THEN 1 ELSE 0 END DESC,
                          COALESCE(p.discount_percentage, 0) DESC,
                          COALESCE(m.discounted_price, p.price)::numeric ASC,
                          p.id ASC
                 LIMIT 48`,
                values
            )
            : await pool.query(
                `SELECT id, name, category, brand, price, original_price, discount_percentage, stock, description, discounted_price, unit, image_url, is_available
                 FROM (
                     SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                            COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                            m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                            COALESCE(m.is_available, TRUE) AS is_available,
                            ROW_NUMBER() OVER (PARTITION BY p.category ORDER BY COALESCE(m.discounted_price, p.price)::numeric ASC, p.id ASC) AS rn
                     FROM products p
                     LEFT JOIN product_meta m ON m.product_id = p.id
                     WHERE ${whereSql}
                 ) ranked
                 WHERE rn <= 2
                 ORDER BY category, COALESCE(discounted_price, price)::numeric ASC, id ASC
                 LIMIT 48`,
                values
            );
        products = res.rows;
    } else {
        // Specific lookup: exact price, product name/keyword, category, and/or max price
        const conditions = [];
        const values = [];

        if (ctx.wantsAvailable) {
            conditions.push("COALESCE(m.is_available, TRUE) = TRUE");
            conditions.push("COALESCE(p.stock, 0) > 0");
        }

        if (ctx.categoryHints.length > 0) {
            values.push(ctx.categoryHints.map((c) => c.toLowerCase()));
            conditions.push(`LOWER(p.category) = ANY($${values.length}::text[])`);
        }

        const tokenMatchClauses = [];
        const nameMatchClauses = [];
        for (const token of ctx.tokens) {
            values.push(`%${token}%`);
            const idx = values.length;
            nameMatchClauses.push(`p.name ILIKE $${idx}`);
            tokenMatchClauses.push(
                `(p.name ILIKE $${idx} OR COALESCE(p.description, '') ILIKE $${idx} OR COALESCE(p.brand, '') ILIKE $${idx})`
            );
        }
        if (tokenMatchClauses.length > 0) {
            conditions.push(`(${tokenMatchClauses.join(" OR ")})`);
        }

        if (ctx.maxPrice !== null) {
            values.push(ctx.maxPrice.toFixed(2));
            conditions.push(`COALESCE(m.discounted_price, p.price)::numeric <= $${values.length}::numeric`);
        }

        if (ctx.exactPrice !== null) {
            values.push(ctx.exactPrice.toFixed(2));
            conditions.push(`ROUND(COALESCE(m.discounted_price, p.price)::numeric, 2) = $${values.length}::numeric`);
        }

        const whereSql = conditions.length ? conditions.join(" AND ") : "TRUE";

        const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE ${whereSql}`,
            values
        );
        totalMatches = countRes.rows[0].total;

        if (ctx.tokens.length > 0 || ctx.exactPrice !== null) {
            const orderParts = [];
            if (ctx.tokens.length > 0) {
                const exactNameIdx = values.length + 1;
                const prefixNameIdx = values.length + 2;
                const queryPhrase = ctx.tokens.join(" ");
                const queryValues = [...values, queryPhrase, `${queryPhrase}%`];

                orderParts.push(
                    `CASE
                        WHEN LOWER(p.name) = LOWER($${exactNameIdx}) THEN 0
                        WHEN p.name ILIKE $${prefixNameIdx} THEN 1
                        WHEN (${nameMatchClauses.join(" OR ")}) THEN 2
                        ELSE 3
                    END ASC`
                );
                orderParts.push("COALESCE(m.updated_at, to_timestamp(0)) DESC");
                orderParts.push("p.id DESC");
                orderParts.push("COALESCE(m.discounted_price, p.price)::numeric ASC");

                const res = await pool.query(
                    `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                            COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                            m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                            COALESCE(m.is_available, TRUE) AS is_available
                     FROM products p
                     LEFT JOIN product_meta m ON m.product_id = p.id
                     WHERE ${whereSql}
                     ORDER BY ${orderParts.join(", ")}
                     LIMIT 48`,
                    queryValues
                );
                products = res.rows;
            } else {
                const res = await pool.query(
                    `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                            COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                            m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                            COALESCE(m.is_available, TRUE) AS is_available
                     FROM products p
                     LEFT JOIN product_meta m ON m.product_id = p.id
                     WHERE ${whereSql}
                     ORDER BY COALESCE(m.updated_at, to_timestamp(0)) DESC, p.id DESC, COALESCE(m.discounted_price, p.price)::numeric ASC
                     LIMIT 48`,
                    values
                );
                products = res.rows;
            }
        } else {
            // Broad category/price-ceiling lookup (no text tokens, no exact price):
            // Include most recently added/updated items, highest-under-cap items, and lowest-priced items
            // strictly matching the WHERE filter so newer products and items near the ceiling are not hidden.
            const res = await pool.query(
                `WITH filtered AS (
                     SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price,
                            COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, p.description,
                            m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url,
                            COALESCE(m.is_available, TRUE) AS is_available,
                            COALESCE(m.discounted_price, p.price)::numeric AS eff_price,
                            COALESCE(m.updated_at, to_timestamp(0)) AS sort_updated_at
                     FROM products p
                     LEFT JOIN product_meta m ON m.product_id = p.id
                     WHERE ${whereSql}
                 ),
                 ranked AS (
                     SELECT *,
                            ROW_NUMBER() OVER (ORDER BY sort_updated_at DESC, id DESC) AS rn_newest,
                            ROW_NUMBER() OVER (ORDER BY eff_price DESC, id DESC) AS rn_high,
                            ROW_NUMBER() OVER (ORDER BY eff_price ASC, id ASC) AS rn_low
                     FROM filtered
                 )
                 SELECT id, name, category, brand, price, original_price, discount_percentage, stock, description, discounted_price, unit, image_url, is_available
                 FROM ranked
                 WHERE rn_newest <= 20 OR rn_high <= 14 OR rn_low <= 14
                 ORDER BY
                     CASE
                         WHEN rn_newest <= 20 THEN 0
                         WHEN rn_high <= 14 THEN 1
                         ELSE 2
                     END ASC,
                     rn_newest ASC,
                     eff_price ASC
                 LIMIT 48`,
                values
            );
            products = res.rows;
        }
    }

    return {
        context: ctx,
        categories: catSummaryRes.rows,
        products,
        totalMatches,
    };
}

export function isAiConfigured() {
    return Boolean(process.env.AI_API_KEY && process.env.AI_API_KEY.trim());
}

/**
 * Streams an AI response using any OpenAI-compatible Chat Completions endpoint.
 * Env vars:
 *   AI_API_KEY   - required secret key
 *   AI_BASE_URL  - optional (defaults to https://api.openai.com/v1)
 *                  Examples:
 *                    Gemini OpenAI-compat: https://generativelanguage.googleapis.com/v1beta/openai
 *                    Groq:                 https://api.groq.com/openai/v1
 *                    OpenRouter:           https://openrouter.ai/api/v1
 *   AI_MODEL     - optional (defaults to gpt-4o-mini)
 */
export async function streamAiCompletion({ history, dbResult, onChunk }) {
    const apiKey = process.env.AI_API_KEY?.trim();
    if (!apiKey) throw new Error("Gemini API key is not configured on the server");
    const baseUrl = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, "");
    const model = process.env.AI_MODEL || "gemini-3.5-flash-lite";

    const productSummary = dbResult.products.map((p) => {
        const selling = p.discounted_price !== null && Number(p.discounted_price) < Number(p.price)
            ? Number(p.discounted_price)
            : Number(p.price);
        const orig = p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null;
        const pct = Number(p.discount_percentage || 0);
        const hasDiscount = orig !== null && orig > selling && pct > 0;
        const priceText = hasDiscount
            ? `₹${selling.toFixed(2)} (Original: ₹${orig.toFixed(2)}, Discount: ${pct}% OFF)`
            : `₹${selling.toFixed(2)}`;
        const desc = p.description ? ` | Description: ${p.description}` : "";
        return `- [ID:${p.id}] ${p.name} | Category: ${p.category} | Price: ${priceText}/${p.unit || "piece"} | Stock: ${p.stock} | Brand: ${p.brand || "Unbranded"}${desc}`;
    }).join("\n");

    const catSummary = dbResult.categories
        .map((c) => `${c.category}: ${c.count} items (₹${c.min_price}–₹${c.max_price})`)
        .join("; ");

    const totalMatches = Number.isInteger(dbResult.totalMatches) ? dbResult.totalMatches : dbResult.products.length;
    const shownCount = dbResult.products.length;
    const isTruncated = totalMatches > shownCount;
    const queryMode = dbResult.context.queryMode || "GENERAL_CATALOG";

    const modeInstructions = dbResult.context.wantsBasket
        ? [
            "CURRENT REQUEST MODE: BASKET_OR_PLAN (Shopping-List Analysis).",
            "The user provided a grocery/shopping list, meal plan, or basket. Follow these rules:",
            "- Group matched items into their respective categories.",
            "- Prioritize products with active administrator-approved discounts (do NOT include expired/deactivated deals).",
            "- Show: Product name & brand, Original price, Discounted price (if on deal), Discount %, and Stock availability.",
            "- Recommend the best-value in-stock product for each item, and allow comparing multiple matching options.",
            "- Match requested list items against product names, brands, and descriptions in the database results. If an exact product is absent, offer the closest returned catalog products as clearly labeled alternatives; never claim an alternative is the exact requested brand or item.",
            "- Do not treat a few missing items as proof that the whole list has no matches. Clearly identify items you cannot match only when the supplied database results support that conclusion.",
            "- Clearly separate results into three sections: **Best Deals Available**, **Regular Price Products**, and **Products Not Available** (for any unmatched items from the list).",
            "- End with a **Summary** showing **Total Estimated Shopping Cost** and **Total Savings** calculated strictly from actual database prices.",
          ].join("\n")
        : dbResult.context.wantsDeals
        ? "CURRENT REQUEST MODE: DEALS_LOOKUP. The user is asking for deals, offers, discounts, or products on sale. ONLY list discounted products present in RELEVANT DATABASE PRODUCTS below, showing original price, selling price, and discount percentage verbatim. Never invent discounts or replace empty results with non-discounted products."
        : `CURRENT REQUEST MODE: ${queryMode}. Do NOT create a basket, combo, or combination calculation. Ignore any earlier conversation turns that used grocery lists or baskets. Directly list and answer with the matching Neon database product(s) shown below.`;

    const systemPrompt = [
        "You are Grovia AI, an intelligent, helpful smart grocery assistant connected to a live Neon PostgreSQL grocery database.",
        "CRITICAL GROUNDING RULES:",
        "1. ONLY report product names, prices, categories, brands, units, descriptions, and stock quantities that appear verbatim in RELEVANT DATABASE PRODUCTS below.",
        "2. NEVER invent product names, prices, descriptions, or stock levels. If RELEVANT DATABASE PRODUCTS is empty, state clearly that no matching product was found in the Neon database.",
        "3. NEVER replace an exact product search or price search with a basket or combination calculation.",
        "4. ONLY calculate grocery baskets or combinations when the user explicitly requests a basket, combo, combination, grocery list, or meal plan.",
        "5. If fewer rows are shown than MATCHING PRODUCT COUNT, state clearly that you are showing a sample of matching products (do NOT claim it is the complete list).",
        "6. Format responses cleanly with Markdown: clear headings, bullet points, or compact tables with INR (₹) prices.",
        "7. Be concise, accurate, and friendly.",
        "",
        modeInstructions,
        `LIVE CATALOG SUMMARY: ${catSummary}`,
        dbResult.context.categoryHints?.length ? `FILTERED CATEGORY: ${dbResult.context.categoryHints.join(", ")}` : "",
        dbResult.context.maxPrice !== null ? `USER MAX PRICE FILTER: ₹${dbResult.context.maxPrice.toFixed(2)}` : "",
        dbResult.context.exactPrice !== null ? `EXACT EFFECTIVE PRICE FILTER: ₹${dbResult.context.exactPrice.toFixed(2)}` : "",
        `MATCHING PRODUCT COUNT IN NEON: ${totalMatches}${isTruncated ? ` (showing ${shownCount} of ${totalMatches})` : ""}`,
        "",
        "RELEVANT DATABASE PRODUCTS:",
        productSummary || "(No matching rows returned from Neon PostgreSQL.)",
    ].filter(Boolean).join("\n");

    const messages = [
        { role: "system", content: systemPrompt },
        ...history.slice(-10).map((m) => ({
            role: m.sender === "assistant" ? "assistant" : "user",
            content: m.content,
        })),
    ];

    const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(Number(process.env.AI_TIMEOUT_MS) || 60000),
        body: JSON.stringify({
            model,
            messages,
            stream: true,
            temperature: 0.4,
        }),
    });

    if (!response.ok) {
        // Do not log provider bodies: they may include request details or sensitive values.
        await response.body?.cancel().catch(() => {});
        console.error(`Gemini request failed (HTTP ${response.status})`);
        throw new Error(`Gemini request failed (HTTP ${response.status})`);
    }

    if (!response.body) throw new Error("Gemini returned no response stream");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    const processLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line || !line.startsWith("data:")) return false;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return true;
        try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
                fullText += delta;
                onChunk(delta);
            }
        } catch {
            // Ignore partial/keep-alive chunks
        }
        return false;
    };

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";

            for (const rawLine of lines) {
                if (processLine(rawLine)) {
                    if (!fullText.trim()) throw new Error("Gemini returned an empty response");
                    return fullText;
                }
            }
        }
        buffer += decoder.decode();
        if (buffer.trim()) processLine(buffer);
    } finally {
        reader.releaseLock();
    }

    if (!fullText.trim()) {
        throw new Error("AI provider returned an empty response");
    }

    return fullText;
}

/**
 * Honest fallback message when AI_API_KEY is NOT yet configured in backend/.env.
 * Still shows the REAL queried Neon database products without inventing fake AI prose.
 */
export function buildUnconfiguredResponse(dbResult) {
    const lines = [
        "### Live Database Results (Gemini Not Configured)",
        "",
        "To enable natural-language AI reasoning, add a Gemini API key to `backend/.env`:",
        "- `AI_API_KEY=your_api_key`",
        "- `AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`",
        "- `AI_MODEL=gemini-3.5-flash-lite`",
        "",
    ];

    if (!dbResult.products || dbResult.products.length === 0) {
        lines.push("No matching products were found in the Neon PostgreSQL catalog for your filter criteria.");
        return lines.join("\n");
    }

    lines.push(
        "Meanwhile, here are the **live matching products** retrieved directly from your Neon PostgreSQL database:",
        "",
        "| Product | Category | Price | Discount | Stock |",
        "| --- | --- | ---: | ---: | ---: |"
    );

    for (const p of dbResult.products.slice(0, 10)) {
        const selling = p.discounted_price !== null && Number(p.discounted_price) < Number(p.price)
            ? Number(p.discounted_price)
            : Number(p.price);
        const orig = p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null;
        const pct = Number(p.discount_percentage || 0);
        const hasDiscount = orig !== null && orig > selling && pct > 0;
        const priceCell = hasDiscount ? `₹${selling.toFixed(2)} (was ₹${orig.toFixed(2)})` : `₹${selling.toFixed(2)}`;
        const discountCell = hasDiscount ? `${Number(pct.toFixed(2))}% OFF` : "—";
        lines.push(`| ${p.name} | ${p.category || "—"} | ${priceCell} | ${discountCell} | ${p.stock} |`);
    }

    return lines.join("\n");
}
