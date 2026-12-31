import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";

const router = express.Router();

// ==========================================
// SMART SHOPPING LISTS
// ==========================================
router.get("/shopping-lists", requireAuth, async (req, res) => {
    try {
        const listsRes = await pool.query(
            "SELECT * FROM shopping_lists WHERE user_id = $1 ORDER BY updated_at DESC",
            [req.user.id]
        );
        const lists = [];
        for (const list of listsRes.rows) {
            const itemsRes = await pool.query(
                `SELECT i.*, p.price AS live_price, p.stock AS live_stock, m.discounted_price
                 FROM shopping_list_items i
                 LEFT JOIN products p ON p.id = i.product_id
                 LEFT JOIN product_meta m ON m.product_id = i.product_id
                 WHERE i.list_id = $1
                 ORDER BY i.is_purchased ASC, i.created_at ASC`,
                [list.id]
            );
            lists.push({ ...list, items: itemsRes.rows });
        }
        return res.json({ success: true, lists });
    } catch (error) {
        console.error("Get shopping lists error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load shopping lists" });
    }
});

router.post("/shopping-lists", requireAuth, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ success: false, message: "List name is required" });
    try {
        const result = await pool.query(
            "INSERT INTO shopping_lists (user_id, name) VALUES ($1, $2) RETURNING *",
            [req.user.id, name.slice(0, 150)]
        );
        return res.status(201).json({ success: true, list: { ...result.rows[0], items: [] } });
    } catch (error) {
        console.error("Create shopping list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to create shopping list" });
    }
});

router.delete("/shopping-lists/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid list ID" });
    try {
        const result = await pool.query(
            "DELETE FROM shopping_lists WHERE id = $1 AND user_id = $2 RETURNING id",
            [id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Shopping list not found" });
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete shopping list error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete shopping list" });
    }
});

