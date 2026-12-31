import crypto from "node:crypto";
import express from "express";
import QRCode from "qrcode";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";

const router = express.Router();

const PHONE_REGEX = /^\d{10}$/;
const DEMO_QR_TTL_MINUTES = 15;

function buildInvoiceNumber(orderId) {
  const year = new Date().getFullYear();
  return `GRV-${year}-${String(orderId).padStart(5, "0")}`;
}

function resolvePublicAppUrl(req) {
  const configured = (
    process.env.PUBLIC_APP_URL ||
    process.env.FRONTEND_URL ||
    ""
  )
    .trim()
    .replace(/\/$/, "");
  if (configured) return configured;

  const origin = String(req.headers.origin || "").trim().replace(/\/$/, "");
  if (origin && /^https?:\/\//i.test(origin)) return origin;

  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "localhost:5173";
  return `${proto}://${host}`;
}

/**
 * Atomically finalizes a confirmed demo UPI or Cash order inside one DB transaction:
 * - Guards against duplicate confirmations (idempotent)
 * - Deducts inventory exactly once (FOR UPDATE row locks)
 * - Clears purchased items from the customer's cart
 * - Creates the invoice row with clear DEMO TRANSACTION labels
 */
export async function finalizeDemoOrder({
  orderId,
  providerPaymentId,
  paymentStatusLabel = "SIMULATED SUCCESS",
  orderPaymentStatus = "simulated_success",
  rawResponse = null,
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const orderRes = await client.query(
      "SELECT * FROM orders WHERE id = $1 FOR UPDATE",
      [orderId]
    );
    if (orderRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { error: "Order not found", status: 404 };
    }
    const order = orderRes.rows[0];

    const payRes = await client.query(
      "SELECT * FROM payments WHERE order_id = $1 FOR UPDATE",
      [orderId]
    );
    if (payRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return { error: "Payment record not found", status: 404 };
    }
    const payment = payRes.rows[0];

    // Idempotency guard: never double-process or double-deduct inventory
    if (
      payment.status === "successful" ||
      order.payment_status === "paid" ||
      order.payment_status === "simulated_success" ||
      order.payment_status === "demo_cash"
    ) {
      const existingInv = await client.query(
        "SELECT * FROM invoices WHERE order_id = $1 LIMIT 1",
        [orderId]
      );
      await client.query("COMMIT");
      return {
        alreadyProcessed: true,
        order,
        payment,
        invoice: existingInv.rows[0] || null,
      };
    }

    if (payment.status === "failed") {
      await client.query("ROLLBACK");
      return { error: "This demo payment has failed. Start a new checkout attempt.", status: 409 };
    }
    if (payment.demo_token_expires_at && new Date(payment.demo_token_expires_at).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return { error: "This demo payment link has expired. Start a new checkout attempt.", status: 410 };
    }

    const itemsRes = await client.query(
      "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
      [orderId]
    );

    // Lock and validate every product before changing any stock. This prevents
    // partial deductions when a later line is unavailable.
    const orderedItems = [...itemsRes.rows].sort((a, b) => Number(a.product_id) - Number(b.product_id));
    for (const item of orderedItems) {
      if (!item.product_id) {
        await client.query("ROLLBACK");
        return { error: `${item.product_name} is no longer available.`, status: 400 };
      }
      const prodRes = await client.query(
        "SELECT id, name, stock FROM products WHERE id = $1 FOR UPDATE",
        [item.product_id]
      );
      if (prodRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return { error: `Product ${item.product_name} no longer exists.`, status: 400 };
      }
      const stock = Number(prodRes.rows[0].stock || 0);
      if (Number(item.quantity) > stock) {
        await client.query(
          `UPDATE payments
           SET status = 'failed', scan_status = 'failed', failure_reason = $1, updated_at = NOW()
           WHERE id = $2`,
          [`Insufficient stock for ${item.product_name}`, payment.id]
        );
        await client.query(
          `UPDATE orders
           SET status = 'payment_failed', payment_status = 'failed', updated_at = NOW()
           WHERE id = $1`,
          [orderId]
        );
        await client.query("COMMIT");
        return {
          error: `Insufficient stock for ${item.product_name}. Available: ${stock}.`,
          status: 409,
        };
      }
    }

    for (const item of itemsRes.rows) {
      await client.query(
        "UPDATE products SET stock = stock - $1 WHERE id = $2",
        [item.quantity, item.product_id]
      );
    }

    const txnRef =
      providerPaymentId ||
      payment.provider_payment_id ||
      `DEMO_TXN_${orderId}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const updatedPayRes = await client.query(
      `UPDATE payments
       SET status = 'successful',
           scan_status = 'confirmed',
           provider_payment_id = $1,
           failure_reason = NULL,
           verified_at = NOW(),
           raw_response = COALESCE($2::jsonb, raw_response),
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [txnRef, rawResponse ? JSON.stringify(rawResponse) : null, payment.id]
    );
    const updatedPayment = updatedPayRes.rows[0];

    const updatedOrderRes = await client.query(
      `UPDATE orders
       SET status = 'confirmed',
           payment_status = $1,
           transaction_ref = $2,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [orderPaymentStatus, txnRef, orderId]
    );
    const updatedOrder = updatedOrderRes.rows[0];

    // Clear ONLY the purchased product IDs from the customer's cart
    const purchasedIds = itemsRes.rows.map((it) => it.product_id);
    if (purchasedIds.length > 0) {
      await client.query(
        "DELETE FROM cart_items WHERE user_id = $1 AND product_id = ANY($2::int[])",
        [order.user_id, purchasedIds]
      );
    }

    const invoiceNumber = buildInvoiceNumber(orderId);
    const invRes = await client.query(
      `INSERT INTO invoices (
         invoice_number, order_id, payment_id, user_id,
         customer_name, customer_email, customer_phone, shipping_address,
         subtotal, discount_total, total_paid,
         payment_method, transaction_ref, payment_mode, payment_status_label, items, issued_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'demo', $14, $15::jsonb, NOW())
       ON CONFLICT (order_id) DO UPDATE SET
         payment_status_label = EXCLUDED.payment_status_label,
         transaction_ref = EXCLUDED.transaction_ref
       RETURNING *`,
      [
        invoiceNumber,
        orderId,
        updatedPayment.id,
        order.user_id,
        order.customer_name,
        order.customer_email,
        order.customer_phone,
        order.shipping_address,
        order.subtotal,
        order.discount_total,
        order.total,
        updatedPayment.method,
        txnRef,
        paymentStatusLabel,
        JSON.stringify(itemsRes.rows),
      ]
    );

    await client.query("COMMIT");
    return {
      alreadyProcessed: false,
      order: { ...updatedOrder, items: itemsRes.rows },
      payment: updatedPayment,
      invoice: invRes.rows[0],
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// GET /api/payments/config — Always ready in DEMO mode (no API keys required!)
router.get("/payments/config", (_req, res) => {
  return res.json({
    success: true,
    mode: "demo",
    requiresCredentials: false,
    methods: ["demo_upi_qr", "demo_cash"],
    note: "DEMO PAYMENT – No real money involved.",
  });
});

// POST /api/payments/create-order — Creates demo UPI QR order or immediate Cash order
router.post("/payments/create-order", requireAuth, async (req, res) => {
  const shippingAddress = String(req.body?.shipping_address || "").trim();
  const customerName = String(req.body?.customer_name || "").trim();
  const customerPhone = String(req.body?.customer_phone || "").trim();
  const customerEmail = String(req.body?.customer_email || "").trim();
  const paymentMethod = req.body?.payment_method === "demo_cash" ? "demo_cash" : "demo_upi_qr";
  const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 500) : null;
  const idempotencyKey = req.body?.idempotency_key
    ? String(req.body.idempotency_key).trim().slice(0, 120)
    : null;

  if (!shippingAddress) {
    return res.status(400).json({ success: false, message: "Delivery address is required." });
  }
  if (!customerName) {
    return res.status(400).json({ success: false, message: "Customer name is required." });
  }
  if (customerPhone && !PHONE_REGEX.test(customerPhone)) {
    return res.status(400).json({ success: false, message: "Customer phone must be exactly 10 digits." });
  }

  const client = await pool.connect();
  try {
    // Prevent duplicate orders with idempotency key
    if (idempotencyKey) {
      const dupRes = await client.query(
        `SELECT p.*, o.subtotal, o.discount_total, o.total, o.status AS order_status, o.payment_status,
                o.shipping_address, o.customer_name, o.customer_phone, o.customer_email,
                o.transaction_ref, o.created_at AS order_created_at
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.idempotency_key = $1 AND p.user_id = $2
         LIMIT 1`,
        [idempotencyKey, req.user.id]
      );
      if (dupRes.rows.length > 0) {
        const existing = dupRes.rows[0];
        const itemsRes = await client.query("SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC", [existing.order_id]);
        const invRes = await client.query("SELECT * FROM invoices WHERE order_id = $1 LIMIT 1", [existing.order_id]);
        return res.json({
          success: true,
          duplicatePrevented: true,
          mode: "demo",
          order: {
            id: existing.order_id,
            subtotal: existing.subtotal,
            discount_total: existing.discount_total,
            total: existing.total,
            status: existing.order_status,
            payment_status: existing.payment_status,
            shipping_address: existing.shipping_address,
            customer_name: existing.customer_name,
            customer_phone: existing.customer_phone,
            customer_email: existing.customer_email,
            transaction_ref: existing.transaction_ref,
            created_at: existing.order_created_at,
            items: itemsRes.rows,
          },
          payment: existing,
          invoice: invRes.rows[0] || null,
        });
      }
    }

    await client.query("BEGIN");

    // Server-side cart calculation from live Neon PostgreSQL products & deals
    const cartRes = await client.query(
      `SELECT c.product_id, c.quantity, p.name, p.stock,
              CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW()
                   THEN c.promotion_discounted_price ELSE COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) END AS effective_price,
              CASE WHEN c.promotion_code IS NOT NULL AND c.promotion_expires_at > NOW()
                   THEN c.promotion_original_price WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS deal_original_price,
              (p.is_available = TRUE AND COALESCE(m.is_available, TRUE) = TRUE) AS is_available
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       ${ACTIVE_DEAL_JOIN}
       LEFT JOIN product_meta m ON m.product_id = p.id
       WHERE c.user_id = $1`,
      [req.user.id]
    );

    if (cartRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, message: "Your shopping cart is empty." });
    }

    let subtotal = 0;
    let discountTotal = 0;
    const prepared = [];

    for (const row of cartRes.rows) {
      const stock = Number(row.stock || 0);
      const qty = Number(row.quantity);
      if (!row.is_available || stock <= 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: `${row.name} is currently out of stock.` });
      }
      if (qty > stock) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, message: `Only ${stock} unit(s) available for ${row.name}.` });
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
    const isCash = paymentMethod === "demo_cash";
    const dbMethod = isCash ? "CASH" : "DEMO_UPI_QR";

    const orderRes = await client.query(
      `INSERT INTO orders (
         user_id, subtotal, discount_total, total, status,
         shipping_address, payment_method, payment_status,
         customer_name, customer_phone, customer_email, notes
       )
       VALUES ($1, $2, $3, $4, 'payment_pending', $5, $6, 'pending', $7, $8, $9, $10)
       RETURNING *`,
      [
        req.user.id,
        Number(subtotal.toFixed(2)),
        Number(discountTotal.toFixed(2)),
        total,
        shippingAddress,
        dbMethod,
        customerName,
        customerPhone || null,
        customerEmail || null,
        notes,
      ]
    );
    const order = orderRes.rows[0];

    for (const item of prepared) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, discounted_unit_price, quantity, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, item.product_id, item.product_name, item.unit_price, item.discounted_unit_price, item.quantity, item.line_total]
      );
    }

    const demoToken = isCash ? null : crypto.randomBytes(24).toString("hex");
    const expiresAt = isCash
      ? null
      : new Date(Date.now() + DEMO_QR_TTL_MINUTES * 60 * 1000).toISOString();

    const confirmUrl = demoToken
      ? `${resolvePublicAppUrl(req)}/?demoPay=${demoToken}`
      : null;

    // Generate REAL scannable QR code data URL containing the mobile confirmation link
    const qrDataUrl = confirmUrl
      ? await QRCode.toDataURL(confirmUrl, {
          width: 280,
          margin: 2,
          color: { dark: "#03150e", light: "#ffffff" },
          errorCorrectionLevel: "M",
        })
      : null;

    const providerOrderId = `DEMO_ORD_${order.id}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    await client.query(
      `INSERT INTO payments (
         order_id, user_id, idempotency_key, provider, provider_order_id,
         qr_image_url, upi_uri, amount, currency, method, status,
         demo_token, demo_token_expires_at, scan_status, raw_response
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'INR', $9, 'pending', $10, $11, $12, $13::jsonb)`,
      [
        order.id,
        req.user.id,
        idempotencyKey || `demo_${order.id}_${crypto.randomBytes(4).toString("hex")}`,
        isCash ? "demo_cash" : "demo_upi",
        providerOrderId,
        qrDataUrl,
        confirmUrl,
        total,
        dbMethod,
        demoToken,
        expiresAt,
        isCash ? "confirmed" : "waiting_for_scan",
        JSON.stringify({ mode: "demo", confirmUrl }),
      ]
    );

    await client.query("COMMIT");

    // Cash payment finalizes immediately with status DEMO CASH – NOT COLLECTED
    if (isCash) {
      const cashTxn = `CASH_DEMO_${order.id}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const finalized = await finalizeDemoOrder({
        orderId: order.id,
        providerPaymentId: cashTxn,
        paymentStatusLabel: "DEMO CASH – NOT COLLECTED",
        orderPaymentStatus: "demo_cash",
        rawResponse: { mode: "demo", method: "CASH", collected: false },
      });
      if (finalized.error) {
        return res.status(finalized.status || 400).json({ success: false, message: finalized.error });
      }
      return res.status(201).json({
        success: true,
        mode: "demo",
        ...finalized,
      });
    }

    const payRowRes = await pool.query("SELECT * FROM payments WHERE order_id = $1 LIMIT 1", [order.id]);
    return res.status(201).json({
      success: true,
      mode: "demo",
      order: { ...order, items: prepared },
      payment: payRowRes.rows[0],
      confirmUrl,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Create demo order error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to create demo order." });
  } finally {
    client.release();
  }
});

// GET /api/payments/demo/:token — Public mobile QR landing lookup (marks Waiting for Confirmation on first scan)
router.get("/payments/demo/:token", async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (!token || token.length < 16) {
    return res.status(400).json({ success: false, message: "Invalid demo payment link." });
  }
  try {
    const payRes = await pool.query(
      `SELECT p.*, o.total, o.subtotal, o.discount_total, o.customer_name, o.status AS order_status,
              o.payment_status AS order_payment_status,
              (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE p.demo_token = $1
       LIMIT 1`,
      [token]
    );
    if (payRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Demo payment link not found." });
    }
    const row = payRes.rows[0];
    const expired = row.demo_token_expires_at && new Date(row.demo_token_expires_at).getTime() <= Date.now();

    // Update desktop status from "Waiting for Scan" -> "Waiting for Confirmation"
    let scanStatus = row.scan_status;
    if (!expired && row.status === "pending" && row.scan_status === "waiting_for_scan") {
      await pool.query(
        "UPDATE payments SET scan_status = 'waiting_for_confirmation', scanned_at = NOW(), updated_at = NOW() WHERE id = $1",
        [row.id]
      );
      scanStatus = "waiting_for_confirmation";
    }

    return res.json({
      success: true,
      expired,
      demo: {
        order_id: row.order_id,
        order_number: row.provider_order_id,
        amount: Number(row.amount),
        customer_name: row.customer_name,
        item_count: row.item_count,
        status: row.status,
        scan_status: scanStatus,
        expires_at: row.demo_token_expires_at,
        transaction_ref: row.provider_payment_id,
      },
    });
  } catch (error) {
    console.error("Demo payment lookup error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load demo payment." });
  }
});

// POST /api/payments/demo/:token/confirm — Called by mobile phone "Confirm Demo Payment" button
router.post("/payments/demo/:token/confirm", async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (!token || token.length < 16) {
    return res.status(400).json({ success: false, message: "Invalid demo payment token." });
  }
  try {
    const payRes = await pool.query(
      "SELECT * FROM payments WHERE demo_token = $1 LIMIT 1",
      [token]
    );
    if (payRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Demo payment link not found." });
    }
    const payment = payRes.rows[0];

    if (payment.status === "successful") {
      const invRes = await pool.query("SELECT * FROM invoices WHERE order_id = $1 LIMIT 1", [payment.order_id]);
      return res.json({
        success: true,
        alreadyProcessed: true,
        status: "successful",
        message: "This demo payment was already confirmed.",
        invoice_number: invRes.rows[0]?.invoice_number || null,
        transaction_ref: payment.provider_payment_id,
      });
    }

    if (payment.status === "failed") {
      return res.status(409).json({
        success: false,
        status: "failed",
        message: "This demo payment has already failed. Please start a new payment from checkout.",
      });
    }

    const expired = payment.demo_token_expires_at && new Date(payment.demo_token_expires_at).getTime() <= Date.now();
    if (expired) {
      return res.status(410).json({
        success: false,
        expired: true,
        message: "This demo QR link has expired. Please create a new order from checkout.",
      });
    }

    const txnRef = `DEMO_UPI_${payment.order_id}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const finalized = await finalizeDemoOrder({
      orderId: payment.order_id,
      providerPaymentId: txnRef,
      paymentStatusLabel: "SIMULATED SUCCESS",
      orderPaymentStatus: "simulated_success",
      rawResponse: { mode: "demo", confirmedVia: "mobile_qr_page", confirmedAt: new Date().toISOString() },
    });

    if (finalized.error) {
      return res.status(finalized.status || 400).json({ success: false, message: finalized.error });
    }

    return res.json({
      success: true,
      alreadyProcessed: Boolean(finalized.alreadyProcessed),
      status: "successful",
      order_id: finalized.order.id,
      transaction_ref: finalized.payment.provider_payment_id,
      invoice_number: finalized.invoice?.invoice_number || null,
      message: "Demo Payment Successful!",
    });
  } catch (error) {
    console.error("Demo confirm error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to confirm demo payment." });
  }
});

