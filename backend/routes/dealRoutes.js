import express from "express";
import pool from "../db.js";
import { requireAdmin } from "../middleware/auth.js";
import { STORE_CATEGORIES } from "../utils/storeCategories.js";

const router = express.Router();

export const DEAL_TYPES = ["hot_deal", "flash_sale", "bestseller", "limited_time"];

export const ACTIVE_DEAL_JOIN = `
  LEFT JOIN LATERAL (
    SELECT
      d.id AS deal_id,
      d.deal_type,
      d.original_price AS deal_original_price,
      d.discount_percentage AS deal_discount_percentage,
      d.discounted_price AS deal_discounted_price,
      d.start_date AS deal_start_date,
      d.expiry_date AS deal_expiry_date,
      d.created_at AS deal_created_at,
      d.is_active AS deal_is_active
    FROM product_deals d
    WHERE d.product_id = p.id
      AND d.is_active = TRUE
      AND d.start_date <= NOW()
      AND d.expiry_date > NOW()
    ORDER BY d.discount_percentage DESC, d.updated_at DESC, d.id DESC
    LIMIT 1
  ) ad ON TRUE
`;

function computeDealPricing({ originalPrice, discountPercentage, discountedPrice }) {
  const orig = Number(originalPrice);
  if (!Number.isFinite(orig) || orig <= 0) {
    return { error: "Product has an invalid original price." };
  }

  let pct = discountPercentage !== undefined && discountPercentage !== null && discountPercentage !== ""
    ? Number(discountPercentage)
    : null;
  let sell = discountedPrice !== undefined && discountedPrice !== null && discountedPrice !== ""
    ? Number(discountedPrice)
    : null;

  if (pct !== null && Number.isFinite(pct)) {
    if (pct <= 0 || pct > 95) {
      return { error: "Discount percentage must be between 1 and 95." };
    }
    pct = Math.round(pct * 100) / 100;
    sell = Math.round(orig * (1 - pct / 100) * 100) / 100;
  } else if (sell !== null && Number.isFinite(sell)) {
    if (sell < 0 || sell >= orig) {
      return { error: "Discounted price must be non-negative and less than the original price." };
    }
    sell = Math.round(sell * 100) / 100;
    pct = Math.round(((orig - sell) / orig) * 10000) / 100;
  } else {
    return { error: "Provide either discount_percentage or discounted_price." };
  }

  return {
    original_price: Math.round(orig * 100) / 100,
    discount_percentage: pct,
    discounted_price: sell,
  };
}

// GET /api/store-categories — live product counts from Neon PostgreSQL
router.get("/store-categories", async (req, res) => {
  try {
    const sqlParts = STORE_CATEGORIES.filter((c) => !c.isComboLink).map(
      (c) => `COUNT(*) FILTER (WHERE ${c.sql})::int AS "${c.key}"`
    );
    const result = await pool.query(
      `SELECT ${sqlParts.join(", ")} FROM products p WHERE p.is_available = TRUE`
    );
    const row = result.rows[0] || {};
    const categories = STORE_CATEGORIES.map((c) => ({
      key: c.key,
      label: c.label,
      count: c.isComboLink ? c.staticCount : Number(row[c.key] ?? 0),
      isComboLink: Boolean(c.isComboLink),
    }));
    return res.json({ success: true, categories });
  } catch (error) {
    console.error("Store categories error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load store categories" });
  }
});

