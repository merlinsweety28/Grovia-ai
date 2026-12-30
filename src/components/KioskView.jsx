import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDate, formatDiscountLabel, formatPrice, getProductPricing } from "../lib/api.js";
import DealsSection from "./DealsSection.jsx";
import ProductImage from "./ProductImage.jsx";
import CheckoutPanel from "./CheckoutPanel.jsx";
import InvoiceModal from "./InvoiceModal.jsx";
import {
  IconCart,
  IconCheck,
  IconClose,
  IconPackage,
  IconSearch,
  IconSparkle,
  IconStar,
} from "./Icons.jsx";

export default function KioskView({
  user,
  onOpenAuth,
  cart: sharedCart,
  onCartChange,
  onReloadCart,
  onCartAdded,
  subTab: controlledSubTab,
  onSubTabChange,
  onOpenCombos,
  refreshKey = 0,
}) {
  const [localSubTab, setLocalSubTab] = useState("shop");
  const subTab = controlledSubTab ?? localSubTab;
  const setSubTab = onSubTabChange ?? setLocalSubTab;
  const [products, setProducts] = useState([]);
  const [spotlightDeals, setSpotlightDeals] = useState([]);
  const [storeCategories, setStoreCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [storeCategory, setStoreCategory] = useState("all");
  const [sort, setSort] = useState("id_asc");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [localCart, setLocalCart] = useState({ items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 });
  const cart = sharedCart ?? localCart;
  const setCart = onCartChange ?? setLocalCart;
  const [orders, setOrders] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [wishlistIds, setWishlistIds] = useState(new Set());
  const [detail, setDetail] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [activeInvoice, setActiveInvoice] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [addedId, setAddedId] = useState(null);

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
        sort,
      });
      if (search.trim()) params.set("search", search.trim());
      if (storeCategory && storeCategory !== "all") params.set("storeCategory", storeCategory);
      const data = await apiRequest(`/api/products?${params.toString()}`);
      setProducts(data.products || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, storeCategory, sort]);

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
    apiRequest("/api/store-categories").then((d) => setStoreCategories(d.categories || [])).catch(() => {});
    apiRequest("/api/deals?dealType=hot_deal&limit=4&sort=discount_desc").then((d) => setSpotlightDeals(d.products || [])).catch(() => {});
  }, [refreshKey]);

  useEffect(() => { loadProducts(); }, [loadProducts, refreshKey]);
  useEffect(() => { loadCart(); }, [loadCart, refreshKey]);
  useEffect(() => { if (subTab === "orders") loadOrders(); }, [subTab, loadOrders, refreshKey]);

  const loadWishlist = useCallback(async () => {
    if (!user) { setWishlist([]); setWishlistIds(new Set()); return; }
    try {
      const data = await apiRequest("/api/wishlist");
      setWishlist(data.products || []);
      setWishlistIds(new Set((data.products || []).map((item) => Number(item.id))));
    } catch (err) { setError(err.message); }
  }, [user]);
  useEffect(() => { loadWishlist(); }, [loadWishlist, refreshKey]);

  const toggleFavourite = async (product) => {
    if (!user) { onOpenAuth("customer-login"); return; }
    const isSaved = wishlistIds.has(Number(product.id));
    try {
      if (isSaved) await apiRequest(`/api/wishlist/${product.id}`, { method: "DELETE" });
      else await apiRequest(`/api/wishlist/${product.id}`, { method: "POST" });
      setWishlistIds((prev) => {
        const next = new Set(prev);
        if (isSaved) next.delete(Number(product.id)); else next.add(Number(product.id));
        return next;
      });
      if (subTab === "wishlist") loadWishlist();
      setNotice(isSaved ? "Removed from wishlist." : "Saved to wishlist.");
    } catch (err) { setError(err.message); }
  };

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
      setAddedId(productId);
      setTimeout(() => setAddedId((prev) => (prev === productId ? null : prev)), 1500);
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

  const removeCartItem = async (productId) => {
    try {
      const data = await apiRequest(`/api/cart/${productId}`, { method: "DELETE" });
      setCart(data);
    } catch (err) { setError(err.message); }
  };

  const handleViewInvoice = async (orderId) => {
    setError("");
    try {
      const data = await apiRequest(`/api/invoices/${orderId}`);
      setActiveInvoice(data.invoice);
    } catch (err) {
      setError(err.message || "Invoice is not available for this order.");
    }
  };

  const handlePaymentComplete = async (data) => {
    setNotice(
      data?.invoice
        ? `Order #${data.order.id} confirmed! Invoice ${data.invoice.invoice_number} generated.`
        : `Order #${data.order.id} confirmed!`
    );
    await Promise.all([loadCart(), loadOrders(), loadProducts()]);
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

  const headingByTab = {
    shop: { eyebrow: "GROVIA STORE", meta: "LIVE NEON CATALOG", title: "Fresh Groceries", sub: `${total.toLocaleString("en-IN")} live products ready to shop` },
    deals: { eyebrow: "LIMITED OFFERS", meta: "DEALS & DISCOUNTS", title: "Deals & Discounts", sub: "Save more on live discounted inventory" },
    cart: { eyebrow: "CHECKOUT", meta: "SHOPPING CART", title: "Shopping Cart", sub: `${cart.item_count || 0} item(s) synced with your account` },
    orders: { eyebrow: "HISTORY", meta: "YOUR ORDERS", title: "Order History", sub: "Real-time order tracking from Neon PostgreSQL" },
    wishlist: { eyebrow: "FAVOURITES", meta: "SAVED PRODUCTS", title: "Your Wishlist", sub: "Products saved to your account" },
  };
  const h = headingByTab[subTab] || headingByTab.shop;

  return (
    <div className="catalog-wrap page-enter">
      <div className="catalog-header">
        <div>
          <span className="eyebrow">
            <IconSparkle size={12} className="spark" /> {h.eyebrow} <i /> {h.meta}
          </span>
          <h2>{h.title}</h2>
          <p className="section-subtitle">{h.sub}</p>
        </div>
        <div className="btn-row">
          <button type="button" className={`tab-pill ${subTab === "shop" ? "active" : ""}`} onClick={() => setSubTab("shop")}>Browse</button>
          <button type="button" className={`tab-pill ${subTab === "deals" ? "active" : ""}`} onClick={() => setSubTab("deals")}>Deals</button>
          <button type="button" className={`tab-pill ${subTab === "cart" ? "active" : ""}`} onClick={() => setSubTab("cart")}>
            Cart ({cart.item_count || 0})
          </button>
          <button type="button" className={`tab-pill ${subTab === "orders" ? "active" : ""}`} onClick={() => setSubTab("orders")}>Orders</button>
          <button type="button" className={`tab-pill ${subTab === "wishlist" ? "active" : ""}`} onClick={() => setSubTab("wishlist")}>Wishlist</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      {subTab === "deals" && (
        <DealsSection
          user={user}
          onOpenAuth={onOpenAuth}
          embedded
          refreshKey={refreshKey}
          onOpenProductDetail={openDetail}
          onAddedToCart={(cartData, productName) => {
            setCart(cartData);
            if (onCartAdded) onCartAdded(productName ? `Added ${productName} to cart` : "Added item to cart");
          }}
        />
      )}

      {subTab === "shop" && (
        <>
          {spotlightDeals.length > 0 && !search.trim() && storeCategory === "all" && page === 1 && (
            <section className="deal-spotlight panel-card" aria-label="Today's Hot Deals">
              <div className="panel-head-row">
                <div>
                  <span className="eyebrow"><IconSparkle size={11} className="spark" /> HOT TODAY</span>
                  <h3>Today&apos;s Hot Deals</h3>
                </div>
                <button type="button" className="catalog-btn-sm" onClick={() => setSubTab("deals")}>
                  View all deals →
                </button>
              </div>
              <div className="spotlight-grid">
                {spotlightDeals.map((d) => {
                  const dp = getProductPricing(d);
                  if (!dp.hasDiscount) return null;
                  return (
                    <article key={d.id} className="spotlight-card">
                      <button type="button" className="spotlight-media" onClick={() => openDetail(d.id)} aria-label={`View ${d.name}`}>
                        <ProductImage product={d} alt={d.name} />
                        <span className="discount-badge deal-card-badge">{formatDiscountLabel(dp.discountPercentage)}</span>
                      </button>
                      <div className="spotlight-body">
                        <span className="product-category">{d.category}</span>
                        <h4 className="spotlight-title">{d.name}</h4>
                        <div className="price-inline">
                          <strong className="md-price">{formatPrice(dp.sellingPrice)}</strong>
                          <s className="strike-price">{formatPrice(dp.originalPrice)}</s>
                        </div>
                        <button
                          type="button"
                          className={`btn-primary-sm full-btn ${addedId === d.id ? "is-added" : ""}`}
                          disabled={d.stock <= 0}
                          onClick={() => addToCart(d.id, d.name)}
                        >
                          {addedId === d.id ? <><IconCheck size={14} /> Added</> : <><IconCart size={14} /> Add to Cart</>}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          <div className="catalog-filters">
            <div className="search-input-wrap">
              <IconSearch size={16} className="search-icon" />
              <input
                className="catalog-input with-icon"
                placeholder="Search fresh groceries, brands, categories..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <select
              className="catalog-select"
              value={storeCategory}
              onChange={(e) => {
                const next = e.target.value;
                if (next === "combo_meals" && onOpenCombos) {
                  onOpenCombos();
                  return;
                }
                setStoreCategory(next);
                setPage(1);
              }}
            >
              {storeCategories.length === 0 ? (
                <option value="all">All Products</option>
              ) : (
                storeCategories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} ({c.count.toLocaleString("en-IN")})
                  </option>
                ))
              )}
            </select>
            <select className="catalog-select" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
              <option value="id_asc">Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="discount_desc">Biggest Discount</option>
              <option value="name_asc">Name: A–Z</option>
            </select>
          </div>

          {storeCategories.length > 0 && (
            <div className="category-chips category-chips-scroll" role="tablist" aria-label="Store categories">
              {storeCategories.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="tab"
                  aria-selected={!c.isComboLink && storeCategory === c.key}
                  className={`cat-chip ${!c.isComboLink && storeCategory === c.key ? "active" : ""}`}
                  onClick={() => {
                    if (c.isComboLink && onOpenCombos) {
                      onOpenCombos();
                      return;
                    }
                    setStoreCategory(c.key);
                    setPage(1);
                  }}
                >
                  <span>{c.label}</span>
                  <span className="cat-chip-count">{c.count.toLocaleString("en-IN")}</span>
                </button>
              ))}
            </div>
          )}

          {loading ? (
            <div className="catalog-grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="product-card skeleton-card" aria-hidden="true">
                  <div className="skeleton-media" />
                  <div className="skeleton-line w-40" />
                  <div className="skeleton-line w-85" />
                  <div className="skeleton-line w-60" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="panel-card center-empty">
              <p className="muted-sm">No grocery products match your search or category filter.</p>
              <button type="button" className="catalog-btn" onClick={() => { setSearch(""); setStoreCategory("all"); setPage(1); }}>
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="catalog-grid">
              {products.map((p) => {
                const pricing = getProductPricing(p);
                const outOfStock = Number(p.stock || 0) <= 0;
                const lowStock = !outOfStock && Number(p.stock) <= 10;
                return (
                  <article key={p.id} className={`product-card ${pricing.hasDiscount ? "deal-card" : ""}`}>
                    <button
                      type="button"
                      className="product-img-wrap product-img-btn"
                      onClick={() => openDetail(p.id)}
                      aria-label={`View details for ${p.name}`}
                    >
                      <ProductImage product={p} alt={p.name} />
                      {pricing.hasDiscount && (
                        <span className="discount-badge deal-card-badge">
                          {formatDiscountLabel(pricing.discountPercentage)}
                        </span>
                      )}
                      <span className={`stock-badge card-stock-overlay ${outOfStock ? "stock-out" : lowStock ? "stock-low" : "stock-in"}`}>
                        {outOfStock ? "Out of stock" : lowStock ? `Low · ${p.stock}` : `In stock · ${p.stock}`}
                      </span>
                    </button>

                    <div className="product-card-body">
                      <div className="product-top">
                        <span className="product-category">{p.category || "Grocery"}</span>
                        {p.rating && (
                          <span className="rating-pill"><IconStar size={12} /> {p.rating}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`favorite-toggle ${wishlistIds.has(Number(p.id)) ? "is-favorite" : ""}`}
                        aria-label={`${wishlistIds.has(Number(p.id)) ? "Remove" : "Add"} ${p.name} ${wishlistIds.has(Number(p.id)) ? "from" : "to"} wishlist`}
                        aria-pressed={wishlistIds.has(Number(p.id))}
                        onClick={() => toggleFavourite(p)}
                      ><IconStar size={15} /></button>

                      <h3 className="product-title" onClick={() => openDetail(p.id)}>{p.name}</h3>
                      <div className="product-brand">
                        {p.brand || "Grovia Select"} · {p.unit || "piece"}
                      </div>

                      <footer className="product-footer">
                        <div className="product-price-col">
                          <div className="price-inline">
                            <strong className="product-price">{formatPrice(pricing.sellingPrice)}</strong>
                            {pricing.hasDiscount && <s className="strike-price">{formatPrice(pricing.originalPrice)}</s>}
                          </div>
                          {pricing.hasDiscount && (
                            <span className="deal-savings">Save {formatPrice(pricing.savings)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className={`btn-add-cart ${addedId === p.id ? "is-added" : ""}`}
                          disabled={outOfStock}
                          onClick={() => addToCart(p.id, p.name)}
                        >
                          {addedId === p.id ? (
                            <><IconCheck size={14} /> Added</>
                          ) : outOfStock ? (
                            "Unavailable"
                          ) : (
                            <><IconCart size={14} /> Add</>
                          )}
                        </button>
                      </footer>
                    </div>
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
            <IconCart size={34} className="empty-svg" />
            <h3>Sign in to view your cart</h3>
            <p className="muted-sm">Your shopping cart syncs directly with your account in Neon PostgreSQL.</p>
            <button type="button" className="btn-primary" onClick={() => onOpenAuth("customer-login")}>Sign In</button>
          </div>
        ) : cart.items.length === 0 ? (
          <div className="panel-card center-empty">
            <IconCart size={34} className="empty-svg" />
            <h3>Your shopping cart is empty</h3>
            <p className="muted-sm">Add fresh groceries, live deals, or curated combos to get started.</p>
            <button type="button" className="btn-primary" onClick={() => setSubTab("shop")}>Browse Groceries</button>
          </div>
        ) : (
          <CheckoutPanel
            user={user}
            cart={cart}
            onUpdateQty={updateCartQty}
            onRemoveItem={removeCartItem}
            onBrowseShop={() => setSubTab("shop")}
            onPaymentComplete={handlePaymentComplete}
            onViewInvoice={(inv) => {
              setActiveInvoice(inv);
              setSubTab("orders");
            }}
            onError={setError}
          />
        )
      )}

      {subTab === "wishlist" && (!user ? (
        <div className="panel-card center-empty"><h3>Sign in to save favourites</h3><p className="muted-sm">Your wishlist stays synced with your Grovia account.</p><button className="btn-primary" type="button" onClick={() => onOpenAuth("customer-login")}>Sign In</button></div>
      ) : wishlist.length === 0 ? (
        <div className="panel-card center-empty"><h3>Your wishlist is empty</h3><p className="muted-sm">Tap the star on products you want to save.</p><button type="button" className="btn-primary" onClick={() => setSubTab("shop")}>Browse Products</button></div>
      ) : (
        <div className="catalog-grid wishlist-grid">
          {wishlist.map((p) => <article className="product-card" key={p.id}>
            <div className="wishlist-product-media"><ProductImage product={p} alt={p.name} /></div>
            <div className="product-card-body"><span className="product-category">{p.category}</span><h3 className="product-title">{p.name}</h3><strong className="product-price">{formatPrice(p.price)}</strong>
              <div className="btn-row"><button type="button" className="btn-primary" disabled={Number(p.stock) <= 0} onClick={async () => {
                try {
                  const updatedCart = await apiRequest("/api/cart", { method: "POST", body: JSON.stringify({ product_id: p.id, quantity: 1 }) });
                  await apiRequest(`/api/wishlist/${p.id}`, { method: "DELETE" });
                  setCart(updatedCart);
                  await loadWishlist();
                  setNotice(`${p.name} moved to your cart.`);
                } catch (err) { setError(err.message); }
              }}><IconCart size={14} /> Move to Cart</button><button type="button" className="catalog-btn" onClick={() => toggleFavourite(p)}>Remove</button></div>
            </div>
          </article>)}
        </div>
      ))}

      {subTab === "orders" && (
        !user ? (
          <div className="panel-card center-empty">
            <IconPackage size={34} className="empty-svg" />
            <h3>Sign in to view your orders</h3>
            <p className="muted-sm">Access past purchases and track active orders.</p>
            <button type="button" className="btn-primary" onClick={() => onOpenAuth("customer-login")}>Sign In</button>
          </div>
        ) : orders.length === 0 ? (
          <div className="panel-card center-empty">
            <IconPackage size={34} className="empty-svg" />
            <h3>No orders placed yet</h3>
            <p className="muted-sm">Complete your first checkout to see it here.</p>
            <button type="button" className="btn-primary" onClick={() => setSubTab("shop")}>Start Shopping</button>
          </div>
        ) : (
          <div className="form-stack">
            {orders.map((o) => {
              const isCash = o.payment_status === "demo_cash" || o.payment_method === "CASH";
              const isPaid = o.payment_status === "paid" || o.payment_status === "simulated_success" || o.pay_status === "successful";
              const isFailed = o.payment_status === "failed" || o.pay_status === "failed";
              return (
                <div key={o.id} className="panel-card order-card">
                  <div className="panel-head-row">
                    <div>
                      <strong>Order #{o.id}</strong>
                      <div className="muted-sm">
                        {formatDate(o.created_at)} · {o.shipping_address || "No address"}
                        {o.transaction_ref && ` · Ref: ${o.transaction_ref}`}
                      </div>
                    </div>
                    <div className="btn-row-tight">
                      <span className={`stock-badge ${isCash ? "stock-low" : isPaid ? "stock-in" : isFailed ? "stock-out" : "stock-low"}`}>
                        {isCash ? "DEMO CASH – NOT COLLECTED" : isPaid ? "SIMULATED SUCCESS" : isFailed ? "failed" : o.payment_status || "pending"}
                      </span>
                      <span className="stock-badge stock-in">{o.status}</span>
                      <strong className="md-price">{formatPrice(o.total)}</strong>
                      {(isPaid || isCash) && o.invoice_number && (
                        <button
                          type="button"
                          className="catalog-btn-sm"
                          onClick={() => handleViewInvoice(o.id)}
                        >
                          View Invoice
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="order-progress" aria-label={`Order progress: ${o.status}`}>
                    {["placed", "confirmed", "packed", "ready_for_pickup", "out_for_delivery", "completed"].map((step, idx) => {
                      const progressIndex = ["placed", "confirmed", "packed", "ready_for_pickup", "out_for_delivery", "delivered", "completed"].indexOf(o.status);
                      const currentIndex = o.status === "shipped" ? 4 : progressIndex;
                      return <span key={step} className={idx <= currentIndex ? "is-done" : ""}>{step.replaceAll("_", " ")}</span>;
                    })}
                  </div>
                  <ul className="simple-list">
                    {(o.items || []).map((i) => (
                      <li key={i.id}>
                        <span>{i.product_name} × {i.quantity}</span>
                        <span>{formatPrice(i.line_total)}</span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="catalog-btn-sm" onClick={async () => {
                    try {
                      const result = await apiRequest(`/api/orders/${o.id}/reorder`, { method: "POST" });
                      setCart(result.cart);
                      setNotice(`Added ${result.added_count} available product(s) to your cart${result.unavailable_count ? `; ${result.unavailable_count} unavailable item(s) skipped` : ""}.`);
                      setSubTab("cart");
                    } catch (err) { setError(err.message); }
                  }}>Buy Again</button>
                </div>
              );
            })}
          </div>
        )
      )}

      {detail && (() => {
        const dp = getProductPricing(detail.product);
        return (
          <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setDetail(null)}>
            <div className="modal-card modal-wide detail-modal" onClick={(e) => e.stopPropagation()}>
              <div className="detail-hero">
                <div className="detail-hero-img">
                  <ProductImage product={detail.product} alt={detail.product.name} />
                  {dp.hasDiscount && <span className="discount-badge deal-card-badge">{formatDiscountLabel(dp.discountPercentage)}</span>}
                </div>
                <div className="detail-hero-info">
                  <div className="modal-head">
                    <div>
                      <span className="product-category">{detail.product.category}</span>
                      <h2>{detail.product.name}</h2>
                      <div className="product-brand">
                        {detail.product.brand || "Grovia Select"} · {detail.product.unit || "piece"}
                      </div>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setDetail(null)} aria-label="Close"><IconClose size={16} /></button>
                  </div>

                  <p className="muted-sm detail-desc">{detail.product.description || "Fresh quality grocery item sourced for your daily needs."}</p>

                  <div className="detail-price-row">
                    <div>
                      <strong className="product-price lg">{formatPrice(dp.sellingPrice)}</strong>
                      {dp.hasDiscount && (
                        <>
                          <s className="strike-price">{formatPrice(dp.originalPrice)}</s>
                          <span className="deal-savings inline-saving">Save {formatPrice(dp.savings)}</span>
                        </>
                      )}
                    </div>
                    <span className={`stock-badge ${detail.product.stock <= 0 ? "stock-out" : detail.product.stock <= 10 ? "stock-low" : "stock-in"}`}>
                      {detail.product.stock <= 0 ? "Out of stock" : `${detail.product.stock} in stock`}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn-primary full-btn"
                    disabled={detail.product.stock <= 0}
                    onClick={() => addToCart(detail.product.id, detail.product.name)}
                  >
                    <IconCart size={16} /> Add to Cart
                  </button>
                </div>
              </div>

              <div className="settings-section">
                <h3>Customer Reviews ({detail.reviews.length})</h3>
                <form onSubmit={submitReview} className="inline-form compact">
                  <select className="catalog-select" value={reviewRating} onChange={(e) => setReviewRating(e.target.value)}>
                    {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} Stars</option>)}
                  </select>
                  <input className="grovia-input" placeholder="Share your review..." value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
                  <button type="submit" className="catalog-btn">Submit</button>
                </form>
                <ul className="simple-list">
                  {detail.reviews.length === 0 && <li className="muted-sm">No reviews yet. Be the first!</li>}
                  {detail.reviews.map((r) => (
                    <li key={r.id}>
                      <div>
                        <strong>{r.author_name}</strong> · <span className="rating-pill"><IconStar size={12} /> {r.rating}</span>{r.verified_purchase && <small className="verified-review">Verified purchase</small>}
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

      {activeInvoice && (
        <InvoiceModal invoice={activeInvoice} onClose={() => setActiveInvoice(null)} />
      )}
    </div>
  );
}
