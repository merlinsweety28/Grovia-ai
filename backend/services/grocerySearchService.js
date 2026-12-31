import pool from "../db.js";
import { ACTIVE_DEAL_JOIN } from "../routes/dealRoutes.js";
const SELLING_PRICE_EXPR = "COALESCE(ad.deal_discounted_price, p.price)";
const ORIGINAL_PRICE_EXPR = "COALESCE(ad.deal_original_price, p.original_price, p.price)";
const DISCOUNT_PERCENT_EXPR = "COALESCE(ad.deal_discount_percentage, p.discount_percentage, 0)";
const IS_DISCOUNTED_EXPR = "(ad.deal_id IS NOT NULL OR (p.original_price IS NOT NULL AND p.original_price > p.price AND COALESCE(p.discount_percentage, 0) > 0))";

// Regional (Tamil / Hindi / South Indian) & common grocery synonyms
const GROCERY_SYNONYMS = new Map([
    ["thuvaram paruppu", "toor dal"],
    ["tuvaram paruppu", "toor dal"],
    ["thoor dal", "toor dal"],
    ["arhar dal", "toor dal"],
    ["pottukadalai", "roasted gram"],
    ["pottu kadalai", "roasted gram"],
    ["dalia", "roasted gram"],
    ["ulundhu", "urad dal"],
    ["ulutham paruppu", "urad dal"],
    ["kadalai paruppu", "chana dal"],
    ["payatham paruppu", "moong dal"],
    ["pasi paruppu", "moong dal"],
    ["arisi", "rice"],
    ["pachai arisi", "raw rice"],
    ["puzhungal arisi", "boiled rice"],
    ["idli arisi", "idli rice"],
    ["ennai", "oil"],
    ["enna", "oil"],
    ["nallennai", "sesame oil"],
    ["kadalai ennai", "groundnut oil"],
    ["thengai ennai", "coconut oil"],
    ["ney", "ghee"],
    ["manjal", "turmeric"],
    ["manjal thool", "turmeric powder"],
    ["haldi", "turmeric"],
    ["milagai", "chilli"],
    ["milagai thool", "chilli powder"],
    ["mirchi", "chilli"],
    ["sakkarai", "sugar"],
    ["sakkara", "sugar"],
    ["cheeni", "sugar"],
    ["uppu", "salt"],
    ["namak", "salt"],
    ["paal", "milk"],
    ["doodh", "milk"],
    ["muttai", "eggs"],
    ["anda", "eggs"],
    ["thayir", "curd"],
    ["dahi", "curd"],
    ["vennai", "butter"],
    ["makkhan", "butter"],
    ["vengayam", "onion"],
    ["pyaz", "onion"],
    ["thakkali", "tomato"],
    ["tamatar", "tomato"],
    ["urulaikilangu", "potato"],
    ["aloo", "potato"],
    ["poondu", "garlic"],
    ["lahsun", "garlic"],
    ["inji", "ginger"],
    ["adrak", "ginger"],
    ["kothamalli", "coriander"],
    ["dhania", "coriander"],
    ["karuveppilai", "curry leaves"],
    ["kadugu", "mustard"],
    ["rai", "mustard"],
    ["jeeragam", "cumin"],
    ["jeera", "cumin"],
    ["vendhayam", "fenugreek"],
    ["methi", "fenugreek"],
    ["perungayam", "asafoetida"],
    ["hing", "asafoetida"],
    ["puli", "tamarind"],
    ["imli", "tamarind"],
    ["thengai", "coconut"],
    ["nariyal", "coconut"],
    ["kothumai maavu", "wheat flour"],
    ["kadalai maavu", "besan"],
    ["gram flour", "besan"],
    ["semolina", "rava"],
    ["aval", "poha"],
    ["flattened rice", "poha"],
    ["javvarisi", "sago"],
    ["sabudana", "sago"],
    ["vellam", "jaggery"],
    ["gud", "jaggery"],
    ["thean", "honey"],
    ["shahad", "honey"],
    ["chai", "tea"],
    ["atta", "wheat flour"],
    ["chawal", "rice"],
    ["sooji", "rava"],
    ["suji", "rava"],
    ["tel", "oil"],
    ["elaichi", "cardamom"],
    ["laung", "cloves"],
    ["dalchini", "cinnamon"],
    ["saunf", "fennel"],
    ["ajwain", "carom seeds"],
    ["til", "sesame"],
]);

