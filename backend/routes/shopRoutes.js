import express from "express";
import pool from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";
import { resolvePredefinedPromotion } from "../utils/predefinedPromotions.js";

const router = express.Router();

export async function getCartSummary(userId) {
    const res = await pool.query(
        `SELECT c.product_id, c.quantity, c.added_at,
                p.name, p.category,
                CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW()
                     THEN c.promotion_discounted_price ELSE COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) END AS effective_price,
                CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW()
                     THEN c.promotion_original_price WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS deal_original_price,
                CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW()
                     THEN ROUND((c.promotion_original_price-c.promotion_discounted_price)/NULLIF(c.promotion_original_price,0)*100,2)
                     ELSE COALESCE(ad.deal_discount_percentage, 0) END AS discount_percentage,
                CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW() THEN c.promotion_code ELSE NULL END AS promotion_code,
                p.stock, p.brand,
                COALESCE(m.unit, 'piece') AS unit, m.image_url,
                (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
         FROM cart_items c
         JOIN products p ON p.id = c.product_id
         ${ACTIVE_DEAL_JOIN}
         LEFT JOIN product_meta m ON m.product_id = p.id
         WHERE c.user_id = $1
         ORDER BY c.added_at DESC`,
        [userId]
    );

    let subtotal = 0;
    let discountTotal = 0;

    const items = res.rows.map((row) => {
        const effective = Number(row.effective_price);
        const origPrice = row.deal_original_price !== null ? Number(row.deal_original_price) : null;
        const listPrice = origPrice !== null && origPrice > effective ? origPrice : effective;
        const discountPct = listPrice > effective && listPrice > 0
            ? Number(row.discount_percentage || (((listPrice - effective) / listPrice) * 100).toFixed(2))
            : 0;
        const qty = Number(row.quantity);
        const lineSubtotal = listPrice * qty;
        const lineTotal = effective * qty;
        subtotal += lineSubtotal;
        discountTotal += lineSubtotal - lineTotal;

        return {
            product_id: row.product_id,
            name: row.name,
            category: row.category,
            brand: row.brand,
            unit: row.unit,
            image_url: row.image_url,
            price: effective,
            original_price: listPrice > effective ? listPrice : null,
            discount_percentage: discountPct,
            discounted_price: listPrice > effective ? effective : null,
            effective_price: effective,
            stock: Number(row.stock || 0),
            is_available: row.is_available,
            quantity: qty,
            line_total: Number(lineTotal.toFixed(2)),
        };
    });

    return {
        items,
        subtotal: Number(subtotal.toFixed(2)),
        discount_total: Number(discountTotal.toFixed(2)),
        total: Number((subtotal - discountTotal).toFixed(2)),
        item_count: items.reduce((acc, i) => acc + i.quantity, 0),
    };
}

