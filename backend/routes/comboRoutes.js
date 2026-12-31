import express from "express";
import pool from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";
import { getCartSummary } from "./shopRoutes.js";

const router = express.Router();

export async function fetchCombosWithDetails({ includeInactive = false, slugOrId = null } = {}) {
  const conditions = [];
  const values = [];

  if (!includeInactive) conditions.push("c.is_active = TRUE");
  if (slugOrId !== null) {
    if (/^\d+$/.test(String(slugOrId))) {
      values.push(parseInt(slugOrId, 10));
      conditions.push(`c.id = $${values.length}`);
    } else {
      values.push(String(slugOrId).trim().toLowerCase());
      conditions.push(`(LOWER(c.slug) = $${values.length} OR LOWER(c.name) LIKE '%' || $${values.length} || '%')`);
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const combosRes = await pool.query(
    `SELECT c.* FROM combos c ${where} ORDER BY c.id ASC`,
    values
  );

  if (combosRes.rows.length === 0) return [];

  const comboIds = combosRes.rows.map((c) => c.id);
  const totalCountRes = await pool.query(
    `SELECT ci.combo_id, COUNT(*)::int AS total_items
     FROM combo_items ci
     WHERE ci.combo_id = ANY($1::int[])
     GROUP BY ci.combo_id`,
    [comboIds]
  );
  const totalItemsByCombo = new Map(totalCountRes.rows.map((r) => [r.combo_id, r.total_items]));

  const itemsRes = await pool.query(
    `SELECT
       ci.id,
       ci.combo_id,
       ci.product_id,
       ci.quantity,
       ci.unit_label,
       p.name,
       p.category,
       p.brand,
       p.stock,
       COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
       (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available,
       m.image_url
     FROM combo_items ci
     JOIN products p ON p.id = ci.product_id
     ${ACTIVE_DEAL_JOIN}
     LEFT JOIN product_meta m ON m.product_id = p.id
     WHERE ci.combo_id = ANY($1::int[]) AND p.is_available = TRUE
     ORDER BY ci.id ASC`,
    [comboIds]
  );

  const byCombo = new Map();
  for (const row of itemsRes.rows) {
    if (!byCombo.has(row.combo_id)) byCombo.set(row.combo_id, []);
    byCombo.get(row.combo_id).push({
      id: row.id,
      product_id: row.product_id,
      name: row.name,
      category: row.category,
      brand: row.brand,
      quantity: Number(row.quantity),
      unit_label: row.unit_label,
      stock: Number(row.stock || 0),
      unit_price: Number(row.effective_price),
      line_total: Number((Number(row.effective_price) * Number(row.quantity)).toFixed(2)),
      is_available: Boolean(row.is_available) && Number(row.stock || 0) >= Number(row.quantity),
      image_url: row.image_url,
    });
  }

  return combosRes.rows.map((c) => {
    const items = byCombo.get(c.id) || [];
    const totalExpectedItems = totalItemsByCombo.get(c.id) || 0;
    const missingApprovedItems = totalExpectedItems > items.length;
    const originalTotal = Number(items.reduce((sum, it) => sum + it.line_total, 0).toFixed(2));
    const discountPct = Number(c.discount_percentage || 0);
    const comboTotal = Number((originalTotal * (1 - discountPct / 100)).toFixed(2));
    const savings = Number((originalTotal - comboTotal).toFixed(2));
    const unavailableItems = items.filter((it) => !it.is_available);

    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      image_url: c.image_url,
      discount_percentage: discountPct,
      is_active: Boolean(c.is_active),
      original_total: originalTotal,
      combo_total: comboTotal,
      savings,
      is_available: items.length > 0 && !missingApprovedItems && unavailableItems.length === 0,
      unavailable_items: unavailableItems.map((it) => it.name),
      items,
      updated_at: c.updated_at,
    };
  });
}

export async function addComboToUserCart(userId, comboId) {
  const combos = await fetchCombosWithDetails({ slugOrId: comboId });
  if (combos.length === 0) {
    return { error: "Combo not found or currently inactive.", status: 404 };
  }
  const combo = combos[0];
  if (!combo.is_available) {
    return {
      error: `${combo.name} is currently unavailable because these ingredients are out of stock: ${combo.unavailable_items.join(", ")}.`,
      status: 400,
    };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const item of combo.items) {
      const stockRes = await client.query(
        `SELECT p.stock, (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
         FROM products p
         LEFT JOIN product_meta m ON m.product_id = p.id
         WHERE p.id = $1 AND p.is_available = TRUE FOR UPDATE OF p`,
        [item.product_id]
      );
      if (stockRes.rows.length === 0 || !stockRes.rows[0].is_available) {
        await client.query("ROLLBACK");
        return { error: `${item.name} is currently unavailable.`, status: 400 };
      }
      const existing = await client.query(
        "SELECT quantity FROM cart_items WHERE user_id = $1 AND product_id = $2",
        [userId, item.product_id]
      );
      const nextQty = Number(existing.rows[0]?.quantity || 0) + Number(item.quantity);
      if (nextQty > Number(stockRes.rows[0].stock || 0)) {
        await client.query("ROLLBACK");
        return {
          error: `Insufficient stock for ${item.name}. Only ${stockRes.rows[0].stock} available.`,
          status: 400,
        };
      }
      await client.query(
        `INSERT INTO cart_items (user_id, product_id, quantity, added_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = $3`,
        [userId, item.product_id, nextQty]
      );
    }
    await client.query("COMMIT");
    const cart = await getCartSummary(userId);
    return { combo, cart };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// GET /api/combos — all active cooking combos with live pricing & stock
router.get("/combos", async (req, res) => {
  try {
    const combos = await fetchCombosWithDetails();
    return res.json({ success: true, combos });
  } catch (error) {
    console.error("List combos error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load cooking combos" });
  }
});

// GET /api/combos/:id — single combo detail
router.get("/combos/:id", async (req, res) => {
  try {
    const combos = await fetchCombosWithDetails({ slugOrId: req.params.id });
    if (combos.length === 0) {
      return res.status(404).json({ success: false, message: "Combo not found" });
    }
    return res.json({ success: true, combo: combos[0] });
  } catch (error) {
    console.error("Get combo error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load combo" });
  }
});

