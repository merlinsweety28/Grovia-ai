import { useCallback, useEffect, useState } from "react";
import { apiRequest, calculateDiscountPercentage, formatDate, formatDiscountLabel, formatPrice, getProductPricing } from "../lib/api.js";
import CategoryDropdown from "./CategoryDropdown.jsx";
import AdminDealsTab from "./AdminDealsTab.jsx";

const EMPTY_PRODUCT = {
  name: "",
  category: "Grains",
  brand: "",
  original_price: "",
  price: "",
  stock: "20",
  unit: "piece",
  image_url: "",
  description: "",
  expiry_date: "",
  is_available: true,
  admin_rating_override: "",
  admin_rating_note: "",
};

const ORDER_STATUSES = ["placed", "confirmed", "packed", "ready_for_pickup", "out_for_delivery", "shipped", "delivered", "completed", "cancelled"];

export default function AdminDashboard({ user, onOpenAdminLogin, onLogout }) {
  const [tab, setTab] = useState("overview"); // overview | products | orders | reviews
  const [dashboard, setDashboard] = useState(null);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [availFilter, setAvailFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [orders, setOrders] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [editing, setEditing] = useState(null); // null | { mode: 'create'|'edit', id?, form }
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingProductId, setLoadingProductId] = useState(null);

  const isAdmin = user?.role === "admin";
  const pageLimit = 15;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));

  const loadOverview = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest("/api/admin/dashboard");
      setDashboard(data);
    } catch (err) { setError(err.message); }
  }, [isAdmin]);

  const loadProducts = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pageLimit), sort: "id_desc" });
      if (search.trim()) params.set("search", search.trim());
      if (categoryFilter) params.set("category", categoryFilter);
      if (availFilter === "discounted") params.set("discounted", "true");
      else if (availFilter) params.set("availability", availFilter);
      const data = await apiRequest(`/api/products?${params.toString()}`);
      setProducts(data.products || []);
      setTotal(data.total || 0);
    } catch (err) { setError(err.message); }
  }, [isAdmin, page, search, categoryFilter, availFilter]);

  const loadCategories = useCallback(async () => {
    try {
      const data = await apiRequest("/api/categories");
      setCategories(data.categories || []);
    } catch { /* ignore */ }
  }, []);

  const loadOrders = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest("/api/admin/orders");
      setOrders(data.orders || []);
    } catch (err) { setError(err.message); }
  }, [isAdmin]);

  const loadReviews = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest("/api/admin/reviews");
      setReviews(data.reviews || []);
    } catch (err) { setError(err.message); }
  }, [isAdmin]);

  useEffect(() => {
    loadCategories();
    if (isAdmin) {
      loadOverview();
      loadProducts();
    }
  }, [isAdmin, loadCategories, loadOverview, loadProducts]);

  useEffect(() => {
    if (isAdmin && tab === "orders") loadOrders();
    if (isAdmin && tab === "reviews") loadReviews();
  }, [isAdmin, tab, loadOrders, loadReviews]);

  if (!isAdmin) {
    return (
      <div className="feature-panel-wrap">
        <div className="panel-card center-empty">
          <span className="eyebrow"><span className="spark">✦</span> PROTECTED AREA</span>
          <h2>Administrator Dashboard</h2>
          <p className="muted-sm">Please sign in with an administrator account to manage products, inventory, orders, and reviews.</p>
          <button type="button" className="btn-primary" onClick={onOpenAdminLogin}>
            Admin Login
          </button>
        </div>
      </div>
    );
  }

  const openCreate = () => {
    setError("");
    setNotice("");
    setEditing({ mode: "create", form: { ...EMPTY_PRODUCT, category: categories[0] || "Grains" } });
  };

  const openEdit = async (p) => {
    setError("");
    setNotice("");
    setLoadingProductId(p.id);
    try {
      // Dashboard summaries only include a few columns. Load the canonical product
      // record so the shared editor is populated without blanking omitted fields.
      const result = await apiRequest(`/api/products/${p.id}`);
      const product = result.product;
      if (!product || Number(product.id) !== Number(p.id)) {
        throw new Error("The selected product could not be loaded. Refresh the dashboard and try again.");
      }
      const pricing = getProductPricing(product);
      setEditing({
        mode: "edit",
        id: product.id,
        form: {
          name: product.name || "",
          category: product.category || "",
          brand: product.brand || "",
          original_price: pricing.hasDiscount ? pricing.originalPrice : (product.original_price ?? ""),
          price: pricing.sellingPrice,
          stock: product.stock ?? 0,
          unit: product.unit || "piece",
          image_url: product.image_url || "",
          description: product.description || "",
          expiry_date: product.expiry_date ? String(product.expiry_date).slice(0, 10) : "",
          is_available: product.is_available !== false,
          admin_rating_override: product.admin_rating_override ?? "",
          admin_rating_note: product.admin_rating_note || "",
        },
      });
    } catch (err) {
      setError(`Unable to open product #${p.id}: ${err.message}`);
    } finally {
      setLoadingProductId(null);
    }
  };

  const saveProduct = async (e) => {
    e.preventDefault();
    const sellingNum = Number(editing.form.price);
    const hasOriginal = editing.form.original_price !== "" && editing.form.original_price !== null;
    const originalNum = hasOriginal ? Number(editing.form.original_price) : null;
    if (!Number.isFinite(sellingNum) || sellingNum < 0) {
      setError("Please enter a valid non-negative selling price.");
      return;
    }
    if (originalNum !== null && (!Number.isFinite(originalNum) || originalNum < sellingNum)) {
      setError("Original price must be greater than or equal to the selling price.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        ...editing.form,
        price: sellingNum,
        original_price: originalNum,
        stock: parseInt(editing.form.stock, 10) || 0,
        admin_rating_override: editing.form.admin_rating_override === "" ? null : Number(editing.form.admin_rating_override),
      };
      if (editing.mode === "create") {
        await apiRequest("/api/products", { method: "POST", body: JSON.stringify(payload) });
        setNotice("Product created and persisted in Neon PostgreSQL.");
      } else {
        await apiRequest(`/api/products/${editing.id}`, { method: "PUT", body: JSON.stringify(payload) });
        setNotice(`Product #${editing.id} updated in Neon PostgreSQL.`);
      }
      setEditing(null);
      await Promise.all([loadProducts(), loadOverview(), loadCategories()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleProductStatus = async (p) => {
    const nextAvailable = p.is_available === false;
    try {
      await apiRequest(`/api/products/${p.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_available: nextAvailable }),
      });
      setNotice(`Product "${p.name}" ${nextAvailable ? "activated" : "deactivated"}.`);
      await Promise.all([loadProducts(), loadOverview()]);
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteProduct = async (p) => {
    if (!window.confirm(`Permanently delete "${p.name}" (ID #${p.id}) from Neon PostgreSQL?`)) return;
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/products/${p.id}`, { method: "DELETE" });
      setNotice(`Deleted "${p.name}" from Neon PostgreSQL.`);
      await Promise.all([loadProducts(), loadOverview()]);
    } catch (err) { setError(err.message); }
  };

  const updateOrderStatus = async (orderId, status) => {
    try {
      await apiRequest(`/api/admin/orders/${orderId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setNotice(`Order #${orderId} updated to ${status}.`);
      loadOrders();
      loadOverview();
    } catch (err) { setError(err.message); }
  };

  const toggleReviewHidden = async (r) => {
    try {
      await apiRequest(`/api/admin/reviews/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_hidden: !r.is_hidden }),
      });
      loadReviews();
    } catch (err) { setError(err.message); }
  };

  const deleteReview = async (id) => {
    if (!window.confirm("Delete this customer review?")) return;
    try {
      await apiRequest(`/api/admin/reviews/${id}`, { method: "DELETE" });
      loadReviews();
    } catch (err) { setError(err.message); }
  };

  const stats = dashboard?.stats || {};

  return (
    <div className="admin-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> GROVIA ADMIN <i /> LIVE NEON MANAGEMENT</span>
          <h2>Admin Dashboard</h2>
        </div>
        <div className="btn-row">
          <button type="button" className="btn-primary" onClick={openCreate}>＋ Add Product</button>
          <button type="button" className="catalog-btn" onClick={onLogout}>Logout</button>
        </div>
      </div>

      <div className="auth-tabs">
        {[
          ["overview", "Overview"],
          ["products", "Products CRUD"],
          ["deals", "Deals & Promos"],
          ["orders", "Orders"],
          ["reviews", "Ratings & Reviews"],
        ].map(([k, label]) => (
          <button key={k} type="button" className={`tab-pill ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      {tab === "overview" && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card"><span>Total Products</span><strong>{(stats.totalProducts ?? 0).toLocaleString("en-IN")}</strong></div>
            <div className="kpi-card kpi-deal"><span>Active Deals</span><strong>{stats.discountedProducts ?? 0}</strong></div>
            <div className="kpi-card"><span>Categories</span><strong>{stats.totalCategories ?? 0}</strong></div>
            <div className="kpi-card"><span>Customers</span><strong>{stats.totalCustomers ?? 0}</strong></div>
            <div className="kpi-card"><span>Orders</span><strong>{stats.totalOrders ?? 0}</strong></div>
            <div className="kpi-card"><span>Demo Sales</span><strong>{formatPrice(stats.totalSales ?? 0)}</strong></div>
            <div className="kpi-card"><span>Today</span><strong>{formatPrice(stats.dailySales ?? 0)}</strong></div>
            <div className="kpi-card"><span>This Month</span><strong>{formatPrice(stats.monthlySales ?? 0)}</strong></div>
            <div className="kpi-card kpi-warn"><span>Low Stock (≤10)</span><strong>{stats.lowStockProducts ?? 0}</strong></div>
          </div>

          <div className="admin-grid-2">
            <div className="panel-card">
              <h3>Low-Stock Products</h3>
              <ul className="simple-list">
                {(dashboard?.lowStockList || []).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="admin-low-stock-select"
                      onClick={() => openEdit(p)}
                      disabled={loadingProductId === p.id}
                      aria-label={`Edit ${p.name}, ${p.stock} in stock`}
                    >
                      <span>{loadingProductId === p.id ? "Loading product…" : p.name} <small className="muted-sm">({p.category})</small></span>
                      <span className="stock-badge stock-low">{p.stock} left</span>
                    </button>
                  </li>
                ))}
                {(dashboard?.lowStockList || []).length === 0 && <li className="muted-sm">All products are well stocked!</li>}
              </ul>
            </div>

            <div className="panel-card">
              <h3>Recent Orders</h3>
              <ul className="simple-list">
                {(dashboard?.recentOrders || []).map((o) => (
                  <li key={o.id}>
                    <span>#{o.id} · {o.customer_name}</span>
                    <span className="md-price">{formatPrice(o.total)} · {o.status}</span>
                  </li>
                ))}
                {(dashboard?.recentOrders || []).length === 0 && <li className="muted-sm">No orders placed yet.</li>}
              </ul>
            </div>
            <div className="panel-card">
              <h3>Best-Selling Products</h3>
              <ul className="simple-list">
                {(dashboard?.bestSelling || []).map((p) => <li key={p.product_name}><span>{p.product_name}</span><span>{p.units} units</span></li>)}
                {(dashboard?.bestSelling || []).length === 0 && <li className="muted-sm">No completed demo orders yet.</li>}
              </ul>
            </div>
          </div>

          <div className="panel-card">
            <h3>Recent Product Updates</h3>
            <ul className="simple-list">
              {(dashboard?.recentUpdates || []).map((u) => (
                <li key={u.id}>
                  <span>{u.name} <small className="muted-sm">({u.category})</small></span>
                  <small className="muted-sm">{formatPrice(u.price)} · Updated {formatDate(u.updated_at)}</small>
                </li>
              ))}
              {(dashboard?.recentUpdates || []).length === 0 && <li className="muted-sm">No recent metadata updates yet.</li>}
            </ul>
          </div>
        </>
      )}

      {tab === "products" && (
        <>
          <div className="catalog-filters">
            <input
              className="catalog-input"
              placeholder="Search products by name, brand, description..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            <CategoryDropdown
              variant="filter"
              value={categoryFilter}
              options={categories}
              allOptionLabel="All Categories"
              placeholder="All Categories"
              ariaLabel="Filter by category"
              onChange={(nextCategory) => { setCategoryFilter(nextCategory); setPage(1); }}
            />
            <select className="catalog-select" value={availFilter} onChange={(e) => { setAvailFilter(e.target.value); setPage(1); }}>
              <option value="">All Products</option>
              <option value="discounted">Discounted / Deals</option>
              <option value="in_stock">In Stock</option>
              <option value="low_stock">Low Stock</option>
              <option value="out_of_stock">Out of Stock</option>
              <option value="unavailable">Hidden / Unavailable</option>
            </select>
          </div>

          <div className="table-wrap panel-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Rating</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td>#{p.id}</td>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="muted-sm">{p.brand || "Unbranded"} · {p.unit || "piece"}</div>
                    </td>
                    <td>{p.category}</td>
                    <td>
                      {(() => {
                        const pricing = getProductPricing(p);
                        return pricing.hasDiscount ? (
                          <div className="admin-price-cell">
                            <strong className="md-price">{formatPrice(pricing.sellingPrice)}</strong>{" "}
                            <s className="muted-sm">{formatPrice(pricing.originalPrice)}</s>
                            <div><span className="discount-badge discount-badge-sm">{formatDiscountLabel(pricing.discountPercentage)}</span></div>
                          </div>
                        ) : formatPrice(pricing.sellingPrice);
                      })()}
                    </td>
                    <td>{p.stock}</td>
                    <td>{p.rating ? `★ ${p.rating}` : "—"}</td>
                    <td>
                      <span className={`stock-badge ${p.is_available === false ? "stock-out" : p.stock <= 10 ? "stock-low" : "stock-in"}`}>
                        {p.is_available === false ? "Unavailable" : p.stock <= 0 ? "Out" : p.stock <= 10 ? "Low" : "Active"}
                      </span>
                    </td>
                    <td>
                      <div className="btn-row-tight">
                        <button type="button" className="catalog-btn-sm" onClick={() => toggleProductStatus(p)}>
                          {p.is_available === false ? "Activate" : "Deactivate"}
                        </button>
                        <button type="button" className="catalog-btn-sm" onClick={() => openEdit(p)}>Edit</button>
                        <button type="button" className="btn-danger-sm" onClick={() => deleteProduct(p)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="catalog-pagination">
            <button type="button" className="catalog-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
            <span>Page {page} of {totalPages} ({total.toLocaleString("en-IN")} total)</span>
            <button type="button" className="catalog-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        </>
      )}

      {tab === "deals" && (
        <AdminDealsTab onDealsChanged={() => { loadOverview(); loadProducts(); }} />
      )}

      {tab === "orders" && (
        <div className="table-wrap panel-card">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Items</th>
                <th>Total</th>
                <th>Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && <tr><td colSpan={6} className="muted-sm">No customer orders yet.</td></tr>}
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>#{o.id}</td>
                  <td><strong>{o.customer_name}</strong><div className="muted-sm">{o.username}</div></td>
                  <td>{(o.items || []).map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}</td>
                  <td className="md-price"><strong>{formatPrice(o.total)}</strong></td>
                  <td>{formatDate(o.created_at)}</td>
                  <td>
                    <select className="catalog-select" value={o.status} onChange={(e) => updateOrderStatus(o.id, e.target.value)}>
                      {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "reviews" && (
        <div className="table-wrap panel-card">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Customer</th>
                <th>Rating</th>
                <th>Comment</th>
                <th>Visibility</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {reviews.length === 0 && <tr><td colSpan={6} className="muted-sm">No customer reviews submitted yet.</td></tr>}
              {reviews.map((r) => (
                <tr key={r.id}>
                  <td>{r.product_name}</td>
                  <td>{r.author_name}</td>
                  <td>★ {r.rating}/5</td>
                  <td>{r.comment || "—"}</td>
                  <td>{r.is_hidden ? <span className="stock-badge stock-out">Hidden</span> : <span className="stock-badge stock-in">Visible</span>}</td>
                  <td>
                    <div className="btn-row-tight">
                      <button type="button" className="catalog-btn-sm" onClick={() => toggleReviewHidden(r)}>
                        {r.is_hidden ? "Restore" : "Hide"}
                      </button>
                      <button type="button" className="btn-danger-sm" onClick={() => deleteReview(r.id)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-wide">
            <div className="modal-head">
              <h2>{editing.mode === "create" ? "Add New Product" : `Edit Product #${editing.id}`}</h2>
              <button type="button" className="icon-btn" onClick={() => setEditing(null)}>✕</button>
            </div>
            <form onSubmit={saveProduct} className="form-stack">
              <div className="form-row-2">
                <label className="field"><span>Product Name *</span>
                  <input className="grovia-input" required value={editing.form.name} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, name: e.target.value } })} />
                </label>
                <div className="field"><span>Category</span>
                  <CategoryDropdown
                    variant="form"
                    value={editing.form.category}
                    options={categories}
                    placeholder="Select category"
                    allowCustom
                    ariaLabel="Product category"
                    onChange={(nextCategory) => setEditing({ ...editing, form: { ...editing.form, category: nextCategory } })}
                  />
                </div>
              </div>
              {(() => {
                const origVal = editing.form.original_price;
                const sellVal = editing.form.price;
                const hasOrig = origVal !== "" && origVal !== null;
                const origNum = Number(origVal);
                const sellNum = Number(sellVal);
                const invalidDiscount = hasOrig && sellVal !== "" && Number.isFinite(origNum) && Number.isFinite(sellNum) && origNum < sellNum;
                const previewPct = hasOrig && !invalidDiscount ? calculateDiscountPercentage(origVal, sellVal) : 0;
                return (
                  <>
                    <div className="form-row-3">
                      <label className="field"><span>Original Price (₹, optional)</span>
                        <input className="grovia-input" type="number" step="0.01" min="0" placeholder="MRP / before discount" value={editing.form.original_price} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, original_price: e.target.value } })} />
                      </label>
                      <label className="field"><span>Selling Price (₹) *</span>
                        <input className="grovia-input" type="number" step="0.01" min="0" required placeholder="Actual price" value={editing.form.price} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, price: e.target.value } })} />
                      </label>
                      <label className="field"><span>Discount % (Auto)</span>
                        <div className={`discount-preview ${invalidDiscount ? "is-error" : previewPct > 0 ? "is-active" : ""}`}>
                          {invalidDiscount
                            ? "Original < Selling!"
                            : previewPct > 0
                            ? formatDiscountLabel(previewPct)
                            : "No discount (0%)"}
                        </div>
                      </label>
                    </div>
                    <div className="form-row-2">
                      <label className="field"><span>Stock Quantity *</span>
                        <input className="grovia-input" type="number" min="0" required value={editing.form.stock} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, stock: e.target.value } })} />
                      </label>
                      <label className="field"><span>Unit (kg, g, litre, packet...)</span>
                        <input className="grovia-input" value={editing.form.unit} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, unit: e.target.value } })} />
                      </label>
                    </div>
                  </>
                );
              })()}
              <div className="form-row-2">
                <label className="field"><span>Brand</span>
                  <input className="grovia-input" value={editing.form.brand} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, brand: e.target.value } })} />
                </label>
                <label className="field"><span>Expiry Date</span>
                  <input className="grovia-input" type="date" value={editing.form.expiry_date} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, expiry_date: e.target.value } })} />
                </label>
              </div>
              <label className="field"><span>Image URL</span>
                <input className="grovia-input" type="url" placeholder="https://..." value={editing.form.image_url} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, image_url: e.target.value } })} />
              </label>
              <label className="field"><span>Description</span>
                <textarea className="grovia-input" rows={2} value={editing.form.description} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, description: e.target.value } })} />
              </label>
              <div className="form-row-2">
                <label className="field"><span>Manual Rating Adjustment (1–5, audited)</span>
                  <input className="grovia-input" type="number" min="1" max="5" step="0.1" value={editing.form.admin_rating_override} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, admin_rating_override: e.target.value } })} />
                </label>
                <label className="field"><span>Adjustment Reason / Note</span>
                  <input className="grovia-input" value={editing.form.admin_rating_note} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, admin_rating_note: e.target.value } })} />
                </label>
              </div>
              <label className="checkbox-row">
                <input type="checkbox" checked={editing.form.is_available} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, is_available: e.target.checked } })} />
                <span>Product is available for sale in Kiosk</span>
              </label>
              <div className="btn-row">
                <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving..." : "Save to Neon Database"}</button>
                <button type="button" className="catalog-btn" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