// POST /api/payments/demo/:token/fail — Simulates failed demo payment (cart & inventory untouched!)
router.post("/payments/demo/:token/fail", async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (!token || token.length < 16) {
    return res.status(400).json({ success: false, message: "Invalid demo payment token." });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const payRes = await client.query("SELECT * FROM payments WHERE demo_token = $1", [token]);
    if (payRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Demo payment not found." });
    }
    await client.query("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [payRes.rows[0].order_id]);
    const lockedPayRes = await client.query("SELECT * FROM payments WHERE id = $1 FOR UPDATE", [payRes.rows[0].id]);
    const payment = lockedPayRes.rows[0];
    if (payment.status === "successful") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "This payment is already confirmed and cannot be marked failed.",
      });
    }
    if (payment.status === "failed") {
      await client.query("COMMIT");
      return res.json({ success: true, status: "failed", message: "Demo Payment Failed. Your cart and inventory were not changed." });
    }
    await client.query(
      `UPDATE payments
       SET status = 'failed', scan_status = 'failed',
           failure_reason = 'Simulated demo payment failure', updated_at = NOW()
       WHERE id = $1`,
      [payment.id]
    );
    await client.query(
      `UPDATE orders
       SET status = 'payment_failed', payment_status = 'failed', updated_at = NOW()
       WHERE id = $1`,
      [payment.order_id]
    );
    await client.query("COMMIT");
    return res.json({
      success: true,
      status: "failed",
      message: "Demo Payment Failed. Your cart and inventory were not changed.",
    });
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch { /* transaction may already be closed */ }
    }
    console.error("Demo fail error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to simulate failure." });
  } finally {
    client?.release();
  }
});

