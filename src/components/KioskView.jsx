import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDate, formatDiscountLabel, formatPrice, getProductPricing } from "../lib/api.js";
import DealsSection from "./DealsSection.jsx";

export default function KioskView({
  user,
  onOpenAuth,
  cart: sharedCart,
  onCartChange,
  onReloadCart,
  onCartAdded,
  subTab: controlledSubTab,
  onSubTabChange,
}) {
  const [localSubTab, setLocalSubTab] = useState("shop"); // shop | deals | cart | orders
  const subTab = controlledSubTab ?? localSubTab;
  const setSubTab = onSubTabChange ?? setLocalSubTab;
  const [products, setProducts] = useState([]);
  const [spotlightDeals, setSpotlightDeals] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [localCart, setLocalCart] = useState({ items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 });
  const cart = sharedCart ?? localCart;
  const setCart = onCartChange ?? setLocalCart;
  const [orders, setOrders] = useState([]);
  const [detail, setDetail] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [address, setAddress] = useState(user?.address || "");
  const [paymentMethod, setPaymentMethod] = useState("pay_on_delivery_demo");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const pageLimit = 12;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageLimit),
        availability: "available",
      });
      if (search.trim()) params.set("search", search.trim());
      if (category) params.set("category", category);
      const data = await apiRequest(`/api/products?${params.toString()}`);
      setProducts(data.products || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, category]);

  const loadCart = useCallback(async () => {
    if (onReloadCart) {
      await onReloadCart();
      return;
    }
    if (!user) {
      setLocalCart({ items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 });
      return;
    }
    try {
      const data = await apiRequest("/api/cart");
      setLocalCart(data);
    } catch { /* ignore */ }
  }, [user, onReloadCart]);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiRequest("/api/orders");
      setOrders(data.orders || []);
    } catch (err) { setError(err.message); }
  }, [user]);

  useEffect(() => {
    apiRequest("/api/categories").then((d) => setCategories(d.categories || [])).catch(() => {});
    apiRequest("/api/deals?limit=4&sort=discount_desc").then((d) => setSpotlightDeals(d.products || [])).catch(() => {});
  }, []);

  useEffect(() => { loadProducts(); }, [loadProducts]);
  useEffect(() => { loadCart(); }, [loadCart]);
  useEffect(() => { if (subTab === "orders") loadOrders(); }, [subTab, loadOrders]);

  const addToCart = async (productId, productName) => {
    if (!user) {
      onOpenAuth("customer-login");
      return;
    }
    setError("");
    setNotice("");
    try {
      const data = await apiRequest("/api/cart", {
        method: "POST",
        body: JSON.stringify({ product_id: productId, quantity: 1 }),
      });
      setCart(data);
      const msg = productName ? `Added ${productName} to cart` : "Added to your cart.";
      setNotice(msg);
      if (onCartAdded) onCartAdded(msg);
    } catch (err) { setError(err.message); }
  };

  const updateCartQty = async (productId, quantity) => {
    try {
      const data = await apiRequest(`/api/cart/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });
      setCart(data);
    } catch (err) { setError(err.message); }
  };

  const placeOrder = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const data = await apiRequest("/api/orders", {
        method: "POST",
        body: JSON.stringify({ shipping_address: address, payment_method: paymentMethod }),
      });
      setNotice(`Order #${data.order.id} placed! Stock updated in Neon PostgreSQL.`);
      await Promise.all([loadCart(), loadOrders(), loadProducts()]);
      setSubTab("orders");
    } catch (err) { setError(err.message); }
  };

  const openDetail = async (id) => {
    try {
      const data = await apiRequest(`/api/products/${id}`);
      setDetail(data);
      setReviewRating(5);
      setReviewComment("");
    } catch (err) { setError(err.message); }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!user) { onOpenAuth("customer-login"); return; }
    try {
      await apiRequest(`/api/products/${detail.product.id}/reviews`, {
        method: "POST",
        body: JSON.stringify({ rating: Number(reviewRating), comment: reviewComment }),
      });
      setNotice("Thank you! Your review has been saved.");
      openDetail(detail.product.id);
      loadProducts();
    } catch (err) { setError(err.message); }
  };

  return (
    <div className="catalog-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> GROVIA KIOSK <i /> ONLINE GROCERY STORE</span>
          <h2>Shop Groceries</h2>
        </div>
        <div className="btn-row">
          <button type="button" className={`tab-pill ${subTab === "shop" ? "active" : ""}`} onClick={() => setSubTab("shop")}>Browse</button>
          <button type="button" className={`tab-pill ${subTab === "deals" ? "active" : ""}`} onClick={() => setSubTab("deals")}>％ Deals</button>
          <button type="button" className={`tab-pill ${subTab === "cart" ? "active" : ""}`} onClick={() => setSubTab("cart")}>
            Cart ({cart.item_count || 0})
          </button>
          <button type="button" className={`tab-pill ${subTab === "orders" ? "active" : ""}`} onClick={() => setSubTab("orders")}>Orders</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      {subTab === "deals" && (
        <DealsSection
          user={user}
          onOpenAuth={onOpenAuth}
          embedded
          onOpenProductDetail={openDetail}
          onAddedToCart={(cartData, productName) => {
            setCart(cartData);
            if (onCartAdded) onCartAdded(productName ? `Added ${productName} to cart` : "Added item to cart");
          }}
        />
      )}

      {subTab === "shop" && (
        <>
          {spotlightDeals.length > 0 && !search.trim() && !category && page === 1 && (
            <section className="deal-spotlight panel-card" aria-label="Deals and Discounts">
              <div className="panel-head-row">
                <div>
                  <span className="eyebrow"><span className="spark">✦</span> LIMITED-TIME OFFERS</span>
                  <h3>Deals &amp; Discounts</h3>
                </div>
                <button type="button" className="catalog-btn-sm" onClick={() => setSubTab("deals")}>
                  View all deals →
                </button>
              </div>
              <div className="mini-prod-grid">
                {spotlightDeals.map((d) => {
                  const dp = getProductPricing(d);
                  if (!dp.hasDiscount) return null;
                  return (
                    <article key={d.id} className="mini-prod-card deal-mini-card">
                      <div className="deal-mini-top">
                        <span className="product-category">{d.category}</span>
                        <span className="discount-badge discount-badge-sm">{formatDiscountLabel(dp.discountPercentage)}</span>
                      </div>
                      <strong>{d.name}</strong>
                      <div>
                        <span className="md-price">{formatPrice(dp.sellingPrice)}</span>
                        <s className="strike-price">{formatPrice(dp.originalPrice)}</s>
                      </div>
                      <div className="btn-row-tight">
                        <button type="button" className="catalog-btn-sm" onClick={() => openDetail(d.id)}>Details</button>
                        <button type="button" className="btn-primary-sm" disabled={d.stock <= 0} onClick={() => addToCart(d.id, d.name)}>＋ Cart</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          <div className="catalog-filters">
            <input
              className="catalog-input"
              placeholder="Search fresh groceries..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            <select className="catalog-select" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {loading ? (
            <div className="catalog-state">Loading products from Neon PostgreSQL...</div>
          ) : (
            <div className="catalog-grid">
              {products.map((p) => {
                const pricing = getProductPricing(p);
                return (
                  <article key={p.id} className={`product-card ${pricing.hasDiscount ? "deal-card" : ""}`}>
                    {pricing.hasDiscount && (
                      <span className="discount-badge deal-card-badge">{formatDiscountLabel(pricing.discountPercentage)}</span>
                    )}
                    {p.image_url && (
                      <div className="product-img-wrap">
                        <img src={p.image_url} alt={p.name} loading="lazy" />
                      </div>
                    )}
                    <header className="product-top">
                      <span className="product-category">{p.category}</span>
                      <span className={`stock-badge ${p.stock <= 0 ? "stock-out" : p.stock <= 10 ? "stock-low" : "stock-in"}`}>
                        {p.stock <= 0 ? "Out of stock" : `${p.stock} in stock`}
                      </span>
                    </header>
                    <h3 className="product-title">{p.name}</h3>
                    <div className="product-brand">
                      {p.brand || "Grovia Select"} · {p.unit || "piece"}
                      {p.rating && <span className="rating-pill"> ★ {p.rating}</span>}
                    </div>
                    <p className="product-desc">{p.description || "Fresh quality grocery item."}</p>
                    <footer className="product-footer">
                      <div>
                        <strong className="product-price">{formatPrice(pricing.sellingPrice)}</strong>
                        {pricing.hasDiscount && <s className="strike-price">{formatPrice(pricing.originalPrice)}</s>}
                      </div>
                      <div className="btn-row-tight">
                        <button type="button" className="catalog-btn-sm" onClick={() => openDetail(p.id)}>Details</button>
                        <button type="button" className="btn-primary-sm" disabled={p.stock <= 0} onClick={() => addToCart(p.id, p.name)}>
                          ＋ Cart
                        </button>
                      </div>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}

          <div className="catalog-pagination">
            <button type="button" className="catalog-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
            <span>Page {page} of {totalPages}</span>
            <button type="button" className="catalog-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        </>
      )}

      {subTab === "cart" && (
        !user ? (
          <div className="panel-card center-empty">
            <p className="muted-sm">Sign in to view your saved shopping cart and check out.</p>
            <button type="button" className="btn-primary" onClick={() => onOpenAuth("customer-login")}>Sign In</button>
          </div>
        ) : cart.items.length === 0 ? (
          <div className="panel-card center-empty">
            <p className="muted-sm">Your cart is empty.</p>
            <button type="button" className="btn-primary" onClick={() => setSubTab("shop")}>Browse Groceries</button>
          </div>
        ) : (
          <div className="admin-grid-2">
            <div className="panel-card">
              <h3>Cart Items</h3>
              <ul className="simple-list">
                {cart.items.map((it) => (
                  <li key={it.product_id} className="cart-row">
                    <div>
                      <strong>{it.name}</strong>
                      <div className="muted-sm">{formatPrice(it.effective_price)} / {it.unit} · Stock: {it.stock}</div>
                    </div>
                    <div className="btn-row-tight">
                      <button type="button" className="icon-btn-sm" onClick={() => updateCartQty(it.product_id, it.quantity - 1)}>−</button>
                      <span>{it.quantity}</span>
                      <button type="button" className="icon-btn-sm" onClick={() => updateCartQty(it.product_id, it.quantity + 1)}>+</button>
                      <strong className="md-price">{formatPrice(it.line_total)}</strong>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <form onSubmit={placeOrder} className="panel-card form-stack">
              <h3>Checkout Summary</h3>
              <div className="summary-line"><span>Subtotal</span><span>{formatPrice(cart.subtotal)}</span></div>
              <div className="summary-line"><span>Discounts</span><span className="md-price">−{formatPrice(cart.discount_total)}</span></div>
              <div className="summary-line total"><strong>Total</strong><strong className="md-price">{formatPrice(cart.total)}</strong></div>

              <label className="field">
                <span>Delivery Address</span>
                <textarea className="grovia-input" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} required placeholder="Enter delivery address" />
              </label>

              <label className="field">
                <span>Payment Option (Demo — no real charge)</span>
                <select className="grovia-input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="pay_on_delivery_demo">Pay on Delivery (Demo)</option>
                  <option value="demo_upi">UPI Placeholder (Demo)</option>
                </select>
              </label>

              <button type="submit" className="btn-primary">Place Order</button>
              <small className="muted-sm">Note: No real payment gateway is charged in this build. Orders and stock updates persist in Neon PostgreSQL.</small>
            </form>
          </div>
        )
      )}

      {subTab === "orders" && (
        !user ? (
          <div className="panel-card center-empty">
            <p className="muted-sm">Sign in to view your order history.</p>
            <button type="button" className="btn-primary" onClick={() => onOpenAuth("customer-login")}>Sign In</button>
          </div>
        ) : orders.length === 0 ? (
          <div className="panel-card center-empty">
            <p className="muted-sm">You have not placed any orders yet.</p>
          </div>
        ) : (
          <div className="form-stack">
            {orders.map((o) => (
              <div key={o.id} className="panel-card">
                <div className="panel-head-row">
                  <div>
                    <strong>Order #{o.id}</strong>
                    <div className="muted-sm">{formatDate(o.created_at)} · {o.shipping_address || "No address"}</div>
                  </div>
                  <div>
                    <span className="stock-badge stock-in">{o.status}</span>{" "}
                    <strong className="md-price">{formatPrice(o.total)}</strong>
                  </div>
                </div>
                <ul className="simple-list">
                  {(o.items || []).map((i) => (
                    <li key={i.id}>
                      <span>{i.product_name} × {i.quantity}</span>
                      <span>{formatPrice(i.line_total)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      )}

      {detail && (() => {
        const dp = getProductPricing(detail.product);
        return (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-wide">
            <div className="modal-head">
              <div>
                <div className="btn-row-tight">
                  <span className="product-category">{detail.product.category}</span>
                  {dp.hasDiscount && <span className="discount-badge">{formatDiscountLabel(dp.discountPercentage)}</span>}
                </div>
                <h2>{detail.product.name}</h2>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDetail(null)}>✕</button>
            </div>
            <p className="muted-sm">{detail.product.description || "No description provided."}</p>
            <div className="panel-head-row">
              <div>
                <strong className="product-price">{formatPrice(dp.sellingPrice)}</strong>
                {dp.hasDiscount && (
                  <>
                    <s className="strike-price">{formatPrice(dp.originalPrice)}</s>
                    <span className="deal-savings inline-saving">Save {formatPrice(dp.savings)}</span>
                  </>
                )}
                <span className="muted-sm"> / {detail.product.unit || "piece"} · Stock: {detail.product.stock}</span>
              </div>
              <button type="button" className="btn-primary-sm" disabled={detail.product.stock <= 0} onClick={() => addToCart(detail.product.id, detail.product.name)}>
                ＋ Add to Cart
              </button>
            </div>

            <div className="settings-section">
              <h3>Customer Reviews ({detail.reviews.length})</h3>
              <form onSubmit={submitReview} className="inline-form compact">
                <select className="catalog-select" value={reviewRating} onChange={(e) => setReviewRating(e.target.value)}>
                  {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>★ {n}</option>)}
                </select>
                <input className="grovia-input" placeholder="Share your review..." value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
                <button type="submit" className="catalog-btn">Submit</button>
              </form>
              <ul className="simple-list">
                {detail.reviews.length === 0 && <li className="muted-sm">No reviews yet. Be the first!</li>}
                {detail.reviews.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{r.author_name}</strong> · <span className="rating-pill">★ {r.rating}</span>
                      <div className="muted-sm">{r.comment}</div>
                    </div>
                    <small className="muted-sm">{formatDate(r.updated_at)}</small>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
