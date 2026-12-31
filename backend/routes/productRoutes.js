import express from "express";
import pool from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { resolveProductPricing } from "../utils/pricing.js";
import { ACTIVE_DEAL_JOIN, DEAL_TYPES } from "./dealRoutes.js";
import { STORE_CATEGORY_MAP } from "../utils/storeCategories.js";

const router = express.Router();

// Normal products always show their original price with 0% discount.
// Only active, non-expired rows in product_deals display a discount.
const EFFECTIVE_SELLING_SQL = `COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price))`;
const EFFECTIVE_DISCOUNT_PCT_SQL = `COALESCE(ad.deal_discount_percentage, 0)`;

const PRODUCT_SELECT = `
    SELECT
        p.id,
        p.name,
        p.category,
        ${EFFECTIVE_SELLING_SQL} AS price,
        CASE WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS original_price,
        ${EFFECTIVE_DISCOUNT_PCT_SQL} AS discount_percentage,
        p.stock,
        p.description,
        p.brand,
        p.expiry_date,
        ad.deal_discounted_price AS discounted_price,
        ad.deal_id,
        ad.deal_type,
        ad.deal_start_date,
        ad.deal_expiry_date,
        (ad.deal_id IS NOT NULL) AS has_active_deal,
        COALESCE(m.unit, 'piece') AS unit,
        m.image_url,
        (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available,
        m.admin_rating_override,
        m.admin_rating_note,
        m.updated_at AS meta_updated_at,
        ROUND(AVG(CASE WHEN r.is_hidden = FALSE THEN r.rating END)::numeric, 1) AS avg_customer_rating,
        COUNT(CASE WHEN r.is_hidden = FALSE THEN r.id END)::int AS review_count,
        COALESCE(
            m.admin_rating_override,
            ROUND(AVG(CASE WHEN r.is_hidden = FALSE THEN r.rating END)::numeric, 1)
        ) AS rating
    FROM products p
    ${ACTIVE_DEAL_JOIN}
    LEFT JOIN product_meta m ON m.product_id = p.id
    LEFT JOIN product_reviews r ON r.product_id = p.id
`;