router.post("/shopping-lists/:id/items", requireAuth, async (req, res) => {
    const listId = parseInt(req.params.id, 10);
    const name = String(req.body?.name || "").trim();
    const quantity = Number(req.body?.quantity ?? 1);
    const unit = req.body?.unit ? String(req.body.unit).trim() : "piece";
    const productId = req.body?.product_id ? parseInt(req.body.product_id, 10) : null;
    const estimatedPrice =
        req.body?.estimated_price !== undefined && req.body?.estimated_price !== "" && req.body?.estimated_price !== null
            ? Number(req.body.estimated_price)
            : null;

    if (!name) return res.status(400).json({ success: false, message: "Item name is required" });
    if (!Number.isFinite(quantity) || quantity <= 0) return res.status(400).json({ success: false, message: "Quantity must be greater than 0" });

    try {
        const own = await pool.query("SELECT id FROM shopping_lists WHERE id = $1 AND user_id = $2", [listId, req.user.id]);
        if (own.rows.length === 0) return res.status(404).json({ success: false, message: "Shopping list not found" });

        let resolvedPrice = estimatedPrice;
        if (resolvedPrice === null && productId) {
            const pRes = await pool.query(
                "SELECT COALESCE(m.discounted_price, p.price) AS price FROM products p LEFT JOIN product_meta m ON m.product_id = p.id WHERE p.id = $1 AND p.is_available = TRUE",
                [productId]
            );
            if (pRes.rows[0]) resolvedPrice = Number(pRes.rows[0].price);
        } else if (resolvedPrice === null) {
            const matchRes = await pool.query(
                "SELECT COALESCE(m.discounted_price, p.price) AS price FROM products p LEFT JOIN product_meta m ON m.product_id = p.id WHERE p.is_available = TRUE AND p.name ILIKE $1 ORDER BY p.price ASC LIMIT 1",
                [`%${name}%`]
            );
            if (matchRes.rows[0]) resolvedPrice = Number(matchRes.rows[0].price);
        }

        const itemRes = await pool.query(
            `INSERT INTO shopping_list_items (list_id, product_id, name, quantity, unit, estimated_price)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [listId, productId, name.slice(0, 255), quantity, unit, resolvedPrice]
        );
        await pool.query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = $1", [listId]);
        return res.status(201).json({ success: true, item: itemRes.rows[0] });
    } catch (error) {
        console.error("Add list item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to add item to list" });
    }
});

router.patch("/shopping-lists/:id/items/:itemId", requireAuth, async (req, res) => {
    const listId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    try {
        const own = await pool.query(
            `SELECT i.* FROM shopping_list_items i
             JOIN shopping_lists l ON l.id = i.list_id
             WHERE i.id = $1 AND i.list_id = $2 AND l.user_id = $3`,
            [itemId, listId, req.user.id]
        );
        if (own.rows.length === 0) return res.status(404).json({ success: false, message: "Item not found" });
        const cur = own.rows[0];

        const quantity = req.body?.quantity !== undefined ? Number(req.body.quantity) : Number(cur.quantity);
        const isPurchased = req.body?.is_purchased !== undefined ? Boolean(req.body.is_purchased) : cur.is_purchased;
        const unit = req.body?.unit !== undefined ? String(req.body.unit).trim() : cur.unit;

        if (!Number.isFinite(quantity) || quantity <= 0) {
            return res.status(400).json({ success: false, message: "Quantity must be greater than 0" });
        }

        const updated = await pool.query(
            "UPDATE shopping_list_items SET quantity = $1, is_purchased = $2, unit = $3 WHERE id = $4 RETURNING *",
            [quantity, isPurchased, unit, itemId]
        );
        await pool.query("UPDATE shopping_lists SET updated_at = NOW() WHERE id = $1", [listId]);
        return res.json({ success: true, item: updated.rows[0] });
    } catch (error) {
        console.error("Update list item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update list item" });
    }
});

router.delete("/shopping-lists/:id/items/:itemId", requireAuth, async (req, res) => {
    const listId = parseInt(req.params.id, 10);
    const itemId = parseInt(req.params.itemId, 10);
    try {
        const own = await pool.query(
            `DELETE FROM shopping_list_items i
             USING shopping_lists l
             WHERE i.list_id = l.id AND i.id = $1 AND i.list_id = $2 AND l.user_id = $3
             RETURNING i.id`,
            [itemId, listId, req.user.id]
        );
        if (own.rows.length === 0) return res.status(404).json({ success: false, message: "Item not found" });
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete list item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete list item" });
    }
});

// ==========================================
// SMART BUDGET
// ==========================================
router.get("/budget", requireAuth, async (req, res) => {
    try {
        let budgetRes = await pool.query("SELECT * FROM budgets WHERE user_id = $1", [req.user.id]);
        if (budgetRes.rows.length === 0) {
            budgetRes = await pool.query(
                "INSERT INTO budgets (user_id, monthly_budget, currency) VALUES ($1, 2000, 'INR') RETURNING *",
                [req.user.id]
            );
        }
        const budget = budgetRes.rows[0];

        const [listSpendRes, cartSpendRes, ordersSpendRes] = await Promise.all([
            pool.query(
                `SELECT COALESCE(SUM(i.quantity * COALESCE(m.discounted_price, p.price, i.estimated_price, 0)), 0)::numeric(12,2) AS total
                 FROM shopping_list_items i
                 JOIN shopping_lists l ON l.id = i.list_id
                 LEFT JOIN products p ON p.id = i.product_id
                 LEFT JOIN product_meta m ON m.product_id = i.product_id
                 WHERE l.user_id = $1 AND i.is_purchased = FALSE`,
                [req.user.id]
            ),
            pool.query(
                `SELECT COALESCE(SUM(c.quantity * COALESCE(m.discounted_price, p.price)), 0)::numeric(12,2) AS total
                 FROM cart_items c
                 JOIN products p ON p.id = c.product_id
                 LEFT JOIN product_meta m ON m.product_id = c.product_id
                 WHERE c.user_id = $1`,
                [req.user.id]
            ),
            pool.query(
                `SELECT COALESCE(SUM(total), 0)::numeric(12,2) AS total
                 FROM orders
                 WHERE user_id = $1 AND created_at >= DATE_TRUNC('month', NOW()) AND status <> 'cancelled'`,
                [req.user.id]
            ),
        ]);

        const monthlyBudget = Number(budget.monthly_budget);
        const estimatedListSpend = Number(listSpendRes.rows[0].total);
        const cartSpend = Number(cartSpendRes.rows[0].total);
        const ordersThisMonth = Number(ordersSpendRes.rows[0].total);
        const totalPlanned = estimatedListSpend + cartSpend + ordersThisMonth;
        const remaining = Math.max(0, monthlyBudget - totalPlanned);
        const suggestionCap = remaining > 0 ? Math.min(remaining, Math.max(50, monthlyBudget * 0.25)) : Math.max(50, monthlyBudget * 0.1);

        const affordableRes = await pool.query(
            `SELECT p.id, p.name, p.category, p.brand, p.price, p.original_price, COALESCE(p.discount_percentage, 0) AS discount_percentage, p.stock,
                    m.discounted_price, COALESCE(m.unit, 'piece') AS unit, m.image_url
             FROM products p
             LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE p.is_available = TRUE
               AND COALESCE(m.is_available, TRUE) = TRUE
               AND COALESCE(p.stock, 0) > 0
               AND COALESCE(m.discounted_price, p.price) <= $1
             ORDER BY COALESCE(m.discounted_price, p.price) ASC, p.id ASC
             LIMIT 10`,
            [suggestionCap]
        );

        let suggestedTotal = 0;
        const suggestedList = [];
        for (const product of affordableRes.rows) {
            const price = Number(product.discounted_price ?? product.price ?? 0);
            if (price > 0 && suggestedTotal + price <= suggestionCap) {
                suggestedList.push({ ...product, suggested_quantity: 1, estimated_line_total: Number(price.toFixed(2)) });
                suggestedTotal += price;
            }
        }

        return res.json({
            success: true,
            budget: {
                monthly_budget: monthlyBudget,
                currency: budget.currency,
                estimated_list_spend: Number(estimatedListSpend.toFixed(2)),
                cart_spend: Number(cartSpend.toFixed(2)),
                orders_this_month: Number(ordersThisMonth.toFixed(2)),
                total_committed: Number(totalPlanned.toFixed(2)),
                remaining: Number((monthlyBudget - totalPlanned).toFixed(2)),
            },
            suggestions: affordableRes.rows,
            suggested_list: suggestedList,
            suggested_total: Number(suggestedTotal.toFixed(2)),
            suggested_within_remaining_budget: suggestedTotal <= Math.max(0, remaining),
        });
    } catch (error) {
        console.error("Get budget error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load budget planner" });
    }
});

router.post("/budget/add-suggestions", requireAuth, async (req, res) => {
    const itemIds = Array.isArray(req.body?.product_ids) ? [...new Set(req.body.product_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))] : [];
    if (!itemIds.length) return res.status(400).json({ success: false, message: "Select at least one suggested product." });
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [req.user.id]);
        const budgetRow = await client.query("SELECT monthly_budget FROM budgets WHERE user_id = $1", [req.user.id]);
        const monthlyBudget = Number(budgetRow.rows[0]?.monthly_budget ?? 2000);
        const commitment = await client.query(
            `SELECT
               (SELECT COALESCE(SUM(i.quantity * COALESCE(m.discounted_price,p.price,i.estimated_price,0)),0)
                FROM shopping_list_items i JOIN shopping_lists l ON l.id=i.list_id
                LEFT JOIN products p ON p.id=i.product_id LEFT JOIN product_meta m ON m.product_id=i.product_id
                WHERE l.user_id=$1 AND i.is_purchased=FALSE) AS list_spend,
               (SELECT COALESCE(SUM(c.quantity * COALESCE(m.discounted_price,p.price)),0)
                FROM cart_items c JOIN products p ON p.id=c.product_id LEFT JOIN product_meta m ON m.product_id=c.product_id
                WHERE c.user_id=$1) AS cart_spend,
               (SELECT COALESCE(SUM(total),0) FROM orders WHERE user_id=$1
                AND created_at>=date_trunc('month',NOW()) AND status<>'cancelled') AS order_spend`, [req.user.id]
        );
        const committed = Object.values(commitment.rows[0]).reduce((sum, value) => sum + Number(value || 0), 0);
        const budgetCap = Math.max(0, monthlyBudget - committed);
        const rows = await client.query(
            `SELECT p.id, p.stock, COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS price,
                    (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
             FROM products p ${ACTIVE_DEAL_JOIN} LEFT JOIN product_meta m ON m.product_id = p.id
             WHERE p.id = ANY($1::int[]) FOR UPDATE OF p`, [itemIds]
        );
        if (rows.rowCount !== itemIds.length || rows.rows.some((p) => !p.is_available || Number(p.stock) < 1)) {
            await client.query("ROLLBACK");
            return res.status(409).json({ success: false, message: "Some suggested products are no longer available. Refresh the planner and retry." });
        }
        const estimatedTotal = rows.rows.reduce((sum, p) => sum + Number(p.price), 0);
        if (estimatedTotal > budgetCap) {
            await client.query("ROLLBACK");
            return res.status(409).json({ success: false, message: `Current prices total ${estimatedTotal.toFixed(2)}, above your current remaining budget ${budgetCap.toFixed(2)}. Refresh your plan.` });
        }
        for (const item of rows.rows) {
            await client.query(
                `INSERT INTO cart_items (user_id, product_id, quantity) VALUES ($1, $2, 1)
                 ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = LEAST(cart_items.quantity + 1, $3)`,
                [req.user.id, item.id, item.stock]
            );
        }
        await client.query("COMMIT");
        return res.json({ success: true, estimated_total: Number(estimatedTotal.toFixed(2)) });
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Add budget suggestions error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to add the suggested list to your cart." });
    } finally { client.release(); }
});

router.put("/budget", requireAuth, async (req, res) => {
    const monthlyBudget = Number(req.body?.monthly_budget);
    if (!Number.isFinite(monthlyBudget) || monthlyBudget < 0) {
        return res.status(400).json({ success: false, message: "Please provide a valid non-negative budget" });
    }
    try {
        const result = await pool.query(
            `INSERT INTO budgets (user_id, monthly_budget, currency, updated_at)
             VALUES ($1, $2, 'INR', NOW())
             ON CONFLICT (user_id) DO UPDATE SET monthly_budget = EXCLUDED.monthly_budget, updated_at = NOW()
             RETURNING *`,
            [req.user.id, monthlyBudget]
        );
        return res.json({ success: true, budget: result.rows[0] });
    } catch (error) {
        console.error("Update budget error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update budget" });
    }
});

// ==========================================
// PANTRY MANAGEMENT
// ==========================================
router.get("/pantry", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM pantry_items
             WHERE user_id = $1
             ORDER BY expiry_date ASC NULLS LAST, updated_at DESC`,
            [req.user.id]
        );
        const now = new Date();
        const items = result.rows.map((item) => {
            const isLowStock = Number(item.quantity) <= Number(item.low_stock_threshold);
            let daysToExpiry = null;
            if (item.expiry_date) {
                const exp = new Date(item.expiry_date);
                daysToExpiry = Math.ceil((exp - now) / (1000 * 60 * 60 * 24));
            }
            return {
                ...item,
                is_low_stock: isLowStock,
                days_to_expiry: daysToExpiry,
                is_expiring_soon: daysToExpiry !== null && daysToExpiry <= 7,
            };
        });
        return res.json({ success: true, items });
    } catch (error) {
        console.error("Get pantry error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load pantry items" });
    }
});