// Persistent customer wishlist backed by the existing product catalog.
router.get("/wishlist", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT p.id, p.name, p.category, p.brand, p.stock, p.description,
                    COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS price,
                    CASE WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS original_price,
                    COALESCE(m.unit, 'piece') AS unit, m.image_url, w.created_at
             FROM wishlist_items w JOIN products p ON p.id = w.product_id
             ${ACTIVE_DEAL_JOIN}
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE w.user_id = $1 AND p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE
             ORDER BY w.created_at DESC`, [req.user.id]
        );
        return res.json({ success: true, products: result.rows });
    } catch (error) {
        console.error("Wishlist load error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load wishlist" });
    }
});

router.post("/wishlist/:productId", requireAuth, async (req, res) => {
    const productId = parseInt(req.params.productId, 10);
    if (!Number.isInteger(productId) || productId <= 0) return res.status(400).json({ success: false, message: "Invalid product ID" });
    try {
        const result = await pool.query(
            `INSERT INTO wishlist_items (user_id, product_id) SELECT $1, p.id FROM products p
             WHERE p.id = $2 AND p.is_available = TRUE AND COALESCE((SELECT is_available FROM product_meta WHERE product_id = p.id), TRUE)
             ON CONFLICT (user_id, product_id) DO NOTHING RETURNING product_id`, [req.user.id, productId]
        );
        if (result.rowCount === 0) {
            const exists = await pool.query("SELECT id FROM products WHERE id = $1 AND is_available = TRUE", [productId]);
            if (!exists.rowCount) return res.status(404).json({ success: false, message: "Product not found" });
        }
        return res.status(201).json({ success: true, product_id: productId });
    } catch (error) {
        console.error("Wishlist add error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to save favourite" });
    }
});

router.delete("/wishlist/:productId", requireAuth, async (req, res) => {
    const productId = parseInt(req.params.productId, 10);
    try {
        await pool.query("DELETE FROM wishlist_items WHERE user_id = $1 AND product_id = $2", [req.user.id, productId]);
        return res.json({ success: true });
    } catch (error) {
        console.error("Wishlist remove error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to remove favourite" });
    }
});

router.post("/orders/:id/reorder", requireAuth, async (req, res) => {
    const orderId = parseInt(req.params.id, 10);
    if (!Number.isInteger(orderId) || orderId <= 0) return res.status(400).json({ success: false, message: "Invalid order ID" });
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const order = await client.query("SELECT id FROM orders WHERE id = $1 AND user_id = $2", [orderId, req.user.id]);
        if (!order.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ success: false, message: "Order not found" }); }
        const items = await client.query(
            `SELECT oi.product_id, oi.quantity, p.stock, (COALESCE(p.is_available, FALSE) = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
             FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
             LEFT JOIN product_meta m ON m.product_id = p.id WHERE oi.order_id = $1`, [orderId]
        );
        const added = [];
        const unavailable = [];
        for (const item of items.rows) {
            if (!item.product_id || !item.is_available || Number(item.stock) <= 0) { unavailable.push(item.product_id); continue; }
            const quantity = Math.min(Number(item.quantity), Number(item.stock));
            await client.query(
                `INSERT INTO cart_items (user_id, product_id, quantity) VALUES ($1, $2, $3)
                 ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, $4)`,
                [req.user.id, item.product_id, quantity, Number(item.stock)]
            );
            added.push(item.product_id);
        }
        await client.query("COMMIT");
        return res.json({ success: true, added_count: added.length, unavailable_count: unavailable.length, cart: await getCartSummary(req.user.id) });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Reorder error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to reorder these products" });
    } finally { client.release(); }
});

// Cart endpoints
router.get("/cart", requireAuth, async (req, res) => {
    try {
        const summary = await getCartSummary(req.user.id);
        return res.json({ success: true, ...summary });
    } catch (error) {
        console.error("Get cart error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load shopping cart" });
    }
});

router.post("/cart", requireAuth, async (req, res) => {
    const productId = parseInt(req.body?.product_id, 10);
    const quantity = Math.max(1, parseInt(req.body?.quantity, 10) || 1);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ success: false, message: "Valid product_id is required" });
    }
    const promotionCode = req.body?.promotion_code ? String(req.body.promotion_code).trim() : "";
    const promotion = promotionCode ? resolvePredefinedPromotion(promotionCode, productId) : null;
    if (promotionCode && !promotion) {
        return res.status(400).json({ success: false, message: "This promotion is invalid or has expired. Refresh Active Deals and try again." });
    }
    try {
        const prodRes = await pool.query(
            `SELECT p.id, p.stock, (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE p.id = $1 AND p.is_available = TRUE`,
            [productId]
        );
        if (prodRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Product not found" });
        }
        const prod = prodRes.rows[0];
        if (!prod.is_available || Number(prod.stock || 0) <= 0) {
            return res.status(400).json({ success: false, message: "Product is currently out of stock" });
        }

        const existing = await pool.query(
            "SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2",
            [req.user.id, productId]
        );
        const newQty = (existing.rows[0]?.quantity || 0) + quantity;
        if (newQty > Number(prod.stock)) {
            return res.status(400).json({ success: false, message: `Only ${prod.stock} units available in stock` });
        }

        if (promotion) {
            await pool.query(
                `INSERT INTO cart_items (user_id, product_id, quantity, added_at, promotion_code,
                                         promotion_original_price, promotion_discounted_price, promotion_expires_at)
                 VALUES ($1, $2, $3, NOW(), $4, $5, $6, $7)
                 ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3,
                   promotion_code = $4, promotion_original_price = $5,
                   promotion_discounted_price = $6, promotion_expires_at = $7`,
                [req.user.id, productId, newQty, promotionCode, promotion.originalPrice, promotion.discountedPrice, promotion.expiresAt]
            );
        } else {
            await pool.query(
                `INSERT INTO cart_items (user_id, product_id, quantity, added_at)
                 VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3`,
                [req.user.id, productId, newQty]
            );
        }

        const summary = await getCartSummary(req.user.id);
        return res.json({ success: true, ...summary });
    } catch (error) {
        console.error("Add to cart error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to add item to cart" });
    }
});

router.patch("/cart/:productId", requireAuth, async (req, res) => {
    const productId = parseInt(req.params.productId, 10);
    const quantity = parseInt(req.body?.quantity, 10);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ success: false, message: "Invalid product ID" });
    }
    try {
        if (!Number.isInteger(quantity) || quantity <= 0) {
            await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [req.user.id, productId]);
        } else {
            const prodRes = await pool.query("SELECT stock FROM products WHERE id = $1 AND is_available = TRUE", [productId]);
            if (prodRes.rows.length === 0) {
                return res.status(404).json({ success: false, message: "Product not found" });
            }
            const stock = Number(prodRes.rows[0].stock || 0);
            if (quantity > stock) {
                return res.status(400).json({ success: false, message: `Only ${stock} units available in stock` });
            }
            await pool.query(
                "UPDATE cart_items SET quantity = $1 WHERE user_id = $2 AND product_id = $3",
                [quantity, req.user.id, productId]
            );
        }
        const summary = await getCartSummary(req.user.id);
        return res.json({ success: true, ...summary });
    } catch (error) {
        console.error("Update cart error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update cart" });
    }
});

router.delete("/cart/:productId", requireAuth, async (req, res) => {
    const productId = parseInt(req.params.productId, 10);
    try {
        await pool.query("DELETE FROM cart_items WHERE user_id = $1 AND product_id = $2", [req.user.id, productId]);
        const summary = await getCartSummary(req.user.id);
        return res.json({ success: true, ...summary });
    } catch (error) {
        console.error("Remove cart item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to remove item" });
    }
});

router.delete("/cart", requireAuth, async (req, res) => {
    try {
        await pool.query("DELETE FROM cart_items WHERE user_id = $1", [req.user.id]);
        return res.json({ success: true, items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 });
    } catch (error) {
        console.error("Clear cart error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to clear cart" });
    }
});

// Place order (transactional stock validation & update)
router.post("/orders", requireAuth, async (req, res) => {
    const shippingAddress = String(req.body?.shipping_address || "").trim();
    const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 500) : null;
    const paymentMethod = req.body?.payment_method === "demo_upi" ? "demo_upi" : "pay_on_delivery_demo";

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const cartRes = await client.query(
            `SELECT c.product_id, c.quantity, p.name,
                    COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
                    CASE WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS deal_original_price,
                    p.stock,
                    (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
             FROM cart_items c
             JOIN products p ON p.id = c.product_id
             ${ACTIVE_DEAL_JOIN}
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE c.user_id = $1
             FOR UPDATE OF p`,
            [req.user.id]
        );

        if (cartRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(400).json({ success: false, message: "Your cart is empty" });
        }

        let subtotal = 0;
        let discountTotal = 0;
        const prepared = [];

        for (const row of cartRes.rows) {
            const stock = Number(row.stock || 0);
            const qty = Number(row.quantity);
            if (!row.is_available) {
                await client.query("ROLLBACK");
                return res.status(400).json({ success: false, message: `${row.name} is no longer available` });
            }
            if (qty > stock) {
                await client.query("ROLLBACK");
                return res.status(400).json({
                    success: false,
                    message: `Insufficient stock for ${row.name}. Available: ${stock}`,
                });
            }
            const effective = Number(row.effective_price);
            const origPrice = row.deal_original_price !== null ? Number(row.deal_original_price) : null;
            const listPrice = origPrice !== null && origPrice > effective ? origPrice : effective;
            const lineSubtotal = listPrice * qty;
            const lineTotal = effective * qty;
            subtotal += lineSubtotal;
            discountTotal += lineSubtotal - lineTotal;

            prepared.push({
                product_id: row.product_id,
                product_name: row.name,
                unit_price: listPrice,
                discounted_unit_price: listPrice > effective ? effective : null,
                quantity: qty,
                line_total: Number(lineTotal.toFixed(2)),
            });
        }

        const total = Number((subtotal - discountTotal).toFixed(2));
        const orderRes = await client.query(
            `INSERT INTO orders (user_id, subtotal, discount_total, total, status, shipping_address, payment_method, payment_status, notes)
             VALUES ($1, $2, $3, $4, 'placed', $5, $6, 'unpaid_demo', $7)
             RETURNING *`,
            [req.user.id, Number(subtotal.toFixed(2)), Number(discountTotal.toFixed(2)), total, shippingAddress || null, paymentMethod, notes]
        );
        const order = orderRes.rows[0];

        for (const item of prepared) {
            await client.query(
                `INSERT INTO order_items (order_id, product_id, product_name, unit_price, discounted_unit_price, quantity, line_total)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [order.id, item.product_id, item.product_name, item.unit_price, item.discounted_unit_price, item.quantity, item.line_total]
            );
            await client.query("UPDATE products SET stock = stock - $1 WHERE id = $2", [item.quantity, item.product_id]);
        }

        await client.query("DELETE FROM cart_items WHERE user_id = $1", [req.user.id]);
        await client.query("COMMIT");

        return res.status(201).json({ success: true, order: { ...order, items: prepared } });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Place order error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to place order" });
    } finally {
        client.release();
    }
});

