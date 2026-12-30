import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDate, formatDiscountLabel, formatPrice } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconClose, IconSearch } from "./Icons.jsx";

const DEAL_TYPE_OPTIONS = [
  { value: "hot_deal", label: "Today's Hot Deals" },
  { value: "flash_sale", label: "Flash Sales" },
  { value: "bestseller", label: "Bestselling Deals" },
  { value: "limited_time", label: "Limited-Time Offers" },
];

const DEAL_TYPE_LABEL = Object.fromEntries(DEAL_TYPE_OPTIONS.map((o) => [o.value, o.label]));

function toLocalDatetimeInput(date) {
  const d = date ? new Date(date) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminDealsTab({ onDealsChanged }) {
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Modal state for creating/editing deals
  const [modal, setModal] = useState(null);
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState([]);
  const [searchingProducts, setSearchingProducts] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/api/admin/deals");
      setDeals(data.deals || []);
    } catch (err) {
      setError(err.message || "Unable to load deals");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDeals();
  }, [loadDeals]);

  const searchProducts = async (q) => {
    setProductQuery(q);
    if (!q.trim()) {
      setProductResults([]);
      return;
    }
    setSearchingProducts(true);
    try {
      const data = await apiRequest(`/api/products?search=${encodeURIComponent(q.trim())}&limit=8`);
      setProductResults(data.products || []);
    } catch {
      setProductResults([]);
    } finally {
      setSearchingProducts(false);
    }
  };

  const openCreate = () => {
    setError("");
    setNotice("");
    const now = new Date();
    const expiry = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    setProductQuery("");
    setProductResults([]);
    setModal({
      mode: "create",
      selectedProduct: null,
      form: {
        deal_type: "hot_deal",
        original_price: "",
        discount_percentage: "15",
        start_date: toLocalDatetimeInput(now),
        expiry_date: toLocalDatetimeInput(expiry),
        is_active: true,
      },
    });
  };

  const openEdit = (d) => {
    setError("");
    setNotice("");
    setModal({
      mode: "edit",
      id: d.id,
      selectedProduct: {
        id: d.product_id,
        name: d.product_name,
        category: d.product_category,
        image_url: d.image_url,
      },
      form: {
        deal_type: d.deal_type,
        original_price: String(d.original_price),
        discount_percentage: String(d.discount_percentage),
        start_date: toLocalDatetimeInput(d.start_date),
        expiry_date: toLocalDatetimeInput(d.expiry_date),
        is_active: Boolean(d.is_active),
      },
    });
  };

  const selectProduct = (p) => {
    setModal((prev) => ({
      ...prev,
      selectedProduct: p,
      form: {
        ...prev.form,
        original_price: String(p.original_price ?? p.price),
      },
    }));
    setProductResults([]);
    setProductQuery(p.name);
  };

  const saveDeal = async (e) => {
    e.preventDefault();
    if (!modal.selectedProduct) {
      setError("Please search and select a product first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        product_id: modal.selectedProduct.id,
        deal_type: modal.form.deal_type,
        original_price: Number(modal.form.original_price),
        discount_percentage: Number(modal.form.discount_percentage),
        start_date: new Date(modal.form.start_date).toISOString(),
        expiry_date: new Date(modal.form.expiry_date).toISOString(),
        is_active: Boolean(modal.form.is_active),
      };
      if (modal.mode === "create") {
        await apiRequest("/api/admin/deals", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Deal created for "${modal.selectedProduct.name}".`);
      } else {
        await apiRequest(`/api/admin/deals/${modal.id}`, { method: "PUT", body: JSON.stringify(payload) });
        setNotice(`Deal #${modal.id} updated.`);
      }
      setModal(null);
      await loadDeals();
      if (onDealsChanged) onDealsChanged();
    } catch (err) {
      setError(err.message || "Unable to save deal");
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (d) => {
    setError("");
    try {
      await apiRequest(`/api/admin/deals/${d.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !d.is_active }),
      });
      setNotice(`Deal #${d.id} ${d.is_active ? "deactivated" : "activated"}.`);
      await loadDeals();
      if (onDealsChanged) onDealsChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteDeal = async (d) => {
    if (!window.confirm(`Delete promotional deal for "${d.product_name}"? The product itself will remain intact at its original price.`)) return;
    setError("");
    try {
      await apiRequest(`/api/admin/deals/${d.id}`, { method: "DELETE" });
      setNotice(`Deal removed. "${d.product_name}" now shows its original price.`);
      await loadDeals();
      if (onDealsChanged) onDealsChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const previewOrig = modal ? Number(modal.form.original_price || 0) : 0;
  const previewPct = modal ? Number(modal.form.discount_percentage || 0) : 0;
  const previewSell = previewOrig > 0 && previewPct > 0 && previewPct <= 95
    ? Math.round(previewOrig * (1 - previewPct / 100) * 100) / 100
    : previewOrig;

  return (
    <div className="form-stack">
      <div className="panel-head-row">
        <div>
          <h3>Promotional Deals Management</h3>
          <p className="muted-sm">
            Only products listed here with status <strong>active</strong> and a valid date window show discounts. All other products always display their original price.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}>＋ Create Deal</button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      <div className="table-wrap panel-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Section</th>
              <th>Original</th>
              <th>Discount</th>
              <th>Deal Price</th>
              <th>Window</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={8} className="muted-sm">Loading deals from Neon PostgreSQL...</td></tr>
            )}
            {!loading && deals.length === 0 && (
              <tr>
                <td colSpan={8} className="muted-sm">
                  No promotional deals created yet. Click &ldquo;+ Create Deal&rdquo; to select a product and schedule a discount.
                </td>
              </tr>
            )}
            {deals.map((d) => (
              <tr key={d.id}>
                <td>
                  <div className="admin-deal-prod">
                    <div className="admin-deal-thumb">
                      <ProductImage product={{ name: d.product_name, category: d.product_category, image_url: d.image_url }} alt={d.product_name} />
                    </div>
                    <div>
                      <strong>{d.product_name}</strong>
                      <div className="muted-sm">#{d.product_id} · {d.product_category}</div>
                    </div>
                  </div>
                </td>
                <td>{DEAL_TYPE_LABEL[d.deal_type] || d.deal_type}</td>
                <td><s>{formatPrice(d.original_price)}</s></td>
                <td><span className="discount-badge discount-badge-sm">{formatDiscountLabel(d.discount_percentage)}</span></td>
                <td><strong className="md-price">{formatPrice(d.discounted_price)}</strong></td>
                <td>
                  <div className="muted-sm">{formatDate(d.start_date)} → {formatDate(d.expiry_date)}</div>
                </td>
                <td>
                  <span className={`stock-badge ${d.deal_status === "active" ? "stock-in" : d.deal_status === "scheduled" ? "stock-low" : "stock-out"}`}>
                    {d.deal_status}
                  </span>
                </td>
                <td>
                  <div className="btn-row-tight">
                    <button type="button" className="catalog-btn-sm" onClick={() => openEdit(d)}>Edit</button>
                    <button type="button" className="catalog-btn-sm" onClick={() => toggleStatus(d)}>
                      {d.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <button type="button" className="btn-danger-sm" onClick={() => deleteDeal(d)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setModal(null)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{modal.mode === "create" ? "Create Promotional Deal" : `Edit Deal #${modal.id}`}</h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><IconClose size={16} /></button>
            </div>

            <form onSubmit={saveDeal} className="form-stack">
              {modal.mode === "create" && (
                <div className="field">
                  <span>Search &amp; Select Product from Neon *</span>
                  <div className="search-input-wrap">
                    <IconSearch size={15} className="search-icon" />
                    <input
                      className="grovia-input"
                      style={{ paddingLeft: 36 }}
                      value={productQuery}
                      onChange={(e) => searchProducts(e.target.value)}
                      placeholder="Type product name (e.g. Rice, Milk, Apple)..."
                    />
                  </div>
                  {searchingProducts && <small className="muted-sm">Searching products...</small>}
                  {productResults.length > 0 && (
                    <div className="admin-search-results">
                      {productResults.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="admin-search-option"
                          onClick={() => selectProduct(p)}
                        >
                          <span><strong>#{p.id} {p.name}</strong> · <small>{p.category}</small></span>
                          <span className="md-price">{formatPrice(p.original_price ?? p.price)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {modal.selectedProduct && (
                <div className="admin-selected-prod">
                  <div className="admin-deal-thumb">
                    <ProductImage product={modal.selectedProduct} alt={modal.selectedProduct.name} />
                  </div>
                  <div>
                    <strong>{modal.selectedProduct.name}</strong>
                    <div className="muted-sm">Product #{modal.selectedProduct.id} · {modal.selectedProduct.category}</div>
                  </div>
                </div>
              )}

              <div className="form-row-2">
                <label className="field">
                  <span>Deal Section</span>
                  <select
                    className="grovia-input"
                    value={modal.form.deal_type}
                    onChange={(e) => setModal({ ...modal, form: { ...modal.form, deal_type: e.target.value } })}
                  >
                    {DEAL_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>Original Price (₹)</span>
                  <input
                    className="grovia-input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={modal.form.original_price}
                    onChange={(e) => setModal({ ...modal, form: { ...modal.form, original_price: e.target.value } })}
                  />
                </label>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span>Discount Percentage (%)</span>
                  <input
                    className="grovia-input"
                    type="number"
                    step="0.01"
                    min="1"
                    max="95"
                    required
                    value={modal.form.discount_percentage}
                    onChange={(e) => setModal({ ...modal, form: { ...modal.form, discount_percentage: e.target.value } })}
                  />
                </label>
                <div className="field">
                  <span>Calculated Deal Price</span>
                  <div className="discount-preview is-active">
                    {formatPrice(previewSell)} (Save {formatPrice(Math.max(0, previewOrig - previewSell))})
                  </div>
                </div>
              </div>

              <div className="form-row-2">
                <label className="field">
                  <span>Start Date</span>
                  <input
                    className="grovia-input"
                    type="datetime-local"
                    required
                    value={modal.form.start_date}
                    onChange={(e) => setModal({ ...modal, form: { ...modal.form, start_date: e.target.value } })}
                  />
                </label>
                <label className="field">
                  <span>Expiry Date</span>
                  <input
                    className="grovia-input"
                    type="datetime-local"
                    required
                    value={modal.form.expiry_date}
                    onChange={(e) => setModal({ ...modal, form: { ...modal.form, expiry_date: e.target.value } })}
                  />
                </label>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={modal.form.is_active}
                  onChange={(e) => setModal({ ...modal, form: { ...modal.form, is_active: e.target.checked } })}
                />
                <span>Active deal (uncheck to deactivate without deleting)</span>
              </label>

              <div className="btn-row">
                <button type="submit" className="btn-primary" disabled={busy}>
                  {busy ? "Saving..." : modal.mode === "create" ? "Create Deal" : "Save Deal"}
                </button>
                <button type="button" className="catalog-btn" onClick={() => setModal(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
