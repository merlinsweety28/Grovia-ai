import pool from "../db.js";
import { ACTIVE_DEAL_JOIN } from "../routes/dealRoutes.js";
import { getCartSummary } from "../routes/shopRoutes.js";
const SQL_SELLING_PRICE = "COALESCE(ad.deal_discounted_price, p.price)";
const SQL_ORIGINAL_PRICE = "COALESCE(ad.deal_original_price, p.original_price, p.price)";
const SQL_DISCOUNT_PERCENT = "COALESCE(ad.deal_discount_percentage, p.discount_percentage, 0)";
const SQL_IS_DISCOUNTED = "(ad.deal_id IS NOT NULL OR (p.original_price IS NOT NULL AND p.original_price > p.price AND COALESCE(p.discount_percentage, 0) > 0))";
import {
    normalizeGroceryQuery,
    processShoppingListItems,
    searchProductsIntelligent,
} from "./grocerySearchService.js";

// Helper to parse pack size from product name/description for unit-price comparison
function parseUnitGramsOrMl(text) {
    const m = String(text || "").match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|l|ltr|ml)\b/i);
    if (!m) return null;
    const val = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (!Number.isFinite(val) || val <= 0) return null;
    if (unit === "kg" || unit === "l" || unit === "ltr") return { amount: val * 1000, baseUnit: unit === "kg" ? "kg" : "L" };
    return { amount: val, baseUnit: unit === "ml" ? "L" : "kg" };
}

async function fetchUserCart(userId) {
    // Reuse the same live Neon-backed cart serializer as /api/cart so SSE
    // updates always match the frontend's shared cart state contract.
    return getCartSummary(userId);
}

