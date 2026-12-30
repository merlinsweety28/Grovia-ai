import { useEffect, useRef, useState } from "react";
import { apiRequest, formatPrice } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconCheck, IconClose, IconTrash } from "./Icons.jsx";

function createIdempotencyKey() {
  return `grovia_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

const SCAN_STATUS_LABEL = {
  waiting_for_scan: "Waiting for Scan",
  waiting_for_confirmation: "Waiting for Confirmation",
  confirmed: "Demo Payment Successful",
  failed: "Demo Payment Failed",
};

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
  const [paymentMethod, setPaymentMethod] = useState("demo_upi_qr"); // demo_upi_qr | demo_cash
  const [busy, setBusy] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [activePayment, setActivePayment] = useState(null);
  const idempotencyKeyRef = useRef("");

  useEffect(() => {
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey();
    }
  }, []);

  // Poll payment status every 2 seconds while QR modal is open and pending
  useEffect(() => {
    if (!activePayment?.order?.id || activePayment.status !== "pending") return;
    const orderId = activePayment.order.id;

    const timer = setInterval(async () => {
      try {
        const data = await apiRequest(`/api/payments/${orderId}/status`);
        const pay = data.payment;
        if (!pay) return;

        if (pay.status === "successful") {
          idempotencyKeyRef.current = createIdempotencyKey();
          setActivePayment((prev) => ({
            ...prev,
            status: "successful",
            scanStatus: "confirmed",
            order: data.order || prev.order,
            payment: pay,
            invoice: data.invoice || null,
          }));
          await onPaymentComplete?.(data);
        } else if (pay.status === "failed") {
          setActivePayment((prev) => ({
            ...prev,
            status: "failed",
            scanStatus: "failed",
            payment: pay,
            invoice: null,
          }));
          onError?.("Demo Payment Failed. Your cart remains unchanged.");
        } else if (pay.scan_status && pay.scan_status !== activePayment.scanStatus) {
          setActivePayment((prev) => ({
            ...prev,
            scanStatus: pay.scan_status,
            payment: pay,
          }));
        }
      } catch {
        /* ignore transient poll error */
      }
    }, 2000);

    return () => clearInterval(timer);
  }, [activePayment?.order?.id, activePayment?.status, activePayment?.scanStatus, onPaymentComplete, onError]);

  const handlePlaceOrder = async (e) => {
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
          payment_method: paymentMethod,
          idempotency_key: idempotencyKeyRef.current || createIdempotencyKey(),
        }),
      });

      if (paymentMethod === "demo_cash") {
        idempotencyKeyRef.current = createIdempotencyKey();
        setActivePayment({
          method: "demo_cash",
          status: "successful",
          scanStatus: "confirmed",
          order: data.order,
          payment: data.payment,
          invoice: data.invoice || null,
        });
        await onPaymentComplete?.(data);
      } else {
        setActivePayment({
          method: "demo_upi_qr",
          status: data.payment?.status || "pending",
          scanStatus: data.payment?.scan_status || "waiting_for_scan",
          order: data.order,
          payment: data.payment,
          confirmUrl: data.confirmUrl || data.payment?.upi_uri || "",
          invoice: data.invoice || null,
        });
      }
    } catch (err) {
      onError?.(err.message || "Unable to place demo order.");
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateFailure = async () => {
    if (!activePayment?.order?.id) return;
    setSimulating(true);
    try {
      const data = await apiRequest("/api/payments/verify", {
        method: "POST",
        body: JSON.stringify({
          order_id: activePayment.order.id,
          test_action: "simulate_failure",
        }),
      });
      setActivePayment((prev) => ({
        ...prev,
        status: "failed",
        scanStatus: "failed",
        payment: data.payment,
        invoice: null,
      }));
      onError?.(data.message || "Demo Payment Failed. Your cart remains unchanged.");
    } catch (err) {
      onError?.(err.message || "Unable to simulate payment failure.");
    } finally {
      setSimulating(false);
    }
  };

  const handleCloseModal = () => {
    if (activePayment?.status === "failed") {
      idempotencyKeyRef.current = createIdempotencyKey();
    }
    setActivePayment(null);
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

        <form onSubmit={handlePlaceOrder} className="panel-card form-stack checkout-card">
          <div className="panel-head-row">
            <h3>Demo Checkout</h3>
            <span className="stock-badge stock-low">DEMO PAYMENT</span>
          </div>

          <div className="summary-line"><span>Subtotal</span><span>{formatPrice(cart.subtotal)}</span></div>
          <div className="summary-line"><span>Discounts</span><span className="md-price">−{formatPrice(cart.discount_total)}</span></div>
          <div className="summary-line total"><strong>Final Payable</strong><strong className="md-price">{formatPrice(cart.total)}</strong></div>

          <div className="field">
            <span>Select Payment Method</span>
            <div className="pay-method-grid" role="radiogroup" aria-label="Payment method">
              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === "demo_upi_qr"}
                className={`pay-method-card ${paymentMethod === "demo_upi_qr" ? "selected" : ""}`}
                onClick={() => setPaymentMethod("demo_upi_qr")}
              >
                <strong>UPI QR Payment</strong>
                <small>Scan QR on phone</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === "demo_cash"}
                className={`pay-method-card ${paymentMethod === "demo_cash" ? "selected" : ""}`}
                onClick={() => setPaymentMethod("demo_cash")}
              >
                <strong>Cash Payment</strong>
                <small>Not collected (Demo)</small>
              </button>
            </div>
          </div>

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
            {busy
              ? "Processing..."
              : paymentMethod === "demo_cash"
              ? `Place Cash Order · ${formatPrice(cart.total)}`
              : `Place Order & Show QR · ${formatPrice(cart.total)}`}
          </button>

          <small className="muted-sm">
            DEMO TRANSACTION – No actual money will be transferred.
          </small>
        </form>
      </div>

      {activePayment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Demo Payment">
          <div className="modal-card payment-qr-modal">
            <div className="modal-head">
              <div>
                <span className="eyebrow">DEMO PAYMENT · NO REAL MONEY</span>
                <h2>Order #{activePayment.order.id} · {formatPrice(activePayment.order.total)}</h2>
              </div>
              <button type="button" className="icon-btn" onClick={handleCloseModal} aria-label="Close modal">
                <IconClose size={16} />
              </button>
            </div>

            {activePayment.status === "pending" && (
              <div className="qr-stage">
                <span className={`stock-badge ${activePayment.scanStatus === "waiting_for_confirmation" ? "stock-in" : "stock-low"}`}>
                  {SCAN_STATUS_LABEL[activePayment.scanStatus] || "Waiting for Scan"}
                </span>

                <div className="qr-frame">
                  {activePayment.payment?.qr_image_url && (
                    <img
                      src={activePayment.payment.qr_image_url}
                      alt="Scannable Demo Payment QR Code"
                      width="200"
                      height="200"
                    />
                  )}
                </div>

                <p className="qr-instruction">
                  Scan this QR code using your mobile phone to complete your demo payment.
                </p>
                <small className="muted-sm" style={{ textAlign: "center" }}>
                  No actual money will be transferred. Link expires in 15 minutes.
                </small>

                <div className="btn-row" style={{ justifyContent: "center" }}>
                  {activePayment.confirmUrl && (
                    <a
                      href={activePayment.confirmUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="catalog-btn"
                    >
                      Open Confirmation Page ↗
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={simulating}
                    onClick={handleSimulateFailure}
                  >
                    {simulating ? "Updating..." : "Simulate Failed Payment"}
                  </button>
                </div>
              </div>
            )}

            {activePayment.status === "successful" && (
              <div className="qr-stage demo-result-anim">
                <div className="pay-status-circle ok"><IconCheck size={30} /></div>
                <h3>
                  {activePayment.method === "demo_cash"
                    ? "Order Confirmed!"
                    : "Demo Payment Successful!"}
                </h3>
                <span className="stock-badge stock-in">
                  {activePayment.method === "demo_cash"
                    ? "DEMO CASH – NOT COLLECTED"
                    : "SIMULATED SUCCESS · ORDER CONFIRMED"}
                </span>
                <p className="muted-sm" style={{ textAlign: "center" }}>
                  Ref: <strong>{activePayment.payment?.provider_payment_id}</strong><br />
                  Inventory updated once &amp; purchased items cleared from cart.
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
                  <button type="button" className="catalog-btn" onClick={handleCloseModal}>
                    Done
                  </button>
                </div>
              </div>
            )}

            {activePayment.status === "failed" && (
              <div className="qr-stage demo-result-anim">
                <div className="pay-status-circle fail"><IconClose size={30} /></div>
                <h3>Demo Payment Failed</h3>
                <span className="stock-badge stock-out">Status: Failed</span>
                <p className="muted-sm" style={{ textAlign: "center" }}>
                  Your shopping cart remains unchanged. No paid invoice was generated and inventory was not deducted.
                </p>
                <button type="button" className="btn-primary" onClick={handleCloseModal}>
                  Retry Checkout
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
