import { useEffect, useState } from "react";
import { apiRequest, formatPrice } from "../lib/api.js";
import { IconCheck, IconClose, IconSparkle } from "./Icons.jsx";

export default function DemoPayPage({ token }) {
  const [state, setState] = useState({ loading: true, error: "", expired: false, demo: null });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { status: 'successful'|'failed', message, invoice_number, transaction_ref }

  useEffect(() => {
    let active = true;
    apiRequest(`/api/payments/demo/${encodeURIComponent(token)}`)
      .then((data) => {
        if (!active) return;
        setState({ loading: false, error: "", expired: Boolean(data.expired), demo: data.demo });
        if (data.demo?.status === "successful") {
          setResult({
            status: "successful",
            message: "Demo Payment Successful! (Already confirmed)",
            transaction_ref: data.demo.transaction_ref,
          });
        } else if (data.demo?.status === "failed") {
          setResult({
            status: "failed",
            message: "Demo Payment Failed.",
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setState({ loading: false, error: err.message || "Invalid or expired link.", expired: false, demo: null });
      });
    return () => { active = false; };
  }, [token]);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      const data = await apiRequest(`/api/payments/demo/${encodeURIComponent(token)}/confirm`, {
        method: "POST",
      });
      setResult({
        status: "successful",
        message: data.message || "Demo Payment Successful!",
        invoice_number: data.invoice_number,
        transaction_ref: data.transaction_ref,
      });
    } catch (err) {
      setResult({
        status: "failed",
        message: err.message || "Unable to confirm demo payment.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFail = async () => {
    setBusy(true);
    try {
      const data = await apiRequest(`/api/payments/demo/${encodeURIComponent(token)}/fail`, {
        method: "POST",
      });
      setResult({
        status: "failed",
        message: data.message || "Demo Payment Failed.",
      });
    } catch (err) {
      setResult({ status: "failed", message: err.message || "Unable to simulate failure." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="demo-pay-shell">
      <div className="demo-pay-card">
        <div className="demo-pay-brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="22" height="22" fill="none">
              <path
                d="M18 5C10.8 5 5 10.8 5 18c0 5.4 3.3 10 8 12 0-6.2 4.8-12 12.2-13.6C23 22 18.6 25.5 14 26.8c1.2.8 2.6 1.2 4 1.2 7.2 0 13-5.8 13-13C31 9.5 25.2 5 18 5Z"
                fill="currentColor"
                opacity="0.92"
              />
              <circle cx="23.5" cy="11.5" r="2.1" fill="#22d3ee" />
            </svg>
          </span>
          <div>
            <b>grovia</b>
            <small>DEMO PAYMENT PORTAL</small>
          </div>
        </div>

        <div className="demo-pay-banner">
          <IconSparkle size={12} /> DEMO TRANSACTION – NO REAL MONEY INVOLVED
        </div>

        {state.loading && (
          <div className="qr-stage">
            <p className="muted-sm">Loading demo order details...</p>
          </div>
        )}

        {!state.loading && state.error && (
          <div className="qr-stage">
            <div className="pay-status-circle fail"><IconClose size={28} /></div>
            <h2>Link Unavailable</h2>
            <p className="muted-sm" style={{ textAlign: "center" }}>{state.error}</p>
          </div>
        )}

        {!state.loading && !state.error && state.expired && !result && (
          <div className="qr-stage">
            <div className="pay-status-circle fail"><IconClose size={28} /></div>
            <h2>QR Code Expired</h2>
            <p className="muted-sm" style={{ textAlign: "center" }}>
              This demo payment link has expired. Please return to your computer and place a new demo order.
            </p>
          </div>
        )}

        {!state.loading && !state.error && state.demo && !state.expired && !result && (
          <div className="qr-stage">
            <div className="demo-pay-summary">
              <div className="summary-line">
                <span>Order ID</span>
                <strong>#{state.demo.order_id}</strong>
              </div>
              <div className="summary-line">
                <span>Customer</span>
                <strong>{state.demo.customer_name || "Grovia Customer"}</strong>
              </div>
              <div className="summary-line">
                <span>Items</span>
                <strong>{state.demo.item_count}</strong>
              </div>
              <div className="summary-line total">
                <strong>Payable Amount</strong>
                <strong className="md-price">{formatPrice(state.demo.amount)}</strong>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary full-btn demo-confirm-btn"
              disabled={busy}
              onClick={handleConfirm}
            >
              {busy ? "Confirming..." : "Confirm Demo Payment"}
            </button>

            <button
              type="button"
              className="btn-danger full-btn"
              disabled={busy}
              onClick={handleFail}
            >
              Simulate Failed Payment
            </button>

            <small className="muted-sm" style={{ textAlign: "center" }}>
              This is a simulated college project demonstration. Tapping Confirm updates your computer checkout screen immediately.
            </small>
          </div>
        )}

        {result && (
          <div className="qr-stage demo-result-anim">
            <div className={`pay-status-circle ${result.status === "successful" ? "ok" : "fail"}`}>
              {result.status === "successful" ? <IconCheck size={30} /> : <IconClose size={30} />}
            </div>
            <h2>{result.status === "successful" ? "Demo Payment Successful!" : "Demo Payment Failed"}</h2>
            <p className="muted-sm" style={{ textAlign: "center" }}>{result.message}</p>
            {result.transaction_ref && (
              <div className="stock-badge stock-in">Ref: {result.transaction_ref}</div>
            )}
            {result.invoice_number && (
              <small className="muted-sm">Invoice {result.invoice_number} is now ready on your computer.</small>
            )}
            <small className="muted-sm" style={{ textAlign: "center" }}>
              You can safely close this tab on your phone.
            </small>
          </div>
        )}
      </div>
    </div>
  );
}