// GET /api/products
router.get("/products", async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
        const offset = (page - 1) * limit;

        const search = String(req.query.search || "").trim();
        const category = String(req.query.category || "").trim();
        const storeCategory = String(req.query.storeCategory || "").trim();
        const availability = String(req.query.availability || "").trim();
        const minPrice = req.query.minPrice;
        const maxPrice = req.query.maxPrice;
        const discountedOnly = req.query.discounted === "true" || req.query.discounted === "1";
        const minDiscount = req.query.minDiscount;
        const sort = String(req.query.sort || "id_asc");

        const conditions = ["p.is_available = TRUE"];
        const values = [];

        if (discountedOnly) {
            conditions.push(`ad.deal_id IS NOT NULL`);
        }

        if (minDiscount !== undefined && minDiscount !== "") {
            const pct = Number(minDiscount);
            if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
                return res.status(400).json({ success: false, message: "Invalid minimum discount percentage" });
            }
            values.push(pct);
            conditions.push(`${EFFECTIVE_DISCOUNT_PCT_SQL} >= $${values.length}`);
        }

        if (search) {
            values.push(`%${search}%`);
            conditions.push(
                `(p.name ILIKE $${values.length} OR COALESCE(p.description, '') ILIKE $${values.length} OR COALESCE(p.brand, '') ILIKE $${values.length})`
            );
        }

        if (storeCategory && storeCategory !== "all" && STORE_CATEGORY_MAP[storeCategory] && !STORE_CATEGORY_MAP[storeCategory].isComboLink) {
            conditions.push(`(${STORE_CATEGORY_MAP[storeCategory].sql})`);
        } else if (category) {
            values.push(category);
            conditions.push(`p.category = $${values.length}`);
        }

        if (availability === "in_stock") {
            conditions.push(`COALESCE(m.is_available, TRUE) = TRUE AND COALESCE(p.stock, 0) > 0`);
        } else if (availability === "low_stock") {
            conditions.push(`COALESCE(p.stock, 0) > 0 AND COALESCE(p.stock, 0) <= 10`);
        } else if (availability === "out_of_stock") {
            conditions.push(`COALESCE(p.stock, 0) <= 0`);
        } else if (availability === "unavailable") {
            conditions.push(`COALESCE(m.is_available, TRUE) = FALSE`);
        } else if (availability === "available") {
            conditions.push(`COALESCE(m.is_available, TRUE) = TRUE`);
        }

        if (minPrice !== undefined && minPrice !== "") {
            const num = Number(minPrice);
            if (!Number.isFinite(num) || num < 0) {
                return res.status(400).json({ success: false, message: "Invalid minimum price" });
            }
            values.push(num);
            conditions.push(`${EFFECTIVE_SELLING_SQL} >= $${values.length}`);
        }

        if (maxPrice !== undefined && maxPrice !== "") {
            const num = Number(maxPrice);
            if (!Number.isFinite(num) || num < 0) {
                return res.status(400).json({ success: false, message: "Invalid maximum price" });
            }
            values.push(num);
            conditions.push(`${EFFECTIVE_SELLING_SQL} <= $${values.length}`);
        }

        const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

        const orderMap = {
            id_asc: "p.id ASC",
            id_desc: "p.id DESC",
            price_asc: `${EFFECTIVE_SELLING_SQL} ASC, p.id ASC`,
            price_desc: `${EFFECTIVE_SELLING_SQL} DESC, p.id ASC`,
            discount_desc: `${EFFECTIVE_DISCOUNT_PCT_SQL} DESC, ${EFFECTIVE_SELLING_SQL} ASC, p.id ASC`,
            name_asc: "p.name ASC, p.id ASC",
            stock_asc: "COALESCE(p.stock, 0) ASC, p.id ASC",
        };
        const orderBy = orderMap[sort] || orderMap.id_asc;

        const countResult = await pool.query(
            `SELECT COUNT(DISTINCT p.id)::int AS total
             FROM products p
             ${ACTIVE_DEAL_JOIN}
             LEFT JOIN product_meta m ON m.product_id = p.id
             ${whereClause}`,
            values
        );

        const total = countResult.rows[0].total;

        const productsResult = await pool.query(
            `${PRODUCT_SELECT}
             ${whereClause}
             GROUP BY p.id, m.product_id, ad.deal_id, ad.deal_type, ad.deal_original_price, ad.deal_discount_percentage, ad.deal_discounted_price, ad.deal_start_date, ad.deal_expiry_date
             ORDER BY ${orderBy}
             LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );

        return res.json({
            success: true,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            products: productsResult.rows,
        });
    } catch (error) {
        console.error("Product list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to fetch products" });
    }
});

// GET /api/deals (returns ONLY active, non-expired admin-curated deals from product_deals)
router.get("/deals", async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 24));
        const offset = (page - 1) * limit;

        const search = String(req.query.search || "").trim();
        const category = String(req.query.category || "").trim();
        const dealType = String(req.query.dealType || "").trim();
        const maxPrice = req.query.maxPrice;
        const minDiscount = req.query.minDiscount;
        const sort = String(req.query.sort || "discount_desc");

        const conditions = ["ad.deal_id IS NOT NULL", "p.is_available = TRUE"];
        const values = [];

        if (dealType && DEAL_TYPES.includes(dealType)) {
            values.push(dealType);
            conditions.push(`ad.deal_type = $${values.length}`);
        }

        if (req.query.availability !== "all") {
            conditions.push(`COALESCE(m.is_available, TRUE) = TRUE`);
        }

        if (search) {
            values.push(`%${search}%`);
            conditions.push(
                `(p.name ILIKE $${values.length} OR COALESCE(p.description, '') ILIKE $${values.length} OR COALESCE(p.brand, '') ILIKE $${values.length})`
            );
        }

        if (category) {
            values.push(category);
            conditions.push(`LOWER(p.category) = LOWER($${values.length})`);
        }

        if (maxPrice !== undefined && maxPrice !== "") {
            const num = Number(maxPrice);
            if (!Number.isFinite(num) || num < 0) {
                return res.status(400).json({ success: false, message: "Invalid maximum price" });
            }
            values.push(num);
            conditions.push(`ad.deal_discounted_price <= $${values.length}`);
        }

        if (minDiscount !== undefined && minDiscount !== "") {
            const pct = Number(minDiscount);
            if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
                return res.status(400).json({ success: false, message: "Invalid minimum discount percentage" });
            }
            values.push(pct);
            conditions.push(`ad.deal_discount_percentage >= $${values.length}`);
        }

        const whereClause = `WHERE ${conditions.join(" AND ")}`;
        const orderMap = {
            discount_desc: "ad.deal_discount_percentage DESC, ad.deal_discounted_price ASC, p.id ASC",
            price_asc: "ad.deal_discounted_price ASC, ad.deal_discount_percentage DESC, p.id ASC",
            price_desc: "ad.deal_discounted_price DESC, ad.deal_discount_percentage DESC, p.id ASC",
            ending_soon: "ad.deal_expiry_date ASC NULLS LAST, ad.deal_discount_percentage DESC, ad.deal_id DESC",
            newest: "MAX(ad.deal_created_at) DESC NULLS LAST, ad.deal_id DESC",
        };
        const orderBy = orderMap[sort] || orderMap.discount_desc;

        const countResult = await pool.query(
            `SELECT COUNT(DISTINCT p.id)::int AS total
             FROM products p
             ${ACTIVE_DEAL_JOIN}
             LEFT JOIN product_meta m ON m.product_id = p.id
             ${whereClause}`,
            values
        );
        const total = countResult.rows[0].total;

        const dealsResult = await pool.query(
            `${PRODUCT_SELECT}
             ${whereClause}
             GROUP BY p.id, m.product_id, ad.deal_id, ad.deal_type, ad.deal_original_price, ad.deal_discount_percentage, ad.deal_discounted_price, ad.deal_start_date, ad.deal_expiry_date
             ORDER BY ${orderBy}
             LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );

        return res.json({
            success: true,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            products: dealsResult.rows,
        });
    } catch (error) {
        console.error("Deals list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to fetch deals" });
    }
});