// GET /api/admin/deals — list all deals with live status
router.get("/admin/deals", requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         d.id,
         d.product_id,
         d.deal_type,
         d.original_price,
         d.discount_percentage,
         d.discounted_price,
         d.start_date,
         d.expiry_date,
         d.is_active,
         d.created_at,
         d.updated_at,
         p.name AS product_name,
         p.category AS product_category,
         p.brand AS product_brand,
         p.stock AS product_stock,
         m.image_url,
         CASE
           WHEN d.is_active = FALSE THEN 'inactive'
           WHEN d.expiry_date <= NOW() THEN 'expired'
           WHEN d.start_date > NOW() THEN 'scheduled'
           ELSE 'active'
         END AS deal_status
       FROM product_deals d
       JOIN products p ON p.id = d.product_id
       LEFT JOIN product_meta m ON m.product_id = p.id
       ORDER BY d.updated_at DESC, d.id DESC
       LIMIT 200`
    );
    return res.json({ success: true, deals: result.rows });
  } catch (error) {
    console.error("Admin list deals error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load deals" });
  }
});

// POST /api/admin/deals — create an explicit promotional deal for a product
router.post("/admin/deals", requireAdmin, async (req, res) => {
  try {
    const productId = parseInt(req.body?.product_id, 10);
    const dealType = DEAL_TYPES.includes(req.body?.deal_type) ? req.body.deal_type : "hot_deal";
    const startDate = req.body?.start_date ? new Date(req.body.start_date) : new Date();
    const expiryDate = req.body?.expiry_date ? new Date(req.body.expiry_date) : null;
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : true;

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ success: false, message: "Valid product_id is required" });
    }
    if (!expiryDate || Number.isNaN(expiryDate.getTime())) {
      return res.status(400).json({ success: false, message: "Valid expiry_date is required" });
    }
    if (Number.isNaN(startDate.getTime()) || expiryDate <= startDate) {
      return res.status(400).json({ success: false, message: "Expiry date must be after start date" });
    }

    const prodRes = await pool.query(
      "SELECT id, name, COALESCE(original_price, price) AS base_original_price FROM products WHERE id = $1 AND is_available = TRUE",
      [productId]
    );
    if (prodRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const baseOrig = req.body?.original_price !== undefined && req.body?.original_price !== ""
      ? Number(req.body.original_price)
      : Number(prodRes.rows[0].base_original_price);

    const calc = computeDealPricing({
      originalPrice: baseOrig,
      discountPercentage: req.body?.discount_percentage,
      discountedPrice: req.body?.discounted_price,
    });
    if (calc.error) {
      return res.status(400).json({ success: false, message: calc.error });
    }

    const insertRes = await pool.query(
      `INSERT INTO product_deals
         (product_id, deal_type, original_price, discount_percentage, discounted_price, start_date, expiry_date, is_active, created_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       RETURNING *`,
      [
        productId,
        dealType,
        calc.original_price,
        calc.discount_percentage,
        calc.discounted_price,
        startDate.toISOString(),
        expiryDate.toISOString(),
        isActive,
        req.user.id,
      ]
    );

    return res.status(201).json({ success: true, deal: insertRes.rows[0] });
  } catch (error) {
    console.error("Admin create deal error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to create deal" });
  }
});

// PUT /api/admin/deals/:id — update a deal
router.put("/admin/deals/:id", requireAdmin, async (req, res) => {
  const dealId = parseInt(req.params.id, 10);
  if (!Number.isInteger(dealId) || dealId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid deal ID" });
  }
  try {
    const existingRes = await pool.query("SELECT * FROM product_deals WHERE id = $1", [dealId]);
    if (existingRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Deal not found" });
    }
    const cur = existingRes.rows[0];

    const dealType = req.body?.deal_type && DEAL_TYPES.includes(req.body.deal_type)
      ? req.body.deal_type
      : cur.deal_type;
    const startDate = req.body?.start_date ? new Date(req.body.start_date) : new Date(cur.start_date);
    const expiryDate = req.body?.expiry_date ? new Date(req.body.expiry_date) : new Date(cur.expiry_date);
    const isActive = req.body?.is_active !== undefined ? Boolean(req.body.is_active) : cur.is_active;

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(expiryDate.getTime()) || expiryDate <= startDate) {
      return res.status(400).json({ success: false, message: "Expiry date must be after start date" });
    }

    const baseOrig = req.body?.original_price !== undefined && req.body?.original_price !== ""
      ? Number(req.body.original_price)
      : Number(cur.original_price);

    const calc = computeDealPricing({
      originalPrice: baseOrig,
      discountPercentage: req.body?.discount_percentage !== undefined ? req.body.discount_percentage : cur.discount_percentage,
      discountedPrice: req.body?.discounted_price,
    });
    if (calc.error) {
      return res.status(400).json({ success: false, message: calc.error });
    }

    const updated = await pool.query(
      `UPDATE product_deals
       SET deal_type = $1,
           original_price = $2,
           discount_percentage = $3,
           discounted_price = $4,
           start_date = $5,
           expiry_date = $6,
           is_active = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        dealType,
        calc.original_price,
        calc.discount_percentage,
        calc.discounted_price,
        startDate.toISOString(),
        expiryDate.toISOString(),
        isActive,
        dealId,
      ]
    );

    return res.json({ success: true, deal: updated.rows[0] });
  } catch (error) {
    console.error("Admin update deal error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update deal" });
  }
});

// PATCH /api/admin/deals/:id/status — toggle active/inactive
router.patch("/admin/deals/:id/status", requireAdmin, async (req, res) => {
  const dealId = parseInt(req.params.id, 10);
  if (!Number.isInteger(dealId) || dealId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid deal ID" });
  }
  try {
    const isActive = Boolean(req.body?.is_active);
    const updated = await pool.query(
      "UPDATE product_deals SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
      [isActive, dealId]
    );
    if (updated.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Deal not found" });
    }
    return res.json({ success: true, deal: updated.rows[0] });
  } catch (error) {
    console.error("Toggle deal status error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update deal status" });
  }
});

// DELETE /api/admin/deals/:id — permanently remove deal
router.delete("/admin/deals/:id", requireAdmin, async (req, res) => {
  const dealId = parseInt(req.params.id, 10);
  if (!Number.isInteger(dealId) || dealId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid deal ID" });
  }
  try {
    const deleted = await pool.query("DELETE FROM product_deals WHERE id = $1 RETURNING id", [dealId]);
    if (deleted.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Deal not found" });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("Delete deal error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to delete deal" });
  }
});

export default router;
