import { useRef } from "react";
import { formatDate, formatPrice } from "../lib/api.js";
import { IconClose, IconDownload } from "./Icons.jsx";

export default function InvoiceModal({ invoice, onClose }) {
  const printRef = useRef(null);

  if (!invoice) return null;

  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const paymentLabel =
    invoice.payment_method === "test_upi_qr"
      ? "UPI QR (TEST MODE)"
      : invoice.payment_method === "upi_qr"
      ? "UPI QR (Razorpay)"
      : String(invoice.payment_method || "UPI").replace(/_/g, " ").toUpperCase();

  const handlePrintOrPdf = () => {
    const content = printRef.current;
    if (!content) return;
    const win = window.open("", "_blank", "width=820,height=920");
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Grovia Invoice ${invoice.invoice_number}</title>
  <style>
    * { box-sizing: border-box; font-family: Inter, system-ui, -apple-system, sans-serif; }
    body { margin: 0; padding: 32px; color: #062118; background: #fff; }
    .inv-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #059669; padding-bottom: 18px; margin-bottom: 22px; }
    .inv-brand { font-size: 26px; font-weight: 800; color: #059669; letter-spacing: -0.04em; }
    .inv-sub { font-size: 11px; color: #4b635a; letter-spacing: 0.12em; text-transform: uppercase; margin-top: 2px; }
    .inv-meta { text-align: right; font-size: 13px; line-height: 1.6; }
    .inv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 22px; font-size: 13px; }
    .inv-box { padding: 14px; border: 1px solid #d1e7dd; border-radius: 10px; background: #f4fbf7; }
    .inv-box h4 { margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #059669; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #dceee5; text-align: left; }
    th { background: #ecfdf5; color: #065f46; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
    .num { text-align: right; }
    .totals { width: 280px; margin-left: auto; font-size: 13.5px; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 0; }
    .totals-row.final { border-top: 2px solid #059669; margin-top: 6px; padding-top: 10px; font-size: 17px; font-weight: 800; color: #059669; }
    .inv-foot { margin-top: 32px; padding-top: 14px; border-top: 1px solid #dceee5; font-size: 11.5px; color: #5c7c6f; text-align: center; }
    .test-banner { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; padding: 8px 12px; border-radius: 8px; font-size: 12px; font-weight: 700; margin-bottom: 16px; text-align: center; }
    @media print { body { padding: 16px; } }
  </style>
</head>
<body>
  ${content.innerHTML}
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Grovia Invoice" onClick={onClose}>
      <div className="modal-card modal-wide invoice-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="eyebrow"><span className="spark">✦</span> OFFICIAL INVOICE</span>
            <h2>{invoice.invoice_number}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close invoice">
            <IconClose size={16} />
          </button>
        </div>

        <div ref={printRef} className="invoice-paper">
          {invoice.payment_mode === "test_mode" && (
            <div className="test-banner">
              TEST MODE INVOICE — Simulated payment (no real money charged).
            </div>
          )}

          <div className="inv-head">
            <div>
              <div className="inv-brand">grovia</div>
              <div className="inv-sub">Smart Grocery Commerce</div>
            </div>
            <div className="inv-meta">
              <div><strong>Invoice #:</strong> {invoice.invoice_number}</div>
              <div><strong>Order #:</strong> #{invoice.order_id}</div>
              <div><strong>Date:</strong> {formatDate(invoice.issued_at)}</div>
            </div>
          </div>

          <div className="inv-grid">
            <div className="inv-box">
              <h4>Customer &amp; Delivery Details</h4>
              <div><strong>{invoice.customer_name || "Grovia Customer"}</strong></div>
              {invoice.customer_phone && <div>Phone: {invoice.customer_phone}</div>}
              {invoice.customer_email && <div>Email: {invoice.customer_email}</div>}
              <div>{invoice.shipping_address || "—"}</div>
            </div>
            <div className="inv-box">
              <h4>Payment Information</h4>
              <div><strong>Method:</strong> {paymentLabel}</div>
              <div><strong>Status:</strong> <span className="inv-paid">PAID</span></div>
              <div><strong>Txn Ref:</strong> {invoice.transaction_ref || "—"}</div>
            </div>
          </div>

          <div className="table-wrap">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit Price</th>
                  <th className="num">Discount</th>
                  <th className="num">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const orig = Number(it.unit_price || 0);
                  const eff = it.discounted_unit_price !== null && it.discounted_unit_price !== undefined
                    ? Number(it.discounted_unit_price)
                    : orig;
                  const qty = Number(it.quantity || 1);
                  const disc = Math.max(0, (orig - eff) * qty);
                  return (
                    <tr key={it.id || idx}>
                      <td>{it.product_name}</td>
                      <td className="num">{qty}</td>
                      <td className="num">{formatPrice(orig)}</td>
                      <td className="num">{disc > 0 ? `−${formatPrice(disc)}` : "—"}</td>
                      <td className="num">{formatPrice(it.line_total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="totals">
            <div className="totals-row">
              <span>Subtotal</span>
              <span>{formatPrice(invoice.subtotal)}</span>
            </div>
            <div className="totals-row">
              <span>Total Discounts</span>
              <span>−{formatPrice(invoice.discount_total)}</span>
            </div>
            <div className="totals-row final">
              <span>Total Paid</span>
              <span>{formatPrice(invoice.total_paid)}</span>
            </div>
          </div>

          <div className="inv-foot">
            Thank you for shopping with Grovia AI. This is a computer-generated invoice.
          </div>
        </div>

        <div className="btn-row invoice-actions">
          <button type="button" className="btn-primary" onClick={handlePrintOrPdf}>
            <IconDownload size={15} /> Download PDF / Print Invoice
          </button>
          <button type="button" className="catalog-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