const COMMON_LIST_ITEM_STARTS = new Set([
    "toilet", "floor", "bleaching", "dishwash", "scouring", "steel", "detergent", "laundry",
    "fabric", "liquid", "mosquito", "naphthalene", "bathing", "shampoo", "coconut", "toothpaste",
    "toothbrush", "handwash", "antiseptic", "sanitary", "boiled", "idli", "raw", "wheat", "maida",
    "rava", "besan", "poha", "toor", "urad", "moong", "chana", "roasted", "kabuli", "rajma",
    "cooking", "gingelly", "ghee", "crystal", "table", "tamarind", "mustard", "cumin", "black",
    "fenugreek", "fennel", "dry", "asafoetida", "cardamom", "cloves", "cinnamon", "turmeric", "red",
    "coriander", "sambar", "rasam", "garam", "tea", "coffee", "sugar", "jaggery", "health", "biscuits",
    "appalam", "papad", "pickle", "vermicelli", "deepam", "cotton", "agarbatti", "camphor", "sambrani", "matchbox",
]);

/**
 * Normalize a user grocery query: expand regional terms, strip quantities/units for search,
 * and return { normalizedQuery, requestedQty, requestedUnit, original }.
 */
export function normalizeGroceryQuery(rawQuery) {
    const original = String(rawQuery || "").trim();
    let lower = original.toLowerCase().replace(/\s+/g, " ").trim();

    // Extract leading/trailing quantity like "2kg", "500g", "2 packets", "1 dozen"
    let requestedQty = 1;
    let requestedUnit = null;
    const qtyMatch = lower.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(kg|g|gm|grams|l|ltr|litre|litres|ml|pack|packs|packet|packets|pcs|pc|pieces|dozen|box|bottle|bottles|bag|bags)?(?:\s|$)/i);
    if (qtyMatch) {
        const num = Number(qtyMatch[1]);
        if (Number.isFinite(num) && num > 0 && num <= 100) {
            requestedQty = num;
            requestedUnit = qtyMatch[2] ? qtyMatch[2].toLowerCase() : null;
        }
    }

    // Apply regional/synonym replacements
    let normalized = lower;
    for (const [regional, english] of GROCERY_SYNONYMS.entries()) {
        const escaped = regional.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`\\b${escaped}\\b`, "gi");
        if (re.test(normalized)) {
            normalized = normalized.replace(re, english);
        }
    }

    // Clean punctuation for search
    const cleanSearch = normalized
        .replace(/[^\w\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    return {
        original,
        normalized: cleanSearch || lower,
        requestedQty,
        requestedUnit,
    };
}

/**
 * Intelligent multi-tier PostgreSQL product search:
 * 1. Exact / prefix / substring match
 * 2. Full-text search (FTS)
 * 3. Trigram similarity (pg_trgm) for typos & misspellings
 * Ranks in-stock products higher, but still surfaces out-of-stock products clearly flagged.
 */
export async function searchProductsIntelligent(query, options = {}) {
    const {
        category = null,
        maxPrice = null,
        minPrice = null,
        inStockOnly = false,
        onlyDiscounted = false,
        limit = 15,
    } = options;

    const { normalized } = normalizeGroceryQuery(query);
    const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);

    const conditions = ["p.is_available = TRUE"];
    const params = [];
    let idx = 1;

    if (normalized) {
        params.push(normalized);
        const qIdx = idx++;
        params.push(`%${normalized}%`);
        const likeIdx = idx++;

        conditions.push(`(
            LOWER(p.name) LIKE $${likeIdx}
            OR LOWER(COALESCE(p.brand, '')) LIKE $${likeIdx}
            OR LOWER(COALESCE(p.category, '')) LIKE $${likeIdx}
            OR LOWER(COALESCE(p.description, '')) LIKE $${likeIdx}
            OR to_tsvector('english', COALESCE(p.name,'') || ' ' || COALESCE(p.brand,'') || ' ' || COALESCE(p.category,'') || ' ' || COALESCE(p.description,'')) @@ plainto_tsquery('english', $${qIdx}::text)
            OR word_similarity(LOWER($${qIdx}::text), LOWER(p.name)) > 0.32
            OR word_similarity(LOWER($${qIdx}::text), LOWER(COALESCE(p.brand, ''))) > 0.42
        )`);
    }

    if (category) {
        params.push(`%${String(category).trim().toLowerCase()}%`);
        conditions.push(`LOWER(p.category) LIKE $${idx++}`);
    }
    if (maxPrice !== null && Number.isFinite(Number(maxPrice))) {
        params.push(Number(maxPrice));
        conditions.push(`${SELLING_PRICE_EXPR} <= $${idx++}`);
    }
    if (minPrice !== null && Number.isFinite(Number(minPrice))) {
        params.push(Number(minPrice));
        conditions.push(`${SELLING_PRICE_EXPR} >= $${idx++}`);
    }
    if (inStockOnly) {
        conditions.push(`COALESCE(p.stock, 0) > 0`);
    }
    if (onlyDiscounted) {
        conditions.push(IS_DISCOUNTED_EXPR);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    let orderBy = `stock > 0 DESC, ${SELLING_PRICE_EXPR} ASC`;
    if (normalized) {
        // Relevance score: exact name > starts with > substring in name > FTS rank > trigram similarity
        orderBy = `
            (CASE WHEN LOWER(p.name) = $1::text THEN 100
                  WHEN LOWER(p.name) LIKE $1::text || '%' THEN 80
                  WHEN LOWER(p.name) LIKE $2::text THEN 60
                  WHEN LOWER(COALESCE(p.brand,'')) LIKE $2::text THEN 40
                  ELSE 0 END
             + ts_rank(to_tsvector('english', COALESCE(p.name,'') || ' ' || COALESCE(p.brand,'')), plainto_tsquery('english', $1::text)) * 50
             + word_similarity(LOWER($1::text), LOWER(p.name)) * 30
             + COALESCE((SELECT SUM(CASE WHEN term IN ('powder', 'liquid', 'bar', 'oil', 'soap', 'cleaner') THEN 2 ELSE 12 END)
                         FROM regexp_split_to_table($1::text, '\\s+') AS term
                         WHERE LENGTH(term) >= 3 AND LOWER(p.name) LIKE '%' || LOWER(term) || '%'), 0)
             + CASE WHEN p.stock > 0 THEN 20 ELSE 0 END) DESC,
            ${SELLING_PRICE_EXPR} ASC
        `;
    }

    params.push(safeLimit);
    const limitIdx = idx++;

    const sql = `
        SELECT
            p.id, p.name, p.category, p.brand, p.stock, p.description, p.expiry_date,
            ${SELLING_PRICE_EXPR}::numeric(10,2) AS price,
            ${ORIGINAL_PRICE_EXPR}::numeric(10,2) AS original_price,
            ${DISCOUNT_PERCENT_EXPR}::numeric(5,2) AS discount_percentage,
            ${IS_DISCOUNTED_EXPR} AS is_discounted
        FROM products p
        ${ACTIVE_DEAL_JOIN}
        ${whereClause}
        ORDER BY ${orderBy}
        LIMIT $${limitIdx}
    `;

    const result = await pool.query(sql, params);
    return result.rows.map((r) => ({
        ...r,
        price: Number(r.price),
        original_price: Number(r.original_price),
        discount_percentage: Number(r.discount_percentage),
        in_stock: Number(r.stock) > 0,
    }));
}

/**
 * Parse a long shopping list (50-100+ items) from text or array,
 * normalize every item, and search the live Neon database concurrently.
 */
export async function processShoppingListItems(itemsInput) {
    let rawItems = [];
    if (Array.isArray(itemsInput)) {
        rawItems = itemsInput.map((x) => String(x || "").trim()).filter(Boolean);
    } else {
        let text = String(itemsInput || "");
        text = text.replace(/(?:cleaning\s*&\s*laundry|personal\s+care\s*&\s*toiletries|grains,?\s*flours\s*&\s*dals|oils,?\s*spices\s*&\s*masalas|beverages,?\s*sides\s*&\s*puja)\s*/gi, "\n");
        const colon = text.indexOf(":");
        if (colon >= 0 && colon < 180) text = text.slice(colon + 1);
        // Split on newlines, commas, semicolons, or " and "
        rawItems = text
            .split(/[\r\n,;]+|\s+\band\b\s+/i)
            .map((line) => line.replace(/^[\s*\-•\d.)]+/, "").trim())
            .filter((line) => line.length >= 2);

        // Some pasted grocery lists omit bullets and line breaks. In those, item
        // names begin with capitals while the words inside each item remain lower
        // case. Split at those starts, preserving title case inside parentheses and
        // slash-separated alternatives such as "Floor cleaner / Phenyl".
        if (/\s+[A-Z][a-z]/.test(text)) {
            const splitUnseparatedItems = (block) => {
                const splitItems = [];
                let current = "";
                let depth = 0;
                for (let i = 0; i < block.length; i += 1) {
                    const char = block[i];
                    const previous = block.slice(0, i).trimEnd();
                    const lastWord = previous.match(/[A-Za-z]+$/)?.[0] || "";
                    const nextWord = block.slice(i).match(/^[A-Za-z]+/)?.[0]?.toLowerCase() || "";
                    const currentHasTitleCaseSequence = /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+$/.test(current.trim());
                    const startsTitle = depth === 0
                        && /[A-Z]/.test(char)
                        && i > 0
                        && /\s/.test(block[i - 1])
                        && (previous.endsWith(")") || /^[a-z]/.test(lastWord) || COMMON_LIST_ITEM_STARTS.has(nextWord))
                        && !currentHasTitleCaseSequence
                        && !previous.endsWith("/");
                    if (startsTitle && current.trim()) {
                        splitItems.push(current.trim());
                        current = "";
                    }
                    current += char;
                    if (char === "(") depth += 1;
                    else if (char === ")") depth = Math.max(0, depth - 1);
                }
                if (current.trim()) splitItems.push(current.trim());
                return splitItems;
            };
            const splitItems = rawItems.flatMap(splitUnseparatedItems);
            if (splitItems.length > rawItems.length) rawItems = splitItems;
        }
    }

    // Deduplicate while preserving order
    const seen = new Set();
    const items = [];
    for (const item of rawItems) {
        const key = item.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            items.push(item);
        }
    }

    const exactMatches = [];
    const alternatives = [];
    const unavailable = [];

    // Process in batches of 10 for fast concurrent DB lookups without exhausting pool
    const BATCH_SIZE = 10;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
        const batch = items.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
            batch.map(async (rawItem) => {
                const norm = normalizeGroceryQuery(rawItem);
                const parentheticals = [...String(rawItem).matchAll(/\(([^)]*)\)/g)].flatMap((match) =>
                    match[1].split(/[\/|]/).map((part) => part.trim()).filter(Boolean)
                );
                const withoutParentheticals = String(rawItem).replace(/\([^)]*\)/g, " ").replace(/[\/|]/g, " ").trim();
                const variants = [...new Set([...parentheticals, withoutParentheticals, norm.normalized]
                    .map((query) => normalizeGroceryQuery(query).normalized)
                    .filter(Boolean))];
                const matchGroups = await Promise.all(variants.map((query) => searchProductsIntelligent(query, { limit: 5 })));
                const matches = [...new Map(matchGroups.flat().map((product) => [product.id, product])).values()];
                const isStrongMatch = (product) => variants.some((query) =>
                    product.name.toLowerCase().includes(query.toLowerCase())
                    || query.split(" ").every((word) => word.length < 3 || product.name.toLowerCase().includes(word))
                );
                const inStock = matches.filter((m) => m.in_stock);
                const outOfStock = matches.filter((m) => !m.in_stock);

                if (inStock.length > 0) {
                    const top = inStock.find(isStrongMatch) || inStock[0];
                    const isStrong = isStrongMatch(top);

                    return {
                        type: isStrong ? "exact" : "alternative",
                        requested: rawItem,
                        normalized: norm.normalized,
                        quantity: norm.requestedQty,
                        product: top,
                        otherOptions: inStock.filter((option) => option.id !== top.id).slice(0, 2),
                    };
                }

                return {
                    type: "unavailable",
                    requested: rawItem,
                    normalized: norm.normalized,
                    quantity: norm.requestedQty,
                    outOfStockMatches: outOfStock.slice(0, 2),
                };
            })
        );

        for (const res of batchResults) {
            if (res.type === "exact") exactMatches.push(res);
            else if (res.type === "alternative") alternatives.push(res);
            else unavailable.push(res);
        }
    }

    const estimatedTotal = [...exactMatches, ...alternatives].reduce(
        (sum, item) => sum + Number(item.product.price) * Number(item.quantity || 1),
        0
    );

    return {
        totalRequested: items.length,
        exactMatches,
        alternatives,
        unavailable,
        estimatedTotal: Number(estimatedTotal.toFixed(2)),
    };
}