router.post("/pantry", requireAuth, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const category = req.body?.category ? String(req.body.category).trim() : null;
    const quantity = Number(req.body?.quantity ?? 1);
    const unit = req.body?.unit ? String(req.body.unit).trim() : "piece";
    const threshold = Number(req.body?.low_stock_threshold ?? 1);
    const expiryDate = req.body?.expiry_date ? String(req.body.expiry_date).trim() : null;

    if (!name) return res.status(400).json({ success: false, message: "Item name is required" });
    if (!Number.isFinite(quantity) || quantity < 0) return res.status(400).json({ success: false, message: "Quantity must be 0 or more" });

    try {
        const result = await pool.query(
            `INSERT INTO pantry_items (user_id, name, category, quantity, unit, low_stock_threshold, expiry_date, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
             RETURNING *`,
            [req.user.id, name.slice(0, 255), category, quantity, unit, Number.isFinite(threshold) ? threshold : 1, expiryDate || null]
        );
        return res.status(201).json({ success: true, item: result.rows[0] });
    } catch (error) {
        console.error("Add pantry item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to add pantry item" });
    }
});

router.patch("/pantry/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid item ID" });
    try {
        const own = await pool.query("SELECT * FROM pantry_items WHERE id = $1 AND user_id = $2", [id, req.user.id]);
        if (own.rows.length === 0) return res.status(404).json({ success: false, message: "Pantry item not found" });
        const cur = own.rows[0];

        const quantity = req.body?.quantity !== undefined ? Number(req.body.quantity) : Number(cur.quantity);
        const threshold = req.body?.low_stock_threshold !== undefined ? Number(req.body.low_stock_threshold) : Number(cur.low_stock_threshold);
        const expiryDate = req.body?.expiry_date !== undefined ? (req.body.expiry_date || null) : cur.expiry_date;

        if (!Number.isFinite(quantity) || quantity < 0) return res.status(400).json({ success: false, message: "Quantity must be 0 or more" });

        const result = await pool.query(
            `UPDATE pantry_items
             SET quantity = $1, low_stock_threshold = $2, expiry_date = $3, updated_at = NOW()
             WHERE id = $4 AND user_id = $5
             RETURNING *`,
            [quantity, Number.isFinite(threshold) ? threshold : 1, expiryDate, id, req.user.id]
        );
        return res.json({ success: true, item: result.rows[0] });
    } catch (error) {
        console.error("Update pantry item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update pantry item" });
    }
});

router.delete("/pantry/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid item ID" });
    try {
        const result = await pool.query(
            "DELETE FROM pantry_items WHERE id = $1 AND user_id = $2 RETURNING id",
            [id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Pantry item not found" });
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete pantry item error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete pantry item" });
    }
});

export default router;
