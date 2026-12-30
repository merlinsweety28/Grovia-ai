import { useEffect, useRef, useState } from "react";
import { apiRequest, formatPrice } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconCheck, IconClose, IconTrash } from "./Icons.jsx";

// Deterministic visual QR matrix for TEST MODE preview (clearly labelled; never a fake gateway charge)
function TestModeQrSvg({ seed }) {
  const size = 21;
  const cells = [];
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
  const finderBit = (r, c) => {
    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (isFinder(r, c)) {
        dark = finderBit(r, c);
      } else {
        const bit = ((h ^ (r * 31 + c * 17)) >>> ((r + c) % 16)) & 1;
        dark = bit === 1;
      }
      if (dark) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#03150e" />);
    }
  }
  return (
    <svg viewBox={`-1 -1 ${size + 2} ${size + 2}`} width="190" height="190" className="qr-svg" role="img" aria-label="TEST MODE UPI QR code">
      <rect x="-1" y="-1" width={size + 2} height={size + 2} fill="#ffffff" rx="1.2" />
      {cells}
    </svg>
  );
}

export default function CheckoutPanel({
  user,
  cart,
  onUpdateQty,
  onRemoveItem,
  onBrowseShop,
  onPaymentComplete,
  onViewInvoice,
  onError,
}) {
  const [customerName, setCustomerName] = useState(user?.full_name || "");
  const [customerPhone, setCustomerPhone] = useState(String(user?.phone || "").replace(/\D/g, "").slice(0, 10));
  const [customerEmail, setCustomerEmail] = useState(user?.email || "");
  const [address, setAddress] = useState(user?.address || "");
  const [notes, setNotes] = useState("");
  const [gatewayConfig, setGatewayConfig] = useState({ mode: "test_mode", razorpayConfigured: false });
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [activePayment, setActivePayment] = useState(null); // { mode, order, payment, status, invoice }
  const idempotencyKeyRef = useRef(`grovia_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    apiRequest("/api/payments/config")
      .then((cfg) => setGatewayConfig(cfg))
      .catch(() => {});
  }, []);

  const handleProceedToPay = async (e) => {
    e.preventDefault();
    if (!customerName.trim()) {
      onError?.("Please enter customer name.");
      return;
    }
    if (customerPhone && customerPhone.length !== 10) {
      onError?.("Customer phone must be exactly 10 digits.");
      return;
    }
    if (!address.trim()) {
      onError?.("Please enter your delivery address.");
      return;
    }

    setBusy(true);
    onError?.("");
    try {
      const data = await apiRequest("/api/payments/create-order", {
        method: "POST",
        body: JSON.stringify({
          customer_name: customerName.trim(),
          customer_phone: customerPhone,
          customer_email: customerEmail.trim(),
          shipping_address: address.trim(),
          notes: notes.trim(),
          idempotency_key: idempotencyKeyRef.current,
        }),
      });
      setActivePayment({
        mode: data.mode,
        order: data.order,
        payment: data.payment,
        status: data.payment?.status || "pending",
        invoice: data.invoice || null,
      });
    } catch (err) {
      onError?.(err.message || "Unable to start payment.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPayment = async (payload = {}) => {
    if (!activePayment?.order?.id) return;
    setVerifying(true);
    onError?.("");
    try {
      const data = await apiRequest("/api/payments/verify", {
        method: "POST",
        body: JSON.stringify({ order_id: activePayment.order.id, ...payload }),
      });

      if (data.status === "failed") {
        setActivePayment((prev) => ({
          ...prev,
          status: "failed",
          payment: data.payment,
          invoice: null,
        }));
        onError?.(data.message || "Payment failed. No invoice generated.");
        return;
      }

      // Reset idempotency key for next future order
      idempotencyKeyRef.current = `grovia_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      setActivePayment((prev) => ({
        ...prev,
        status: "successful",
        order: data.order || prev.order,
        payment: data.payment || prev.payment,
        invoice: data.invoice || null,
      }));
      await onPaymentComplete?.(data);
    } catch (err) {
      onError?.(err.message || "Payment verification failed.");
    } finally {
      setVerifying(false);
    }
  };

  const handleClosePayment = () => {
    setActivePayment(null);
    if (activePayment?.status === "failed") {
      idempotencyKeyRef.current = `grovia_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }
  };

  return (
    <>
      <div className="cart-layout-grid">
        <div className="panel-card">
          <div className="panel-head-row">
            <h3>Selected Products ({cart.item_count})</h3>
            <button type="button" className="catalog-btn-sm" onClick={onBrowseShop}>+ Add More</button>
          </div>
          <ul className="cart-page-list">
            {cart.items.map((it) => {
              const hasDisc = it.original_price && Number(it.original_price) > Number(it.effective_price);
              return (
                <li key={it.product_id} className="cart-page-item">
                  <div className="cart-item-thumb">
                    <ProductImage product={it} alt={it.name} />
                  </div>
                  <div className="cart-item-details">
                    <span className="product-category">{it.category || "Grocery"}</span>
                    <strong>{it.name}</strong>
                    <div className="muted-sm">
                      {formatPrice(it.effective_price)}
                      {hasDisc && <s className="strike-price"> {formatPrice(it.original_price)}</s>}
                      {" / "}{it.unit} · Stock: {it.stock}
                    </div>
                  </div>
                  <div className="cart-item-actions">
                    <div className="cart-qty-control">
                      <button type="button" className="cart-qty-btn" onClick={() => onUpdateQty(it.product_id, it.quantity - 1)}>−</button>
                      <span className="cart-qty-value">{it.quantity}</span>
                      <button type="button" className="cart-qty-btn" disabled={it.quantity >= it.stock} onClick={() => onUpdateQty(it.product_id, it.quantity + 1)}>+</button>
                    </div>
                    <strong className="md-price cart-line-price">{formatPrice(it.line_total)}</strong>
                    <button
                      type="button"
                      className="cart-remove-btn"
                      onClick={() => onRemoveItem(it.product_id)}
                      aria-label={`Remove ${it.name}`}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <form onSubmit={handleProceedToPay} className="panel-card form-stack checkout-card">
          <div className="panel-head-row">
            <h3>Checkout &amp; UPI Payment</h3>
            <span className={`stock-badge ${gatewayConfig.mode === "live" ? "stock-in" : "stock-low"}`}>
              {gatewayConfig.mode === "live" ? "Razorpay Live" : "TEST MODE"}
            </span>
          </div>

          <div className="summary-line"><span>Subtotal</span><span>{formatPrice(cart.subtotal)}</span></div>
          <div className="summary-line"><span>Discounts</span><span className="md-price">−{formatPrice(cart.discount_total)}</span></div>
          <div className="summary-line total"><strong>Final Payable</strong><strong className="md-price">{formatPrice(cart.total)}</strong></div>

          <label className="field">
            <span>Customer Name *</span>
            <input className="grovia-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required placeholder="Full name" />
          </label>

          <div className="form-row-2">
            <label className="field">
              <span>Mobile (10 digits)</span>
              <input
                className="grovia-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="9876543210"
              />
            </label>
            <label className="field">
              <span>Email</span>
              <input className="grovia-input" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="you@example.com" />
            </label>
          </div>

          <label className="field">
            <span>Delivery Address *</span>
            <textarea className="grovia-input" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} required placeholder="House/Flat, Street, City, Pincode" />
          </label>

          <label className="field">
            <span>Delivery Notes (optional)</span>
            <input className="grovia-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Ring bell, call on arrival" />
          </label>

          <button type="submit" className="btn-primary full-btn" disabled={busy}>
            {busy ? "Creating Payment Request..." : `Pay ${formatPrice(cart.total)} via UPI QR`}
          </button>

          {gatewayConfig.mode !== "live" && (
            <small className="muted-sm">
              <strong>TEST MODE:</strong> Razorpay credentials are not set in backend/.env. Payments use a clearly labelled test simulator and never charge real money.
            </small>
          )}
        </form>
      </div>

      {activePayment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="UPI QR Payment">
          <div className="modal-card payment-qr-modal">
            <div className="modal-head">
              <div>
                <span className="eyebrow">
                  {activePayment.mode === "live" ? "RAZORPAY UPI QR" : "TEST MODE · SIMULATED PAYMENT"}
                </span>
                <h2>Order #{activePayment.order.id} · {formatPrice(activePayment.order.total)}</h2>
              </div>
              <button type="button" className="icon-btn" onClick={handleClosePayment} aria-label="Close payment">
                <IconClose size={16} />
              </button>
            </div>

            {activePayment.status === "pending" && (
              <div className="qr-stage">
                <span className="stock-badge stock-low">Status: Pending Verification</span>
                <div className="qr-frame">
                  {activePayment.payment.qr_image_url ? (
                    <img src={activePayment.payment.qr_image_url} alt="Razorpay UPI QR Code" width="190" height="190" />
                  ) : (
                    <TestModeQrSvg seed={activePayment.payment.provider_order_id || String(activePayment.order.id)} />
                  )}
                </div>
                <p className="muted-sm" style={{ textAlign: "center" }}>
                  {activePayment.mode === "live"
                    ? "Scan using any UPI app (GPay, PhonePe, Paytm). Payment is confirmed only after backend gateway verification."
                    : "TEST MODE: This QR is a simulated preview. No real UPI money is transferred."}
                </p>
                {activePayment.mode === "test_mode" ? (
                  <div className="btn-row" style={{ justifyContent: "center" }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={verifying}
                      onClick={() => handleVerifyPayment({ test_action: "simulate_success" })}
                    >
                      {verifying ? "Verifying..." : "Simulate Verified Success"}
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={verifying}
                      onClick={() => handleVerifyPayment({ test_action: "simulate_failure" })}
                    >
                      Simulate Failure
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={verifying}
                    onClick={() => handleVerifyPayment()}
                  >
                    {verifying ? "Checking..." : "I Have Paid — Check Status"}
                  </button>
                )}
              </div>
            )}

            {activePayment.status === "successful" && (
              <div className="qr-stage">
                <div className="pay-status-circle ok"><IconCheck size={28} /></div>
                <h3>Payment Successful!</h3>
                <span className="stock-badge stock-in">Verified · Order Confirmed</span>
                <p className="muted-sm" style={{ textAlign: "center" }}>
                  Txn Ref: <strong>{activePayment.payment.provider_payment_id}</strong><br />
                  Inventory has been updated and your cart has been cleared.
                </p>
                <div className="btn-row">
                  {activePayment.invoice && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        const inv = activePayment.invoice;
                        setActivePayment(null);
                        onViewInvoice?.(inv);
                      }}
                    >
                      View Invoice ({activePayment.invoice.invoice_number})
                    </button>
                  )}
                  <button type="button" className="catalog-btn" onClick={handleClosePayment}>
                    Done
                  </button>
                </div>
              </div>
            )}

            {activePayment.status === "failed" && (
              <div className="qr-stage">
                <div className="pay-status-circle fail"><IconClose size={28} /></div>
                <h3>Payment Failed</h3>
                <span className="stock-badge stock-out">Status: Failed</span>
                <p className="muted-sm" style={{ textAlign: "center" }}>
                  No paid invoice was generated and your inventory/cart were not affected.
                </p>
                <button type="button" className="btn-primary" onClick={handleClosePayment}>
                  Try Again
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
