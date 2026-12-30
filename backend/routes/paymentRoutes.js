import crypto from "node:crypto";
import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { ACTIVE_DEAL_JOIN } from "./dealRoutes.js";

const router = express.Router();

const PHONE_REGEX = /^\d{10}$/;

function isRazorpayConfigured() {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

function getRazorpayAuthHeader() {
  const token = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString("base64");
  return `Basic ${token}`;
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildInvoiceNumber(orderId) {
  const year = new Date().getFullYear();
  return `GRV-${year}-${String(orderId).padStart(5, "0")}`;
}

/**
 * Atomically marks a payment as verified/successful, decrements inventory,
 * clears the customer's cart, confirms the order, and generates an invoice.
 * Fully idempotent: duplicate calls safely return the existing invoice.
 */
export async function finalizeVerifiedPayment({ orderId, providerPaymentId, rawResponse = null }) {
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

    // Idempotency guard: if already paid, return existing state without double-processing
    if (payment.status === "successful" || order.payment_status === "paid") {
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

    // Load order items and lock product rows for safe stock decrement
    const itemsRes = await client.query(
      "SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC",
      [orderId]
    );

    for (const item of itemsRes.rows) {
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
          "UPDATE payments SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2",
          [`Insufficient stock for ${item.product_name}`, payment.id]
        );
        await client.query(
          "UPDATE orders SET status = 'cancelled', payment_status = 'failed', updated_at = NOW() WHERE id = $1",
          [orderId]
        );
        await client.query("COMMIT");
        return {
          error: `Insufficient stock for ${item.product_name}. Available: ${stock}. Payment marked failed.`,
          status: 409,
        };
      }
      await client.query(
        "UPDATE products SET stock = stock - $1 WHERE id = $2",
        [item.quantity, item.product_id]
      );
    }

    const txnRef = providerPaymentId || payment.provider_payment_id || `TXN-${orderId}-${Date.now()}`;

    const updatedPayRes = await client.query(
      `UPDATE payments
       SET status = 'successful',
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
           payment_status = 'paid',
           transaction_ref = $1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [txnRef, orderId]
    );
    const updatedOrder = updatedOrderRes.rows[0];

    // Clear customer cart only after verified payment
    await client.query("DELETE FROM cart_items WHERE user_id = $1", [order.user_id]);

    // Generate unique automatic invoice
    const invoiceNumber = buildInvoiceNumber(orderId);
    const paymentMode = payment.provider === "razorpay" ? "live" : "test_mode";
    const invRes = await client.query(
      `INSERT INTO invoices (
         invoice_number, order_id, payment_id, user_id,
         customer_name, customer_email, customer_phone, shipping_address,
         subtotal, discount_total, total_paid,
         payment_method, transaction_ref, payment_mode, items, issued_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, NOW())
       ON CONFLICT (order_id) DO UPDATE SET transaction_ref = EXCLUDED.transaction_ref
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
        paymentMode,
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

// GET /api/payments/config — public gateway configuration (never leaks secrets)
router.get("/payments/config", (req, res) => {
  const live = isRazorpayConfigured();
  return res.json({
    success: true,
    mode: live ? "live" : "test_mode",
    razorpayConfigured: live,
    keyId: live ? process.env.RAZORPAY_KEY_ID : null,
    testModeAllowed: !live && process.env.NODE_ENV !== "production",
  });
});

// POST /api/payments/create-order — validates cart server-side and creates pending order + UPI QR request
router.post("/payments/create-order", requireAuth, async (req, res) => {
  const shippingAddress = String(req.body?.shipping_address || "").trim();
  const customerName = String(req.body?.customer_name || "").trim();
  const customerPhone = String(req.body?.customer_phone || "").trim();
  const customerEmail = String(req.body?.customer_email || "").trim();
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

  const useRazorpay = isRazorpayConfigured();
  if (!useRazorpay && process.env.NODE_ENV === "production") {
    return res.status(503).json({
      success: false,
      message: "Payment gateway is not configured in production. Contact administrator.",
    });
  }

  const client = await pool.connect();
  try {
    // Prevent duplicate transactions with idempotency key
    if (idempotencyKey) {
      const dupRes = await client.query(
        `SELECT p.*, o.subtotal, o.discount_total, o.total, o.status AS order_status, o.payment_status, o.shipping_address,
                o.customer_name, o.customer_phone, o.customer_email, o.transaction_ref, o.created_at AS order_created_at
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
          mode: existing.provider === "razorpay" ? "live" : "test_mode",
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

    // Recompute cart prices strictly from Neon PostgreSQL (never trust client totals)
    const cartRes = await client.query(
      `SELECT c.product_id, c.quantity, p.name, p.stock,
              COALESCE(ad.deal_discounted_price, COALESCE(p.original_price, p.price)) AS effective_price,
              CASE WHEN ad.deal_id IS NOT NULL THEN ad.deal_original_price ELSE NULL END AS deal_original_price,
              COALESCE(m.is_available, TRUE) AS is_available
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
    const provider = useRazorpay ? "razorpay" : "test_mode";
    const method = useRazorpay ? "upi_qr" : "test_upi_qr";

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
        method,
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

    // Create gateway payment request
    let providerOrderId = null;
    let providerQrId = null;
    let qrImageUrl = null;
    let upiUri = null;
    let rawResponse = null;

    if (useRazorpay) {
      const paise = Math.round(total * 100);
      const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: getRazorpayAuthHeader(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: paise,
          currency: "INR",
          receipt: `grovia_order_${order.id}`,
          notes: { order_id: String(order.id), user_id: String(req.user.id) },
        }),
      });
      const rzpOrder = await rzpRes.json();
      if (!rzpRes.ok || !rzpOrder.id) {
        await client.query("ROLLBACK");
        return res.status(502).json({
          success: false,
          message: rzpOrder?.error?.description || "Unable to create Razorpay order.",
        });
      }
      providerOrderId = rzpOrder.id;
      rawResponse = rzpOrder;

      // Attempt Razorpay UPI QR Code creation (gracefully falls back to Razorpay Checkout if account lacks QR feature)
      try {
        const closeBy = Math.floor(Date.now() / 1000) + 15 * 60;
        const qrRes = await fetch("https://api.razorpay.com/v1/payments/qr_codes", {
          method: "POST",
          headers: {
            Authorization: getRazorpayAuthHeader(),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: "upi_qr",
            name: `Grovia Order #${order.id}`,
            usage: "single_use",
            fixed_amount: true,
            payment_amount: paise,
            description: `Grovia AI Grocery Order #${order.id}`,
            close_by: closeBy,
            notes: { order_id: String(order.id) },
          }),
        });
        const qrData = await qrRes.json();
        if (qrRes.ok && qrData.id) {
          providerQrId = qrData.id;
          qrImageUrl = qrData.image_url || null;
        }
      } catch {
        /* Standard Razorpay checkout remains available */
      }
    } else {
      // Clearly labelled TEST MODE payment request (never treated as a real charge)
      providerOrderId = `test_ord_${order.id}_${crypto.randomBytes(4).toString("hex")}`;
      upiUri = `upi://pay?pa=grovia.test@upi&pn=Grovia%20TEST%20MODE&am=${total.toFixed(2)}&cu=INR&tn=TEST_ORDER_${order.id}`;
      rawResponse = { mode: "test_mode", note: "Simulated request — Razorpay credentials not configured." };
    }

    const payRes = await client.query(
      `INSERT INTO payments (
         order_id, user_id, idempotency_key, provider, provider_order_id,
         provider_qr_id, qr_image_url, upi_uri, amount, currency, method, status, raw_response
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'INR', $10, 'pending', $11::jsonb)
       RETURNING *`,
      [
        order.id,
        req.user.id,
        idempotencyKey || `ord_${order.id}_${crypto.randomBytes(4).toString("hex")}`,
        provider,
        providerOrderId,
        providerQrId,
        qrImageUrl,
        upiUri,
        total,
        method,
        JSON.stringify(rawResponse),
      ]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      success: true,
      mode: useRazorpay ? "live" : "test_mode",
      keyId: useRazorpay ? process.env.RAZORPAY_KEY_ID : null,
      order: { ...order, items: prepared },
      payment: payRes.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Create payment order error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to initiate payment." });
  } finally {
    client.release();
  }
});

// POST /api/payments/verify — securely verifies live Razorpay signatures or handles TEST MODE simulation
router.post("/payments/verify", requireAuth, async (req, res) => {
  const orderId = parseInt(req.body?.order_id, 10);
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
        alreadyVerified: true,
        order: ordRes.rows[0],
        payment,
        invoice: invRes.rows[0] || null,
      });
    }

    if (payment.provider === "razorpay") {
      const rzpOrderId = String(req.body?.razorpay_order_id || payment.provider_order_id || "");
      const rzpPaymentId = String(req.body?.razorpay_payment_id || "");
      const rzpSignature = String(req.body?.razorpay_signature || "");

      if (!rzpPaymentId || !rzpSignature) {
        return res.status(400).json({
          success: false,
          message: "Missing Razorpay payment ID or signature. Payment not marked successful.",
        });
      }

      const expected = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${rzpOrderId}|${rzpPaymentId}`)
        .digest("hex");

      if (!safeTimingEqual(expected, rzpSignature)) {
        await pool.query(
          "UPDATE payments SET status = 'failed', failure_reason = 'Invalid gateway signature', updated_at = NOW() WHERE id = $1",
          [payment.id]
        );
        await pool.query(
          "UPDATE orders SET payment_status = 'failed', updated_at = NOW() WHERE id = $1",
          [orderId]
        );
        return res.status(400).json({
          success: false,
          status: "failed",
          message: "Payment signature verification failed.",
        });
      }

      const finalized = await finalizeVerifiedPayment({
        orderId,
        providerPaymentId: rzpPaymentId,
        rawResponse: { verifiedVia: "razorpay_signature", razorpay_order_id: rzpOrderId, razorpay_payment_id: rzpPaymentId },
      });
      if (finalized.error) {
        return res.status(finalized.status || 400).json({ success: false, message: finalized.error });
      }
      return res.json({ success: true, mode: "live", ...finalized });
    }

    // TEST MODE only (blocked in production!)
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({
        success: false,
        message: "Test mode verification is disabled in production.",
      });
    }

    const testAction = String(req.body?.test_action || "");
    if (testAction === "simulate_failure") {
      const updated = await pool.query(
        `UPDATE payments
         SET status = 'failed', failure_reason = 'Simulated TEST MODE payment failure', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [payment.id]
      );
      await pool.query(
        "UPDATE orders SET status = 'payment_failed', payment_status = 'failed', updated_at = NOW() WHERE id = $1",
        [orderId]
      );
      return res.json({
        success: true,
        status: "failed",
        mode: "test_mode",
        payment: updated.rows[0],
        invoice: null,
        message: "TEST MODE: Payment marked as failed. No invoice generated and inventory was not changed.",
      });
    }

    if (testAction === "simulate_success") {
      const testTxn = `TEST_TXN_${orderId}_${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      const finalized = await finalizeVerifiedPayment({
        orderId,
        providerPaymentId: testTxn,
        rawResponse: { mode: "test_mode", simulated: true, verifiedAt: new Date().toISOString() },
      });
      if (finalized.error) {
        return res.status(finalized.status || 400).json({ success: false, message: finalized.error });
      }
      return res.json({
        success: true,
        status: "successful",
        mode: "test_mode",
        ...finalized,
      });
    }

    return res.status(400).json({
      success: false,
      message: "Payment is still pending. Complete verification before marking successful.",
    });
  } catch (error) {
    console.error("Verify payment error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to verify payment." });
  }
});

// POST /api/payments/webhook — Razorpay webhook handler with HMAC verification
router.post("/payments/webhook", async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return res.status(503).json({ success: false, message: "Webhook secret not configured" });
  }
  const signature = req.headers["x-razorpay-signature"];
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  if (!safeTimingEqual(expected, signature)) {
    return res.status(400).json({ success: false, message: "Invalid webhook signature" });
  }

  try {
    const event = req.body?.event;
    const payEntity = req.body?.payload?.payment?.entity;
    const qrEntity = req.body?.payload?.qr_code?.entity;

    if (event === "payment.captured" || event === "qr_code.credited") {
      const rzpOrderId = payEntity?.order_id;
      const rzpQrId = qrEntity?.id;
      const rzpPaymentId = payEntity?.id;

      const found = await pool.query(
        `SELECT order_id FROM payments
         WHERE (provider_order_id = $1 AND $1 IS NOT NULL)
            OR (provider_qr_id = $2 AND $2 IS NOT NULL)
         LIMIT 1`,
        [rzpOrderId || null, rzpQrId || null]
      );
      if (found.rows.length > 0) {
        await finalizeVerifiedPayment({
          orderId: found.rows[0].order_id,
          providerPaymentId: rzpPaymentId || `RZP_WH_${Date.now()}`,
          rawResponse: req.body,
        });
      }
    } else if (event === "payment.failed" && payEntity?.order_id) {
      const found = await pool.query(
        "SELECT id, order_id, status FROM payments WHERE provider_order_id = $1 LIMIT 1",
        [payEntity.order_id]
      );
      if (found.rows.length > 0 && found.rows[0].status !== "successful") {
        await pool.query(
          "UPDATE payments SET status = 'failed', failure_reason = $1, updated_at = NOW() WHERE id = $2",
          [payEntity.error_description || "Payment failed at gateway", found.rows[0].id]
        );
        await pool.query(
          "UPDATE orders SET status = 'payment_failed', payment_status = 'failed', updated_at = NOW() WHERE id = $1",
          [found.rows[0].order_id]
        );
      }
    }

    return res.json({ success: true });
  } catch (error) {
    console.error("Webhook error:", error.message);
    return res.status(500).json({ success: false, message: "Webhook processing failed" });
  }
});

// GET /api/payments/:orderId/status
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

// GET /api/invoices/:orderId — returns invoice only for verified paid orders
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
        message: "Invoice not available. Only verified paid orders generate an invoice.",
      });
    }
    return res.json({ success: true, invoice: invRes.rows[0] });
  } catch (error) {
    console.error("Get invoice error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load invoice" });
  }
});

export default router;