// Customer's order history (includes payment status & invoice metadata when paid)
router.get("/orders", requireAuth, async (req, res) => {
    try {
        const ordersRes = await pool.query(
            `SELECT o.*,
                    p.status AS pay_status, p.provider AS pay_provider, p.provider_payment_id, p.failure_reason, p.verified_at,
                    inv.invoice_number, inv.issued_at AS invoice_issued_at
             FROM orders o
             LEFT JOIN payments p ON p.order_id = o.id
             LEFT JOIN invoices inv ON inv.order_id = o.id
             WHERE o.user_id = $1
             ORDER BY o.created_at DESC
             LIMIT 50`,
            [req.user.id]
        );
        const orders = [];
        for (const ord of ordersRes.rows) {
            const itemsRes = await pool.query(
                "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
                [ord.id]
            );
            orders.push({ ...ord, items: itemsRes.rows });
        }
        return res.json({ success: true, orders });
    } catch (error) {
        console.error("Get orders error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load order history" });
    }
});

// Admin orders management
router.get("/admin/orders", requireAdmin, async (req, res) => {
    try {
        const ordersRes = await pool.query(
            `SELECT o.*, u.username, u.full_name AS customer_name, u.email
             FROM orders o
             JOIN app_users u ON u.id = o.user_id
             ORDER BY o.created_at DESC
             LIMIT 100`
        );
        const orders = [];
        for (const ord of ordersRes.rows) {
            const itemsRes = await pool.query(
                "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
                [ord.id]
            );
            orders.push({ ...ord, items: itemsRes.rows });
        }
        return res.json({ success: true, orders });
    } catch (error) {
        console.error("Admin orders error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load orders" });
    }
});

router.patch("/admin/orders/:id", requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const status = String(req.body?.status || "").trim();
    const allowed = ["placed", "confirmed", "packed", "ready_for_pickup", "out_for_delivery", "shipped", "delivered", "completed", "cancelled"];
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ success: false, message: "Invalid order ID" });
    }
    if (!allowed.includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid order status" });
    }
    try {
        const result = await pool.query(
            "UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
            [status, id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Order not found" });
        }
        return res.json({ success: true, order: result.rows[0] });
    } catch (error) {
        console.error("Update order status error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update order status" });
    }
});

export default router;
