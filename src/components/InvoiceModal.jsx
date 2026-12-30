import { useRef } from "react";
import { jsPDF } from "jspdf";
import { formatDate, formatPrice } from "../lib/api.js";
import { IconClose, IconDownload } from "./Icons.jsx";

function getInvoiceStatusLabel(invoice) {
  if (invoice.payment_status_label) return invoice.payment_status_label;
  if (invoice.payment_method === "CASH" || invoice.payment_method === "demo_cash") {
    return "DEMO CASH – NOT COLLECTED";
  }
  return "SIMULATED SUCCESS";
}

function getPaymentMethodLabel(invoice) {
  const m = String(invoice.payment_method || "").toUpperCase();
  if (m === "CASH" || m === "DEMO_CASH") return "Cash Payment (DEMO)";
  return "UPI QR Payment (DEMO)";
}

export default function InvoiceModal({ invoice, onClose }) {
  const printRef = useRef(null);

  if (!invoice) return null;

  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const statusLabel = getInvoiceStatusLabel(invoice);
  const methodLabel = getPaymentMethodLabel(invoice);
  const formattedDateTime = (() => {
    const d = new Date(invoice.issued_at);
    if (Number.isNaN(d.getTime())) return formatDate(invoice.issued_at);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  })();

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    let y = 42;

    // Demo disclaimer banner
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(36, y, pageW - 72, 26, 6, 6, "FD");
    doc.setTextColor(146, 64, 14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("DEMO TRANSACTION – NO REAL MONEY INVOLVED", pageW / 2, y + 17, { align: "center" });
    y += 46;

    // Header & Branding
    doc.setTextColor(5, 150, 105);
    doc.setFontSize(26);
    doc.setFont("helvetica", "bold");
    doc.text("grovia", 36, y);
    doc.setFontSize(9);
    doc.setTextColor(75, 99, 90);
    doc.text("SMART GROCERY COMMERCE", 36, y + 14);

    doc.setTextColor(6, 33, 24);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Invoice #: ${invoice.invoice_number}`, pageW - 36, y - 4, { align: "right" });
    doc.text(`Order #: #${invoice.order_id}`, pageW - 36, y + 10, { align: "right" });
    doc.text(`Date: ${formattedDateTime}`, pageW - 36, y + 24, { align: "right" });
    y += 42;

    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(1.5);
    doc.line(36, y, pageW - 36, y);
    y += 22;

    // Customer & Payment boxes
    doc.setFillColor(244, 251, 247);
    doc.setDrawColor(209, 231, 221);
    doc.setLineWidth(0.8);
    doc.roundedRect(36, y, (pageW - 84) / 2, 78, 6, 6, "FD");
    doc.roundedRect(48 + (pageW - 84) / 2, y, (pageW - 84) / 2, 78, 6, 6, "FD");

    doc.setTextColor(5, 150, 105);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("CUSTOMER & DELIVERY", 48, y + 16);
    doc.text("PAYMENT DETAILS", 60 + (pageW - 84) / 2, y + 16);

    doc.setTextColor(6, 33, 24);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(String(invoice.customer_name || "Grovia Customer"), 48, y + 32);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    if (invoice.customer_phone) doc.text(`Phone: ${invoice.customer_phone}`, 48, y + 46);
    doc.text(String(invoice.shipping_address || "-").slice(0, 44), 48, y + 60);

    const px = 60 + (pageW - 84) / 2;
    doc.text(`Method: ${methodLabel}`, px, y + 32);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(5, 150, 105);
    doc.text(`Status: ${statusLabel}`, px, y + 46);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(6, 33, 24);
    doc.text(`Ref: ${invoice.transaction_ref || "-"}`, px, y + 60);
    y += 100;

    // Table Header
    doc.setFillColor(236, 253, 245);
    doc.rect(36, y, pageW - 72, 24, "F");
    doc.setTextColor(6, 95, 70);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text("PRODUCT", 44, y + 15);
    doc.text("QTY", 300, y + 15, { align: "right" });
    doc.text("UNIT PRICE", 385, y + 15, { align: "right" });
    doc.text("DISCOUNT", 468, y + 15, { align: "right" });
    doc.text("TOTAL", pageW - 44, y + 15, { align: "right" });
    y += 28;

    doc.setFont("helvetica", "normal");
    doc.setTextColor(6, 33, 24);
    doc.setFontSize(10);

    for (const it of items) {
      if (y > 740) {
        doc.addPage();
        y = 48;
      }
      const orig = Number(it.unit_price || 0);
      const eff =
        it.discounted_unit_price !== null && it.discounted_unit_price !== undefined
          ? Number(it.discounted_unit_price)
          : orig;
      const qty = Number(it.quantity || 1);
      const disc = Math.max(0, (orig - eff) * qty);

      doc.text(String(it.product_name || "Item").slice(0, 38), 44, y + 12);
      doc.text(String(qty), 300, y + 12, { align: "right" });
      doc.text(`Rs. ${orig.toFixed(2)}`, 385, y + 12, { align: "right" });
      doc.text(disc > 0 ? `-Rs. ${disc.toFixed(2)}` : "-", 468, y + 12, { align: "right" });
      doc.text(`Rs. ${Number(it.line_total || 0).toFixed(2)}`, pageW - 44, y + 12, { align: "right" });
      doc.setDrawColor(220, 238, 229);
      doc.line(36, y + 20, pageW - 36, y + 20);
      y += 26;
    }

    // Totals
    y += 16;
    const tx = pageW - 220;
    doc.setFontSize(10.5);
    doc.text("Subtotal", tx, y);
    doc.text(`Rs. ${Number(invoice.subtotal || 0).toFixed(2)}`, pageW - 44, y, { align: "right" });
    y += 18;
    doc.text("Discounts", tx, y);
    doc.text(`-Rs. ${Number(invoice.discount_total || 0).toFixed(2)}`, pageW - 44, y, { align: "right" });
    y += 12;
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(1.5);
    doc.line(tx, y, pageW - 36, y);
    y += 20;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(5, 150, 105);
    doc.text("Final Payable", tx, y);
    doc.text(`Rs. ${Number(invoice.total_paid || 0).toFixed(2)}`, pageW - 44, y, { align: "right" });

    // Footer disclaimer
    y += 46;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(92, 124, 111);
    doc.text(
      "DEMO TRANSACTION – NO REAL MONEY INVOLVED. This is not a genuine payment receipt.",
      pageW / 2,
      y,
      { align: "center" }
    );

    doc.save(`grovia-invoice-${invoice.invoice_number}.pdf`);
  };

  const handlePrint = () => {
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
  <title>Grovia Demo Invoice ${invoice.invoice_number}</title>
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
    .inv-paid { color: #047857; font-weight: 800; }
    @media print { body { padding: 16px; } }
  </style>
</head>
<body>${content.innerHTML}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Grovia Demo Invoice" onClick={onClose}>
      <div className="modal-card modal-wide invoice-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <span className="eyebrow"><span className="spark">✦</span> DEMO INVOICE</span>
            <h2>{invoice.invoice_number}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close invoice">
            <IconClose size={16} />
          </button>
        </div>

        <div ref={printRef} className="invoice-paper">
          <div className="test-banner">
            DEMO TRANSACTION – NO REAL MONEY INVOLVED
          </div>

          <div className="inv-head">
            <div>
              <div className="inv-brand">grovia</div>
              <div className="inv-sub">Smart Grocery Commerce</div>
            </div>
            <div className="inv-meta">
              <div><strong>Invoice #:</strong> {invoice.invoice_number}</div>
              <div><strong>Order #:</strong> #{invoice.order_id}</div>
              <div><strong>Date:</strong> {formattedDateTime}</div>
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
              <div><strong>Method:</strong> {methodLabel}</div>
              <div><strong>Status:</strong> <span className="inv-paid">{statusLabel}</span></div>
              <div><strong>Ref:</strong> {invoice.transaction_ref || "—"}</div>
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
                  const eff =
                    it.discounted_unit_price !== null && it.discounted_unit_price !== undefined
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
              <span>Final Payable</span>
              <span>{formatPrice(invoice.total_paid)}</span>
            </div>
          </div>

          <div className="inv-foot">
          DEMO TRANSACTION – NO REAL MONEY INVOLVED. This simulated college project invoice is not a genuine payment receipt.
          </div>
        </div>

        <div className="btn-row invoice-actions">
          <button type="button" className="btn-primary" onClick={handleDownloadPdf}>
            <IconDownload size={15} /> Download PDF
          </button>
          <button type="button" className="catalog-btn" onClick={handlePrint}>
            Print Invoice
          </button>
          <button type="button" className="catalog-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