// GET /api/categories
router.get("/categories", async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT category, COUNT(*)::int AS count
             FROM products
             WHERE is_available = TRUE
               AND category IS NOT NULL
               AND TRIM(category) <> ''
             GROUP BY category
             ORDER BY category ASC`
        );
        return res.json({
            success: true,
            categories: result.rows.map((r) => r.category),
            details: result.rows,
        });
    } catch (error) {
        console.error("Categories error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to fetch categories" });
    }
});

// GET /api/products/:id
router.get("/products/:id", async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    try {
        const prodRes = await pool.query(
            `${PRODUCT_SELECT}
             WHERE p.id = $1 AND p.is_available = TRUE
             GROUP BY p.id, m.product_id, ad.deal_id, ad.deal_type, ad.deal_original_price, ad.deal_discount_percentage, ad.deal_discounted_price, ad.deal_start_date, ad.deal_expiry_date`,
            [id]
        );
        if (prodRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        const reviewsRes = await pool.query(
            `SELECT r.id, r.rating, r.comment, r.verified_purchase, r.created_at, r.updated_at, u.full_name AS author_name
             FROM product_reviews r
             JOIN app_users u ON u.id = r.user_id
             WHERE r.product_id = $1 AND r.is_hidden = FALSE
             ORDER BY r.updated_at DESC`,
            [id]
        );
        return res.json({
            success: true,
            product: prodRes.rows[0],
            reviews: reviewsRes.rows,
        });
    } catch (error) {
        console.error("Product detail error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to fetch product details" });
    }
});

// POST /api/products (Admin only)
router.post("/products", requireAdmin, async (req, res) => {
    const client = await pool.connect();
    try {
        const name = String(req.body?.name || "").trim();
        const category = req.body?.category ? String(req.body.category).trim() : null;
        const pricing = resolveProductPricing({
            price: req.body?.price,
            original_price: req.body?.original_price,
            discounted_price: req.body?.discounted_price,
        });
        if (pricing.error) return res.status(400).json({ success: false, message: pricing.error });

        const stock = req.body?.stock !== undefined && req.body?.stock !== "" ? parseInt(req.body.stock, 10) : 0;
        const description = req.body?.description ? String(req.body.description).trim() : null;
        const brand = req.body?.brand ? String(req.body.brand).trim() : null;
        const expiryDate = req.body?.expiry_date ? String(req.body.expiry_date).trim() : null;

        const unit = req.body?.unit ? String(req.body.unit).trim() : "piece";
        const imageUrl = req.body?.image_url ? String(req.body.image_url).trim() : null;
        const isAvailable = req.body?.is_available !== undefined ? Boolean(req.body.is_available) : true;
        const adminRatingOverride =
            req.body?.admin_rating_override !== undefined && req.body?.admin_rating_override !== "" && req.body?.admin_rating_override !== null
                ? Number(req.body.admin_rating_override)
                : null;
        const adminRatingNote = req.body?.admin_rating_note ? String(req.body.admin_rating_note).trim() : null;

        if (!name) return res.status(400).json({ success: false, message: "Product name is required" });
        if (!Number.isInteger(stock) || stock < 0) return res.status(400).json({ success: false, message: "Stock must be a non-negative integer" });
        if (adminRatingOverride !== null && (!Number.isFinite(adminRatingOverride) || adminRatingOverride < 1 || adminRatingOverride > 5)) {
            return res.status(400).json({ success: false, message: "Rating adjustment must be between 1 and 5" });
        }

        await client.query("BEGIN");
        const insertProd = await client.query(
            `INSERT INTO products (name, category, price, original_price, discount_percentage, stock, description, brand, expiry_date, is_available)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id`,
            [name, category, pricing.price, pricing.original_price, pricing.discount_percentage, stock, description, brand, expiryDate || null, isAvailable]
        );
        const newId = insertProd.rows[0].id;

        await client.query(
            `INSERT INTO product_meta (product_id, discounted_price, unit, image_url, is_available, admin_rating_override, admin_rating_note, updated_by, updated_at)
             VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, NOW())`,
            [newId, unit, imageUrl, isAvailable, adminRatingOverride, adminRatingNote, req.user.id]
        );

        await client.query("COMMIT");

        const fullRes = await pool.query(
            `${PRODUCT_SELECT} WHERE p.id = $1 GROUP BY p.id, m.product_id, ad.deal_id, ad.deal_type, ad.deal_original_price, ad.deal_discount_percentage, ad.deal_discounted_price, ad.deal_start_date, ad.deal_expiry_date`,
            [newId]
        );
        return res.status(201).json({ success: true, product: fullRes.rows[0] });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Create product error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to create product" });
    } finally {
        client.release();
    }
});

// PUT /api/products/:id (Admin only)
router.put("/products/:id", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const client = await pool.connect();
    try {
        const existingRes = await client.query("SELECT * FROM products WHERE id = $1", [id]);
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        const cur = existingRes.rows[0];

        const name = req.body?.name !== undefined ? String(req.body.name).trim() : cur.name;
        const category = req.body?.category !== undefined ? String(req.body.category).trim() || null : cur.category;
        const pricing = resolveProductPricing({
            price: req.body?.price,
            original_price: req.body?.original_price,
            discounted_price: req.body?.discounted_price,
            fallbackPrice: cur.price,
            fallbackOriginalPrice: cur.original_price,
        });
        if (pricing.error) return res.status(400).json({ success: false, message: pricing.error });

        const stock = req.body?.stock !== undefined ? parseInt(req.body.stock, 10) : cur.stock;
        const description = req.body?.description !== undefined ? String(req.body.description).trim() || null : cur.description;
        const brand = req.body?.brand !== undefined ? String(req.body.brand).trim() || null : cur.brand;
        const expiryDate = req.body?.expiry_date !== undefined ? (req.body.expiry_date ? String(req.body.expiry_date).trim() : null) : cur.expiry_date;

        const unit = req.body?.unit ? String(req.body.unit).trim() : "piece";
        const imageUrl = req.body?.image_url ? String(req.body.image_url).trim() : null;
        const isAvailable = req.body?.is_available !== undefined ? Boolean(req.body.is_available) : Boolean(cur.is_available);
        const adminRatingOverride =
            req.body?.admin_rating_override !== undefined && req.body?.admin_rating_override !== "" && req.body?.admin_rating_override !== null
                ? Number(req.body.admin_rating_override)
                : null;
        const adminRatingNote = req.body?.admin_rating_note ? String(req.body.admin_rating_note).trim() : null;

        if (!name) return res.status(400).json({ success: false, message: "Product name is required" });
        if (!Number.isInteger(stock) || stock < 0) return res.status(400).json({ success: false, message: "Stock must be a non-negative integer" });
        if (adminRatingOverride !== null && (!Number.isFinite(adminRatingOverride) || adminRatingOverride < 1 || adminRatingOverride > 5)) {
            return res.status(400).json({ success: false, message: "Rating adjustment must be between 1 and 5" });
        }

        await client.query("BEGIN");
        await client.query(
            `UPDATE products
             SET name = $1, category = $2, price = $3, original_price = $4, discount_percentage = $5, stock = $6, description = $7, brand = $8, expiry_date = $9, is_available = $10
             WHERE id = $11`,
            [name, category, pricing.price, pricing.original_price, pricing.discount_percentage, stock, description, brand, expiryDate || null, isAvailable, id]
        );

        await client.query(
            `INSERT INTO product_meta (product_id, discounted_price, unit, image_url, is_available, admin_rating_override, admin_rating_note, updated_by, updated_at)
             VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, NOW())
             ON CONFLICT (product_id) DO UPDATE SET
                 discounted_price = NULL,
                 unit = EXCLUDED.unit,
                 image_url = EXCLUDED.image_url,
                 is_available = EXCLUDED.is_available,
                 admin_rating_override = EXCLUDED.admin_rating_override,
                 admin_rating_note = EXCLUDED.admin_rating_note,
                 updated_by = EXCLUDED.updated_by,
                 updated_at = NOW()`,
            [id, unit, imageUrl, isAvailable, adminRatingOverride, adminRatingNote, req.user.id]
        );

        await client.query("COMMIT");

        const fullRes = await pool.query(
            `${PRODUCT_SELECT} WHERE p.id = $1 GROUP BY p.id, m.product_id, ad.deal_id, ad.deal_type, ad.deal_original_price, ad.deal_discount_percentage, ad.deal_discounted_price, ad.deal_start_date, ad.deal_expiry_date`,
            [id]
        );
        return res.json({ success: true, product: fullRes.rows[0] });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Update product error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update product" });
    } finally {
        client.release();
    }
});

// DELETE /api/products/:id (Admin only)
// PATCH /api/products/:id/status (Admin only - toggle product active/inactive)
router.patch("/products/:id/status", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    try {
        const existing = await pool.query("SELECT id FROM products WHERE id = $1", [id]);
        if (existing.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        const isAvailable = Boolean(req.body?.is_available);
        await pool.query("UPDATE products SET is_available = $1 WHERE id = $2", [isAvailable, id]);
        await pool.query(
            `INSERT INTO product_meta (product_id, is_available, updated_by, updated_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (product_id) DO UPDATE SET
               is_available = EXCLUDED.is_available,
               updated_by = EXCLUDED.updated_by,
               updated_at = NOW()`,
            [id, isAvailable, req.user.id]
        );
        return res.json({ success: true, id, is_available: isAvailable });
    } catch (error) {
        console.error("Toggle product status error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update product status" });
    }
});

router.delete("/products/:id", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    try {
        const delRes = await pool.query("DELETE FROM products WHERE id = $1 RETURNING id, name", [id]);
        if (delRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        return res.json({ success: true, deleted: delRes.rows[0] });
    } catch (error) {
        console.error("Delete product error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete product" });
    }
});

// POST /api/products/:id/reviews (verified purchasers only)
router.post("/products/:id/reviews", requireAuth, async (req, res) => {
    const productId = parseInt(req.params.id, 10);
    const rating = parseInt(req.body?.rating, 10);
    const comment = req.body?.comment ? String(req.body.comment).trim().slice(0, 1000) : null;

    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ success: false, message: "Rating must be an integer from 1 to 5" });
    }
    if (req.user.role !== "customer") return res.status(403).json({ success: false, message: "Only customers can submit product reviews" });

    try {
        const exists = await pool.query("SELECT id FROM products WHERE id = $1 AND is_available = TRUE", [productId]);
        if (exists.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }

        const purchase = await pool.query(
            `SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id
             WHERE o.user_id = $1 AND oi.product_id = $2
               AND o.payment_status IN ('paid', 'simulated_success', 'demo_cash')
               AND o.status NOT IN ('payment_failed', 'cancelled')
             ORDER BY o.created_at DESC LIMIT 1`, [req.user.id, productId]
        );
        if (!purchase.rowCount) return res.status(403).json({ success: false, message: "A completed purchase is required before reviewing this product." });

        const result = await pool.query(
            `INSERT INTO product_reviews (product_id, user_id, order_id, verified_purchase, rating, comment, updated_at)
             VALUES ($1, $2, $3, TRUE, $4, $5, NOW())
             ON CONFLICT (product_id, user_id) DO UPDATE SET
                 order_id = EXCLUDED.order_id,
                 verified_purchase = TRUE,
                 rating = EXCLUDED.rating,
                 comment = EXCLUDED.comment,
                 is_hidden = FALSE,
                 updated_at = NOW()
             RETURNING *`,
            [productId, req.user.id, purchase.rows[0].id, rating, comment]
        );
        return res.status(201).json({ success: true, review: result.rows[0] });
    } catch (error) {
        console.error("Review submit error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to submit review" });
    }
});

// Admin Dashboard summary
router.get("/admin/dashboard", requireAdmin, async (req, res) => {
    try {
        const [prodCount, catCount, custCount, orderCount, lowStockCount, discountedCount, recentUpdates, recentOrders, lowStockList, salesSummary, bestSelling] =
            await Promise.all([
                pool.query("SELECT COUNT(*)::int AS total FROM products WHERE is_available = TRUE"),
                pool.query("SELECT COUNT(DISTINCT category)::int AS total FROM products WHERE is_available = TRUE AND category IS NOT NULL AND TRIM(category) <> ''"),
                pool.query("SELECT COUNT(*)::int AS total FROM app_users WHERE role = 'customer'"),
                pool.query("SELECT COUNT(*)::int AS total FROM orders"),
                pool.query("SELECT COUNT(*)::int AS total FROM products WHERE is_available = TRUE AND COALESCE(stock, 0) <= 10"),
                pool.query(`SELECT COUNT(DISTINCT d.product_id)::int AS total FROM product_deals d JOIN products p ON p.id = d.product_id WHERE p.is_available = TRUE AND d.is_active = TRUE AND d.start_date <= NOW() AND d.expiry_date > NOW()`),
                pool.query(
                    `SELECT p.id, p.name, p.category, p.price, p.original_price, COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock, m.updated_at
                     FROM product_meta m
                     JOIN products p ON p.id = m.product_id
                     WHERE p.is_available = TRUE
                     ORDER BY m.updated_at DESC
                     LIMIT 6`
                ),
                pool.query(
                    `SELECT o.id, o.total, o.status, o.created_at, u.full_name AS customer_name, u.username
                     FROM orders o
                     JOIN app_users u ON u.id = o.user_id
                     ORDER BY o.created_at DESC
                     LIMIT 6`
                ),
                pool.query(
                    `SELECT id, name, category, price, stock
                     FROM products
                     WHERE is_available = TRUE AND COALESCE(stock, 0) <= 10
                     ORDER BY COALESCE(stock, 0) ASC, id ASC
                     LIMIT 8`
                ),
                pool.query(
                    `SELECT
                       COALESCE(SUM(total) FILTER (WHERE created_at::date = CURRENT_DATE), 0)::numeric(12,2) AS today,
                       COALESCE(SUM(total) FILTER (WHERE created_at >= date_trunc('month', NOW())), 0)::numeric(12,2) AS month,
                       COALESCE(SUM(total), 0)::numeric(12,2) AS all_time
                     FROM orders WHERE payment_status IN ('paid', 'simulated_success', 'demo_cash')
                       AND status NOT IN ('payment_failed', 'cancelled')`
                ),
                pool.query(
                    `SELECT oi.product_name, SUM(oi.quantity)::int AS units, SUM(oi.line_total)::numeric(12,2) AS value
                     FROM order_items oi JOIN orders o ON o.id = oi.order_id
                     WHERE o.payment_status IN ('paid', 'simulated_success', 'demo_cash')
                       AND o.status NOT IN ('payment_failed', 'cancelled')
                     GROUP BY oi.product_name ORDER BY units DESC, value DESC LIMIT 5`
                ),
            ]);

        return res.json({
            success: true,
            stats: {
                totalProducts: prodCount.rows[0].total,
                totalCategories: catCount.rows[0].total,
                totalCustomers: custCount.rows[0].total,
                totalOrders: orderCount.rows[0].total,
                lowStockProducts: lowStockCount.rows[0].total,
                discountedProducts: discountedCount.rows[0].total,
                totalSales: Number(salesSummary.rows[0].all_time),
                dailySales: Number(salesSummary.rows[0].today),
                monthlySales: Number(salesSummary.rows[0].month),
            },
            recentUpdates: recentUpdates.rows,
            recentOrders: recentOrders.rows,
            lowStockList: lowStockList.rows,
            bestSelling: bestSelling.rows,
        });
    } catch (error) {
        console.error("Admin dashboard error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load dashboard metrics" });
    }
});

// Admin Review moderation
router.get("/admin/reviews", requireAdmin, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT r.id, r.product_id, r.rating, r.comment, r.is_hidden, r.created_at, r.updated_at,
                    p.name AS product_name, u.username AS author_username, u.full_name AS author_name
             FROM product_reviews r
             JOIN products p ON p.id = r.product_id
             JOIN app_users u ON u.id = r.user_id
             ORDER BY r.updated_at DESC
             LIMIT 100`
        );
        return res.json({ success: true, reviews: result.rows });
    } catch (error) {
        console.error("Admin reviews error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load reviews" });
    }
});

router.patch("/admin/reviews/:id", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid review ID" });
    }
    try {
        const isHidden = Boolean(req.body?.is_hidden);
        const result = await pool.query(
            "UPDATE product_reviews SET is_hidden = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
            [isHidden, id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Review not found" });
        }
        return res.json({ success: true, review: result.rows[0] });
    } catch (error) {
        console.error("Moderate review error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update review" });
    }
});

router.delete("/admin/reviews/:id", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid review ID" });
    }
    try {
        const result = await pool.query("DELETE FROM product_reviews WHERE id = $1 RETURNING id", [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Review not found" });
        }
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete review error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete review" });
    }
});

export default router;
