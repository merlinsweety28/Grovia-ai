import express from "express";
import pool from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";

const router = express.Router();

export async function getCartSummary(userId) {
    const res = await pool.query(
        `SELECT c.product_id, c.quantity, c.added_at,
                p.name, p.category,
                COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
                CASE WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS deal_original_price,
                COALESCE(ad.deal_discount_percentage, 0) AS discount_percentage,
                p.stock, p.brand,
                COALESCE(m.unit, 'piece') AS unit, m.image_url,
                COALESCE(m.is_available, TRUE) AS is_available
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
    try {
        const prodRes = await pool.query(
            `SELECT p.id, p.stock, COALESCE(m.is_available, TRUE) AS is_available
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE p.id = $1`,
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

        await pool.query(
            `INSERT INTO cart_items (user_id, product_id, quantity, added_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3`,
            [req.user.id, productId, newQty]
        );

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
            const prodRes = await pool.query("SELECT stock FROM products WHERE id = $1", [productId]);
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
                    COALESCE(m.is_available, TRUE) AS is_available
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
    const allowed = ["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"];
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