// POST /api/payments/verify — Authenticated desktop helper for direct demo failure/confirmation
router.post("/payments/verify", requireAuth, async (req, res) => {
  const orderId = parseInt(req.body?.order_id, 10);
  const action = String(req.body?.test_action || "");
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ success: false, message: "Valid order_id is required." });
  }
  try {
    const payRes = await pool.query(
      "SELECT * FROM payments WHERE order_id = $1 AND user_id = $2 LIMIT 1",
      [orderId, req.user.id]
    );
    if (payRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Payment record not found." });
    }
    const payment = payRes.rows[0];

    if (payment.status === "successful") {
      const invRes = await pool.query("SELECT * FROM invoices WHERE order_id = $1 LIMIT 1", [orderId]);
      const ordRes = await pool.query("SELECT * FROM orders WHERE id = $1 LIMIT 1", [orderId]);
      return res.json({
        success: true,
        alreadyProcessed: true,
        status: "successful",
        order: ordRes.rows[0],
        payment,
        invoice: invRes.rows[0] || null,
      });
    }

    if (action === "simulate_failure") {
      const client = await pool.connect();
      let updatedPayment;
      try {
        await client.query("BEGIN");
        await client.query("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
        const locked = await client.query("SELECT * FROM payments WHERE id = $1 FOR UPDATE", [payment.id]);
        if (locked.rows[0]?.status === "successful") {
          await client.query("ROLLBACK");
          return res.status(409).json({ success: false, message: "This payment is already confirmed." });
        }
        const updated = await client.query(
          `UPDATE payments SET status = 'failed', scan_status = 'failed',
             failure_reason = 'Simulated demo payment failure', updated_at = NOW()
           WHERE id = $1 RETURNING *`, [payment.id]
        );
        await client.query("UPDATE orders SET status = 'payment_failed', payment_status = 'failed', updated_at = NOW() WHERE id = $1", [orderId]);
        await client.query("COMMIT");
        updatedPayment = updated.rows[0];
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* transaction may already be closed */ }
        throw error;
      } finally {
        client.release();
      }
      return res.json({
        success: true,
        status: "failed",
        payment: updatedPayment,
        invoice: null,
        message: "Demo Payment Failed. Your cart remains unchanged and no invoice was generated.",
      });
    }

    if (action === "simulate_success") {
      const txnRef = `DEMO_UPI_${orderId}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      const finalized = await finalizeDemoOrder({
        orderId,
        providerPaymentId: txnRef,
        paymentStatusLabel: "SIMULATED SUCCESS",
        orderPaymentStatus: "simulated_success",
        rawResponse: { mode: "demo", simulated: true },
      });
      if (finalized.error) {
        return res.status(finalized.status || 400).json({ success: false, message: finalized.error });
      }
      return res.json({ success: true, status: "successful", ...finalized });
    }

    return res.status(400).json({ success: false, message: "Waiting for demo payment confirmation." });
  } catch (error) {
    console.error("Verify demo payment error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify payment." });
  }
});

// GET /api/payments/:orderId/status — Polled by desktop checkout screen for live mobile-to-PC sync
router.get("/payments/:orderId/status", requireAuth, async (req, res) => {
  const orderId = parseInt(req.params.orderId, 10);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }
  try {
    const payRes = await pool.query(
      "SELECT * FROM payments WHERE order_id = $1 AND user_id = $2 LIMIT 1",
      [orderId, req.user.id]
    );
    if (payRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Payment not found" });
    }
    const orderRes = await pool.query("SELECT * FROM orders WHERE id = $1 LIMIT 1", [orderId]);
    const invRes = await pool.query("SELECT * FROM invoices WHERE order_id = $1 LIMIT 1", [orderId]);
    return res.json({
      success: true,
      order: orderRes.rows[0],
      payment: payRes.rows[0],
      invoice: invRes.rows[0] || null,
    });
  } catch (error) {
    console.error("Payment status error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to check payment status" });
  }
});

// GET /api/invoices/:orderId — Returns invoice only for confirmed demo UPI or Cash orders
router.get("/invoices/:orderId", requireAuth, async (req, res) => {
  const orderId = parseInt(req.params.orderId, 10);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }
  try {
    const isAdmin = req.user.role === "admin";
    const invRes = isAdmin
      ? await pool.query("SELECT * FROM invoices WHERE order_id = $1 LIMIT 1", [orderId])
      : await pool.query("SELECT * FROM invoices WHERE order_id = $1 AND user_id = $2 LIMIT 1", [orderId, req.user.id]);

    if (invRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Invoice not available. Failed or pending payments do not generate invoices.",
      });
    }
    return res.json({ success: true, invoice: invRes.rows[0] });
  } catch (error) {
    console.error("Get invoice error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load invoice" });
  }
});

export default router;