// POST /api/combos/:id/add-to-cart — add all ingredients of a combo to cart atomically
router.post("/combos/:id/add-to-cart", requireAuth, async (req, res) => {
  try {
    const result = await addComboToUserCart(req.user.id, req.params.id);
    if (result.error) {
      return res.status(result.status || 400).json({ success: false, message: result.error });
    }
    return res.json({ success: true, combo: result.combo, ...result.cart });
  } catch (error) {
    console.error("Add combo to cart error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to add combo to cart" });
  }
});

// PATCH /api/admin/combos/:id — admin update discount %, active status, description
router.patch("/admin/combos/:id", requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ success: false, message: "Invalid combo ID" });
  }
  try {
    const existing = await pool.query("SELECT * FROM combos WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Combo not found" });
    }
    const cur = existing.rows[0];
    const discountPct = req.body?.discount_percentage !== undefined
      ? Number(req.body.discount_percentage)
      : Number(cur.discount_percentage);
    if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 50) {
      return res.status(400).json({ success: false, message: "Combo discount must be between 0 and 50%" });
    }
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : cur.is_active;
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : cur.description;

    await pool.query(
      "UPDATE combos SET discount_percentage = $1, is_active = $2, description = $3, updated_at = NOW() WHERE id = $4",
      [discountPct, isActive, description, id]
    );
    const updated = await fetchCombosWithDetails({ includeInactive: true, slugOrId: id });
    return res.json({ success: true, combo: updated[0] });
  } catch (error) {
    console.error("Update combo error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update combo" });
  }
});

export default router;