export const TOOL_DECLARATIONS = [
    {
        type: "function",
        function: {
            name: "searchProducts",
            description: "Search live store products when the user asks what is sold, available, or priced. Use the product words only in query; put category, max price, stock, and discount constraints in their dedicated fields. Supports approximate spelling and regional synonyms. Do not use for general knowledge or greetings.",
            parameters: {
                type: "object",
                properties: {
                    query: { type: "string", description: "Product name, regional term, brand, or description keywords" },
                    category: { type: "string", description: "Optional category filter" },
                    maxPrice: { type: "number", description: "Optional maximum price in INR" },
                    inStockOnly: { type: "boolean", description: "If true, return only in-stock items" },
                    onlyDiscounted: { type: "boolean", description: "If true, return only discounted items" },
                    limit: { type: "integer", description: "Max results (default 12, max 50)" },
                },
                required: ["query"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "listCategories",
            description: "List all active grocery categories and their exact count of available products from the live Neon database.",
            parameters: { type: "object", properties: {} },
        },
    },
    {
        type: "function",
        function: {
            name: "searchProductsByCategory",
            description: "Browse available products in a specific grocery category (e.g., Bakery, Beverages, Cleaning & Laundry, Dairy, Fruits, Grains, Grains, Flours & Dals, Household, Oils, Spices & Masalas, Pantry, Personal Care & Toiletries, Snacks, Vegetables).",
            parameters: {
                type: "object",
                properties: {
                    category: { type: "string" },
                    maxPrice: { type: "number" },
                    inStockOnly: { type: "boolean" },
                    limit: { type: "integer" },
                },
                required: ["category"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "getProductDetails",
            description: "Get full details of a specific product by ID or exact name.",
            parameters: {
                type: "object",
                properties: {
                    productId: { type: "integer" },
                    productName: { type: "string" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "compareProducts",
            description: "Compare at least two live catalog products after identifying them by IDs or a query. Compare current price, discount, stock and package/unit value only when size information is available; do not treat different package sizes as equivalent.",
            parameters: {
                type: "object",
                properties: {
                    productIds: { type: "array", items: { type: "integer" } },
                    query: { type: "string", description: "Optional search query if product IDs are not known" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "checkStock",
            description: "Check live stock availability for one or more product IDs or names.",
            parameters: {
                type: "object",
                properties: {
                    productIds: { type: "array", items: { type: "integer" } },
                    productNames: { type: "array", items: { type: "string" } },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "findDiscounts",
            description: "Find active administrator-approved discounts and deals, optionally filtered by category or sort order.",
            parameters: {
                type: "object",
                properties: {
                    category: { type: "string" },
                    sortBy: { type: "string", enum: ["highest_percent", "highest_savings", "lowest_price"] },
                    limit: { type: "integer" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "calculateDiscount",
            description: "Calculate original price, discount percentage, and monetary savings for a product or list of products.",
            parameters: {
                type: "object",
                properties: {
                    productIds: { type: "array", items: { type: "integer" } },
                },
                required: ["productIds"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "processShoppingList",
            description: "Use for a multi-item grocery list. Pass the entire original list, including quantities and units, unchanged in itemsText. Returns exact matches, alternatives, unavailable items, and a catalog estimate; do not say unmatched items were added.",
            parameters: {
                type: "object",
                properties: {
                    itemsText: { type: "string", description: "Raw shopping list text (comma, newline, or bullet separated)" },
                },
                required: ["itemsText"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "createShoppingList",
            description: "Save a named shopping list to the database for the current user.",
            parameters: {
                type: "object",
                properties: {
                    name: { type: "string" },
                    items: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                productId: { type: "integer" },
                                name: { type: "string" },
                                quantity: { type: "integer" },
                            },
                        },
                    },
                },
                required: ["name", "items"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "addToCart",
            description: "Add explicitly requested products to the signed-in user's cart after searching/identifying them. Use exact live product IDs and requested positive integer quantities. The result reports added and failed items plus the verified cart; never claim failed additions succeeded.",
            parameters: {
                type: "object",
                properties: {
                    items: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                productId: { type: "integer" },
                                productName: { type: "string" },
                                quantity: { type: "integer" },
                            },
                        },
                    },
                },
                required: ["items"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "removeFromCart",
            description: "Remove a product from the user's cart by productId or productName, or clear the entire cart.",
            parameters: {
                type: "object",
                properties: {
                    productId: { type: "integer" },
                    productName: { type: "string" },
                    clearAll: { type: "boolean" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "updateCartQuantity",
            description: "Update the quantity of a product in the user's cart (setting quantity <= 0 removes it).",
            parameters: {
                type: "object",
                properties: {
                    productId: { type: "integer" },
                    productName: { type: "string" },
                    quantity: { type: "integer" },
                },
                required: ["quantity"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "getCart",
            description: "Retrieve the user's current persistent shopping cart from the database.",
            parameters: { type: "object", properties: {} },
        },
    },
    {
        type: "function",
        function: {
            name: "calculateCartTotal",
            description: "Calculate the user's cart subtotal, active discount savings, and final total.",
            parameters: { type: "object", properties: {} },
        },
    },
    {
        type: "function",
        function: {
            name: "optimiseShoppingBudget",
            description: "Analyze the current cart or a target list of items against a budget in INR, finding cheaper in-stock alternatives and active deals.",
            parameters: {
                type: "object",
                properties: {
                    budget: { type: "number", description: "Target budget in INR" },
                    useCurrentCart: { type: "boolean", description: "If true, optimize the user's current cart" },
                    categories: { type: "array", items: { type: "string" } },
                },
                required: ["budget"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "suggestAlternatives",
            description: "Suggest cheaper or in-stock alternatives for a given product.",
            parameters: {
                type: "object",
                properties: {
                    productId: { type: "integer" },
                    productName: { type: "string" },
                    maxPrice: { type: "number" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "generateRecipe",
            description: "Check live database ingredient availability for a recipe.",
            parameters: {
                type: "object",
                properties: {
                    dishName: { type: "string" },
                    ingredients: { type: "array", items: { type: "string" } },
                    dietaryPreference: { type: "string" },
                },
                required: ["dishName", "ingredients"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "createMealPlan",
            description: "Check live database availability for ingredients needed in a daily or weekly meal plan.",
            parameters: {
                type: "object",
                properties: {
                    days: { type: "integer" },
                    dietaryPreference: { type: "string" },
                    keyIngredients: { type: "array", items: { type: "string" } },
                    budget: { type: "number" },
                },
                required: ["keyIngredients"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "generateRecipeShoppingList",
            description: "Generate a priced shopping list from recipe ingredients using live database prices.",
            parameters: {
                type: "object",
                properties: {
                    recipeName: { type: "string" },
                    ingredients: { type: "array", items: { type: "string" } },
                },
                required: ["recipeName", "ingredients"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "getCustomerPreferences",
            description: "Retrieve the authenticated customer's budget, pantry items, and wishlist.",
            parameters: { type: "object", properties: {} },
        },
    },
    {
        type: "function",
        function: {
            name: "getPurchaseHistory",
            description: "Retrieve the authenticated customer's past orders and frequently purchased items.",
            parameters: { type: "object", properties: { limit: { type: "integer" } } },
        },
    },
    {
        type: "function",
        function: {
            name: "prepareCheckout",
            description: "Validate cart stock, prices, and discounts, and prepare an order summary for user confirmation.",
            parameters: {
                type: "object",
                properties: {
                    deliveryAddress: { type: "string" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "createOrder",
            description: "Create a real order in the database from the user's cart ONLY after explicit user confirmation.",
            parameters: {
                type: "object",
                properties: {
                    confirmed: { type: "boolean" },
                    deliveryAddress: { type: "string" },
                    paymentMethod: { type: "string" },
                },
                required: ["confirmed"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "getOrderStatus",
            description: "Get status and details of a specific order or the user's most recent orders.",
            parameters: {
                type: "object",
                properties: {
                    orderId: { type: "integer" },
                },
            },
        },
    },
    {
        type: "function",
        function: {
            name: "createSupportRequest",
            description: "Log a customer support request in the database.",
            parameters: {
                type: "object",
                properties: {
                    subject: { type: "string" },
                    message: { type: "string" },
                    category: { type: "string" },
                },
                required: ["subject", "message"],
            },
        },
    },
];

export async function executeToolCall(name, args = {}, context = {}) {
    const { userId, conversationId, state } = context;

    const trackProducts = (prods) => {
        if (!Array.isArray(prods) || prods.length === 0) return;
        context.recommendedProducts = context.recommendedProducts || [];
        const existingIds = new Set(context.recommendedProducts.map((p) => p.id));
        for (const p of prods) {
            if (p && p.id && !existingIds.has(p.id)) {
                context.recommendedProducts.push(p);
                existingIds.add(p.id);
            }
        }
        if (state) {
            state.lastProducts = prods.slice(0, 15).map((p) => ({ id: p.id, name: p.name, price: p.price }));
        }
    };

    switch (name) {
        case "listCategories": {
            const r = await pool.query(
                `SELECT category, COUNT(*)::int AS count
                 FROM products
                 WHERE is_available = TRUE AND category IS NOT NULL AND TRIM(category) <> ''
                 GROUP BY category
                 ORDER BY category ASC`
            );
            return {
                totalProducts: r.rows.reduce((sum, row) => sum + Number(row.count), 0),
                categories: r.rows,
            };
        }

        case "searchProducts": {
            const products = await searchProductsIntelligent(args.query, {
                category: args.category,
                maxPrice: args.maxPrice,
                inStockOnly: args.inStockOnly,
                onlyDiscounted: args.onlyDiscounted,
                limit: args.limit || 12,
            });
            trackProducts(products);
            return { count: products.length, products };
        }

        case "searchProductsByCategory": {
            const products = await searchProductsIntelligent("", {
                category: args.category,
                maxPrice: args.maxPrice,
                inStockOnly: args.inStockOnly,
                limit: args.limit || 15,
            });
            trackProducts(products);
            return { category: args.category, count: products.length, products };
        }

        case "getProductDetails": {
            let product = null;
            if (args.productId) {
                const r = await pool.query(
                    `SELECT p.id, p.name, p.category, p.brand, p.stock, p.description, p.expiry_date,
                            ${SQL_SELLING_PRICE}::numeric(10,2) AS price,
                            ${SQL_ORIGINAL_PRICE}::numeric(10,2) AS original_price,
                            ${SQL_DISCOUNT_PERCENT}::numeric(5,2) AS discount_percentage,
                            ${SQL_IS_DISCOUNTED} AS is_discounted
                     FROM products p ${ACTIVE_DEAL_JOIN} WHERE p.id = $1 AND p.is_available = TRUE`,
                    [args.productId]
                );
                product = r.rows[0] || null;
            } else if (args.productName) {
                const found = await searchProductsIntelligent(args.productName, { limit: 1 });
                product = found[0] || null;
            }
            if (!product) return { found: false, message: "Product not found in catalog." };
            trackProducts([product]);
            return { found: true, product: { ...product, price: Number(product.price), in_stock: Number(product.stock) > 0 } };
        }

        case "compareProducts": {
            let products = [];
            if (Array.isArray(args.productIds) && args.productIds.length > 0) {
                const r = await pool.query(
                    `SELECT p.id, p.name, p.category, p.brand, p.stock, p.description,
                            ${SQL_SELLING_PRICE}::numeric(10,2) AS price,
                            ${SQL_ORIGINAL_PRICE}::numeric(10,2) AS original_price,
                            ${SQL_DISCOUNT_PERCENT}::numeric(5,2) AS discount_percentage
                     FROM products p ${ACTIVE_DEAL_JOIN} WHERE p.id = ANY($1::int[]) AND p.is_available = TRUE`,
                    [args.productIds]
                );
                products = r.rows;
            } else if (args.query) {
                products = await searchProductsIntelligent(args.query, { limit: 6 });
            }
            const enriched = products.map((p) => {
                const price = Number(p.price);
                const parsed = parseUnitGramsOrMl(p.name) || parseUnitGramsOrMl(p.description);
                const unitPricePerBase = parsed ? Number(((price / parsed.amount) * 1000).toFixed(2)) : null;
                return {
                    ...p,
                    price,
                    original_price: Number(p.original_price),
                    discount_percentage: Number(p.discount_percentage),
                    in_stock: Number(p.stock) > 0,
                    unit_price_per_kg_or_L: unitPricePerBase,
                    unit_base: parsed?.baseUnit || null,
                };
            });
            trackProducts(enriched);
            return { count: enriched.length, comparison: enriched };
        }

        case "checkStock": {
            const results = [];
            if (Array.isArray(args.productIds) && args.productIds.length > 0) {
                const r = await pool.query("SELECT id, name, stock FROM products WHERE id = ANY($1::int[]) AND is_available = TRUE", [args.productIds]);
                for (const row of r.rows) results.push({ ...row, in_stock: Number(row.stock) > 0 });
            }
            if (Array.isArray(args.productNames)) {
                for (const pName of args.productNames) {
                    const found = await searchProductsIntelligent(pName, { limit: 1 });
                    if (found[0]) results.push({ id: found[0].id, name: found[0].name, stock: found[0].stock, in_stock: found[0].in_stock });
                    else results.push({ name: pName, stock: 0, in_stock: false, not_in_catalog: true });
                }
            }
            return { results };
        }

        case "findDiscounts": {
            const limit = Math.min(Math.max(Number(args.limit) || 15, 1), 40);
            const params = [];
            let where = `WHERE p.is_available = TRUE AND ${SQL_IS_DISCOUNTED} AND p.stock > 0`;
            if (args.category) {
                params.push(`%${String(args.category).toLowerCase()}%`);
                where += ` AND LOWER(p.category) LIKE $${params.length}`;
            }
            let orderBy = `${SQL_DISCOUNT_PERCENT} DESC, (${SQL_ORIGINAL_PRICE} - ${SQL_SELLING_PRICE}) DESC`;
            if (args.sortBy === "highest_savings") {
                orderBy = `(${SQL_ORIGINAL_PRICE} - ${SQL_SELLING_PRICE}) DESC, ${SQL_DISCOUNT_PERCENT} DESC`;
            } else if (args.sortBy === "lowest_price") {
                orderBy = `${SQL_SELLING_PRICE} ASC`;
            }
            params.push(limit);
            const r = await pool.query(
                `SELECT p.id, p.name, p.category, p.brand, p.stock,
                        ${SQL_SELLING_PRICE}::numeric(10,2) AS price,
                        ${SQL_ORIGINAL_PRICE}::numeric(10,2) AS original_price,
                        ${SQL_DISCOUNT_PERCENT}::numeric(5,2) AS discount_percentage,
                        (${SQL_ORIGINAL_PRICE} - ${SQL_SELLING_PRICE})::numeric(10,2) AS savings
                 FROM products p ${ACTIVE_DEAL_JOIN} ${where} ORDER BY ${orderBy}, p.id ASC LIMIT $${params.length}`,
                params
            );
            const deals = r.rows.map((d) => ({
                ...d,
                price: Number(d.price),
                original_price: Number(d.original_price),
                discount_percentage: Number(d.discount_percentage),
                savings: Number(d.savings),
                in_stock: true,
            }));
            trackProducts(deals);
            return {
                count: deals.length,
                deals,
                ...(deals.length === 0 ? { message: "There are currently no active discounts on available products." } : {}),
            };
        }

        case "calculateDiscount": {
            const ids = Array.isArray(args.productIds) ? args.productIds : [];
            if (ids.length === 0) return { items: [], totalSavings: 0 };
            const r = await pool.query(
                `SELECT p.id, p.name, ${SQL_SELLING_PRICE}::numeric(10,2) AS price,
                        ${SQL_ORIGINAL_PRICE}::numeric(10,2) AS original_price,
                        ${SQL_DISCOUNT_PERCENT}::numeric(5,2) AS discount_percentage
                 FROM products p ${ACTIVE_DEAL_JOIN} WHERE p.id = ANY($1::int[]) AND p.is_available = TRUE`,
                [ids]
            );
            let totalSavings = 0;
            const items = r.rows.map((p) => {
                const savings = Number((Number(p.original_price) - Number(p.price)).toFixed(2));
                totalSavings += savings;
                return { ...p, price: Number(p.price), original_price: Number(p.original_price), savings };
            });
            return { items, totalSavings: Number(totalSavings.toFixed(2)) };
        }

        case "processShoppingList": {
            const result = await processShoppingListItems(args.itemsText);
            const allMatched = [...result.exactMatches, ...result.alternatives].map((m) => m.product);
            trackProducts(allMatched.slice(0, 12));
            if (state) {
                state.lastShoppingList = {
                    matchedProducts: allMatched.map((p, idx) => ({
                        id: p.id,
                        name: p.name,
                        price: p.price,
                        quantity: [...result.exactMatches, ...result.alternatives][idx]?.quantity || 1,
                    })),
                };
            }
            return result;
        }

        case "createShoppingList": {
            if (!userId) return { error: "Authentication required to save shopping lists." };
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const listRes = await client.query(
                    "INSERT INTO shopping_lists (user_id, name) VALUES ($1, $2) RETURNING id, name, created_at",
                    [userId, String(args.name || "My Grocery List").slice(0, 150)]
                );
                const list = listRes.rows[0];
                for (const item of args.items || []) {
                    await client.query(
                        "INSERT INTO shopping_list_items (list_id, product_id, name, quantity) VALUES ($1, $2, $3, $4)",
                        [list.id, item.productId || null, String(item.name || "Item").slice(0, 200), Math.max(1, Number(item.quantity) || 1)]
                    );
                }
                await client.query("COMMIT");
                return { success: true, shoppingList: list, itemCount: (args.items || []).length };
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            } finally {
                client.release();
            }
        }

        case "addToCart": {
            if (!userId) return { error: "Please sign in to use your shopping cart." };
            const added = [];
            const failed = [];
            for (const item of args.items || []) {
                let product = null;
                if (item.productId) {
                    const r = await pool.query(
                        `SELECT p.id, p.name, p.stock, (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
                         FROM products p LEFT JOIN product_meta m ON m.product_id = p.id WHERE p.id = $1`,
                        [item.productId]
                    );
                    product = r.rows[0] || null;
                } else if (item.productName) {
                    const found = await searchProductsIntelligent(item.productName, { inStockOnly: true, limit: 1 });
                    if (found[0]) {
                        const r = await pool.query(
                            `SELECT p.id, p.name, p.stock, (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
                             FROM products p LEFT JOIN product_meta m ON m.product_id = p.id WHERE p.id = $1`,
                            [found[0].id]
                        );
                        product = r.rows[0] || null;
                    }
                }
                if (!product || !product.is_available || Number(product.stock) <= 0) {
                    failed.push({ requested: item.productName || item.productId, reason: "Not found or out of stock" });
                    continue;
                }
                const qty = item.quantity === undefined ? 1 : Number(item.quantity);
                if (!Number.isInteger(qty) || qty < 1) {
                    failed.push({ product: product.name, reason: "Quantity must be a positive whole number" });
                    continue;
                }
                const existing = await pool.query(
                    "SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2",
                    [userId, product.id]
                );
                const nextQty = Number(existing.rows[0]?.quantity || 0) + qty;
                if (Number(product.stock) < nextQty) {
                    failed.push({ product: product.name, reason: `Only ${product.stock} in stock; ${nextQty} requested in total` });
                    continue;
                }
                await pool.query(
                    `INSERT INTO cart_items (user_id, product_id, quantity)
                     VALUES ($1, $2, $3)
                     ON CONFLICT (user_id, product_id)
                     DO UPDATE SET quantity = EXCLUDED.quantity`,
                    [userId, product.id, nextQty]
                );
                added.push({ id: product.id, name: product.name, quantity: qty });
            }
            const cart = await fetchUserCart(userId);
            context.touchedCart = cart;
            return { added, failed, cart };
        }

        case "removeFromCart": {
            if (!userId) return { error: "Please sign in to manage your cart." };
            if (args.clearAll) {
                await pool.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
            } else if (args.productId) {
                await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, args.productId]);
            } else if (args.productName) {
                const norm = normalizeGroceryQuery(args.productName).normalized;
                await pool.query(
                    `DELETE FROM cart_items ci
                     USING products p
                     WHERE ci.product_id = p.id AND ci.user_id = $1 AND LOWER(p.name) LIKE $2`,
                    [userId, `%${norm}%`]
                );
            } else {
                return { error: "Choose a product or request clearAll to remove cart items." };
            }
            const cart = await fetchUserCart(userId);
            context.touchedCart = cart;
            return { success: true, cart };
        }

        case "updateCartQuantity": {
            if (!userId) return { error: "Please sign in to manage your cart." };
            const qty = Number(args.quantity);
            if (!Number.isInteger(qty)) return { error: "Cart quantity must be a whole number." };
            let targetProductId = args.productId;
            if (!targetProductId && args.productName) {
                const norm = normalizeGroceryQuery(args.productName).normalized;
                const r = await pool.query(
                    `SELECT ci.product_id FROM cart_items ci JOIN products p ON p.id = ci.product_id
                     WHERE ci.user_id = $1 AND LOWER(p.name) LIKE $2 LIMIT 1`,
                    [userId, `%${norm}%`]
                );
                targetProductId = r.rows[0]?.product_id;
            }
            if (!targetProductId) return { error: "Product not found in your cart." };
            const cartItem = await pool.query(
                "SELECT product_id FROM cart_items WHERE user_id = $1 AND product_id = $2",
                [userId, targetProductId]
            );
            if (cartItem.rows.length === 0) return { error: "Product not found in your cart." };
            if (qty <= 0) {
                await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [userId, targetProductId]);
            } else {
                const product = await pool.query(
                    `SELECT p.stock, (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
                     FROM products p LEFT JOIN product_meta m ON m.product_id = p.id WHERE p.id = $1`,
                    [targetProductId]
                );
                if (!product.rows[0] || !product.rows[0].is_available || qty > Number(product.rows[0].stock)) {
                    return { error: `Requested quantity exceeds available stock (${Number(product.rows[0]?.stock || 0)}).` };
                }
                await pool.query("UPDATE cart_items SET quantity = $1 WHERE user_id = $2 AND product_id = $3", [qty, userId, targetProductId]);
            }
            const cart = await fetchUserCart(userId);
            context.touchedCart = cart;
            return { success: true, cart };
        }

        case "getCart":
        case "calculateCartTotal": {
            if (!userId) return { error: "Please sign in to view your cart." };
            const cart = await fetchUserCart(userId);
            context.touchedCart = cart;
            return cart;
        }

        case "optimiseShoppingBudget": {
            const budget = Number(args.budget);
            if (!Number.isFinite(budget) || budget <= 0) return { error: "Valid budget amount is required." };
            if (args.useCurrentCart && userId) {
                const cart = await fetchUserCart(userId);
                const currentTotal = Number(cart.total ?? 0);
                const suggestions = [];
                for (const item of cart.items || []) {
                    const unitPrice = Number(item.effective_price ?? item.price ?? 0);
                    if (!Number.isFinite(unitPrice) || unitPrice <= 1) continue;
                    const alts = await searchProductsIntelligent(item.name.split(" ")[0], {
                        category: item.category,
                        maxPrice: unitPrice - 1,
                        inStockOnly: true,
                        limit: 4,
                    });
                    const cheaper = alts.find((alt) => Number(alt.id) !== Number(item.product_id));
                    if (cheaper) {
                        suggestions.push({
                            currentItem: item.name,
                            currentPrice: unitPrice,
                            cheaperAlternative: cheaper,
                            potentialSavings: Number(((unitPrice - Number(cheaper.price)) * Number(item.quantity || 1)).toFixed(2)),
                        });
                    }
                }
                return { budget, currentTotal, withinBudget: currentTotal <= budget, suggestions };
            }
            // Build a concrete one-unit essentials basket and never exceed the cap.
            const requestedCategories = Array.isArray(args.categories)
                ? [...new Set(args.categories.map((c) => String(c || "").trim()).filter(Boolean))]
                : [];
            const candidateGroups = requestedCategories.length > 0
                ? await Promise.all(requestedCategories.map((category) =>
                    searchProductsIntelligent("", { category, inStockOnly: true, maxPrice: budget, limit: 20 })
                ))
                : [await searchProductsIntelligent("", { inStockOnly: true, maxPrice: budget, limit: 50 })];
            const candidates = [...new Map(candidateGroups.flat().map((p) => [p.id, p])).values()]
                .sort((a, b) => Number(a.price) - Number(b.price) || a.id - b.id);
            const selected = [];
            const seenCategories = new Set();
            let estimatedTotal = 0;
            for (const product of candidates) {
                const category = String(product.category || "Other");
                if (requestedCategories.length === 0 && seenCategories.has(category)) continue;
                const price = Number(product.price);
                if (!Number.isFinite(price) || price < 0 || estimatedTotal + price > budget) continue;
                selected.push({ ...product, quantity: 1, line_total: Number(price.toFixed(2)) });
                estimatedTotal = Number((estimatedTotal + price).toFixed(2));
                seenCategories.add(category);
                if (selected.length >= 12) break;
            }
            trackProducts(selected);
            return {
                budget,
                items: selected,
                estimatedTotal,
                remainingBudget: Number((budget - estimatedTotal).toFixed(2)),
                withinBudget: estimatedTotal <= budget,
            };
        }

        case "suggestAlternatives": {
            let base = null;
            if (args.productId) {
                const r = await pool.query("SELECT * FROM products WHERE id = $1 AND is_available = TRUE", [args.productId]);
                base = r.rows[0];
            } else if (args.productName) {
                const found = await searchProductsIntelligent(args.productName, { limit: 1 });
                base = found[0];
            }
            const query = base ? base.name.split(" ").slice(0, 2).join(" ") : (args.productName || "");
            const maxPrice = Number.isFinite(Number(args.maxPrice))
                ? Number(args.maxPrice)
                : (base ? Number(base.price) : null);
            let alts = await searchProductsIntelligent(query, {
                category: base?.category,
                maxPrice,
                inStockOnly: true,
                limit: 20,
            });
            alts = alts.filter((product) => !base || Number(product.id) !== Number(base.id));
            if (alts.length === 0 && base) {
                alts = await searchProductsIntelligent("", {
                    category: base.category,
                    maxPrice,
                    inStockOnly: true,
                    limit: 20,
                });
            }
            const alternatives = alts.filter((product) => !base || Number(product.id) !== Number(base.id)).slice(0, 8);
            trackProducts(alternatives);
            return { baseProduct: base ? base.name : args.productName, alternatives };
        }

        case "generateRecipe":
        case "createMealPlan":
        case "generateRecipeShoppingList": {
            const listInput = args.ingredients || args.keyIngredients || [];
            const matched = await processShoppingListItems(listInput);
            const allProds = [...matched.exactMatches, ...matched.alternatives].map((m) => m.product);
            trackProducts(allProds.slice(0, 10));
            return {
                ...matched,
                note: "Ingredients matched against live Neon inventory; unmatched items should be marked as estimated.",
            };
        }

        case "getCustomerPreferences": {
            if (!userId) return { error: "Authentication required." };
            const [budgetRes, pantryRes, wishlistRes] = await Promise.all([
                pool.query("SELECT * FROM budgets WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 3", [userId]),
                pool.query("SELECT name, quantity FROM pantry_items WHERE user_id = $1 LIMIT 30", [userId]),
                pool.query(
                    `SELECT m.id, m.name, m.price::numeric(10,2) AS price
                     FROM wishlist_items w JOIN products m ON m.id = w.product_id WHERE w.user_id = $1 AND m.is_available = TRUE LIMIT 20`,
                    [userId]
                ),
            ]);
            return { budgets: budgetRes.rows, pantry: pantryRes.rows, wishlist: wishlistRes.rows };
        }

        case "getPurchaseHistory": {
            if (!userId) return { error: "Authentication required." };
            const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 25);
            const r = await pool.query(
                `SELECT id, total, status, created_at FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
                [userId, limit]
            );
            return { orders: r.rows };
        }

        case "prepareCheckout": {
            if (!userId) return { error: "Please sign in to checkout." };
            const cart = await fetchUserCart(userId);
            if (cart.items.length === 0) return { error: "Your cart is empty." };
            const outOfStock = (cart.items || []).filter((i) => !i.is_available || Number(i.stock || 0) < Number(i.quantity || 1));
            return {
                ready: outOfStock.length === 0,
                cart,
                outOfStock,
                deliveryAddress: args.deliveryAddress || null,
                requiresConfirmation: true,
            };
        }

        case "createOrder": {
            if (!userId) return { error: "Please sign in to place an order." };
            if (!args.confirmed) return { error: "Order creation requires explicit user confirmation." };
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const cartRes = await client.query(
                    `SELECT c.product_id, c.quantity, p.name, p.stock,
                            (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available,
                            ${SQL_SELLING_PRICE} AS effective_price,
                            ${SQL_ORIGINAL_PRICE} AS original_price
                     FROM cart_items c
                     JOIN products p ON p.id = c.product_id
                     ${ACTIVE_DEAL_JOIN}
                     LEFT JOIN product_meta m ON m.product_id = p.id
                     WHERE c.user_id = $1
                     FOR UPDATE OF p`,
                    [userId]
                );
                if (cartRes.rows.length === 0) {
                    await client.query("ROLLBACK");
                    return { error: "Your cart is empty." };
                }
                const outOfStock = cartRes.rows.filter((item) =>
                    !item.is_available || Number(item.quantity) > Number(item.stock)
                );
                if (outOfStock.length > 0) {
                    await client.query("ROLLBACK");
                    return { error: "Some cart items are unavailable or exceed current stock.", outOfStock };
                }
                const prepared = cartRes.rows.map((item) => {
                    const quantity = Number(item.quantity);
                    const effectivePrice = Number(item.effective_price);
                    const originalPrice = Math.max(effectivePrice, Number(item.original_price));
                    return {
                        product_id: item.product_id,
                        name: item.name,
                        quantity,
                        effectivePrice,
                        originalPrice,
                        lineTotal: Number((effectivePrice * quantity).toFixed(2)),
                    };
                });
                const subtotal = Number(prepared.reduce((sum, item) => sum + item.originalPrice * item.quantity, 0).toFixed(2));
                const total = Number(prepared.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
                const discountTotal = Number((subtotal - total).toFixed(2));
                const paymentMethod = args.paymentMethod === "demo_upi" ? "demo_upi" : "pay_on_delivery_demo";
                const orderRes = await client.query(
                    `INSERT INTO orders (user_id, subtotal, discount_total, total, status, shipping_address, payment_method, payment_status)
                     VALUES ($1, $2, $3, $4, 'placed', $5, $6, 'unpaid_demo')
                     RETURNING id, subtotal, discount_total, total, status, created_at`,
                    [userId, subtotal, discountTotal, total, args.deliveryAddress || null, paymentMethod]
                );
                const order = orderRes.rows[0];
                for (const item of prepared) {
                    await client.query(
                        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, discounted_unit_price, quantity, line_total)
                         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                        [order.id, item.product_id, item.name, item.originalPrice,
                            item.originalPrice > item.effectivePrice ? item.effectivePrice : null,
                            item.quantity, item.lineTotal]
                    );
                    await client.query(`UPDATE products SET stock = stock - $1 WHERE id = $2`, [
                        item.quantity,
                        item.product_id,
                    ]);
                }
                await client.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
                await client.query("COMMIT");
                context.touchedCart = { items: [], item_count: 0, subtotal: 0, discount_total: 0, total: 0 };
                return {
                    success: true,
                    order,
                    paymentNote: "Order created with status 'placed' and payment status 'unpaid_demo'. Complete payment through the existing checkout flow.",
                };
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            } finally {
                client.release();
            }
        }

        case "getOrderStatus": {
            if (!userId) return { error: "Authentication required." };
            if (args.orderId) {
                const r = await pool.query("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [args.orderId, userId]);
                return { order: r.rows[0] || null };
            }
            const r = await pool.query("SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5", [userId]);
            return { orders: r.rows };
        }

        case "createSupportRequest": {
            const message = String(args.message || "").trim();
            if (!message) return { error: "A support message is required." };
            const r = await pool.query(
                `INSERT INTO support_requests (user_id, conversation_id, subject, message, category)
                 VALUES ($1, $2, $3, $4, $5) RETURNING id, subject, status, created_at`,
                [
                    userId || null,
                    conversationId || null,
                    String(args.subject || "General Support").slice(0, 200),
                    message.slice(0, 2000),
                    String(args.category || "general").slice(0, 80),
                ]
            );
            return { success: true, supportRequest: r.rows[0] };
        }

        default:
            return { error: `Unknown tool: ${name}` };
    }
}
