import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDate, formatDiscountLabel, formatPrice, getProductPricing } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconCart, IconCheck, IconClose, IconSearch, IconSparkle, IconStar, IconTag } from "./Icons.jsx";

export default function DealsSection({ user, onOpenAuth, embedded = false, onOpenProductDetail, onAddedToCart, refreshKey = 0 }) {
  const [deals, setDeals] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("discount_desc");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [detail, setDetail] = useState(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [addedId, setAddedId] = useState(null);

  const pageLimit = 12;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));

  const loadDeals = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageLimit),
        sort,
      });
      if (search.trim()) params.set("search", search.trim());
      if (category) params.set("category", category);
      if (maxPrice !== "" && Number(maxPrice) >= 0) params.set("maxPrice", maxPrice);
      const data = await apiRequest(`/api/deals?${params.toString()}`);
      setDeals(data.products || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, search, category, maxPrice, sort]);

  useEffect(() => {
    apiRequest("/api/categories").then((d) => setCategories(d.categories || [])).catch(() => {});
  }, [refreshKey]);

  useEffect(() => {
    loadDeals();
  }, [loadDeals, refreshKey]);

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
      setAddedId(productId);
      setTimeout(() => setAddedId((prev) => (prev === productId ? null : prev)), 1500);
      setNotice(`Added ${productName || "discounted item"} to your cart.`);
      if (onAddedToCart) onAddedToCart(data, productName);
    } catch (err) {
      setError(err.message);
    }
  };

  const openDetail = async (id) => {
    if (onOpenProductDetail) {
      onOpenProductDetail(id);
      return;
    }
    try {
      const data = await apiRequest(`/api/products/${id}`);
      setDetail(data);
      setReviewRating(5);
      setReviewComment("");
    } catch (err) {
      setError(err.message);
    }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth("customer-login");
      return;
    }
    try {
      await apiRequest(`/api/products/${detail.product.id}/reviews`, {
        method: "POST",
        body: JSON.stringify({ rating: Number(reviewRating), comment: reviewComment }),
      });
      setNotice("Thank you! Your review has been saved.");
      openDetail(detail.product.id);
      loadDeals();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className={embedded ? "deals-embedded" : "catalog-wrap page-enter"}>
      {!embedded && (
        <div className="catalog-header">
          <div>
            <span className="eyebrow">
              <IconSparkle size={12} className="spark" /> GROVIA OFFERS <i /> LIVE DEALS &amp; DISCOUNTS
            </span>
            <h2>Deals &amp; Discounts</h2>
            <p className="section-subtitle">
              Real-time price drops pulled directly from your Neon PostgreSQL catalog.
            </p>
          </div>
          <span className="discount-count-pill">
            <IconTag size={14} /> {total.toLocaleString("en-IN")} {total === 1 ? "active deal" : "active deals"}
          </span>
        </div>
      )}

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      <div className="catalog-filters">
        <div className="search-input-wrap">
          <IconSearch size={16} className="search-icon" />
          <input
            className="catalog-input with-icon"
            placeholder="Search discounted products..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <select className="catalog-select" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">All Categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input
          className="catalog-input deals-budget-input"
          type="number"
          min="0"
          step="1"
          placeholder="Max price (₹)"
          value={maxPrice}
          onChange={(e) => { setMaxPrice(e.target.value); setPage(1); }}
        />
        <select className="catalog-select" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
          <option value="discount_desc">Biggest Discount</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="newest">Recently Updated</option>
        </select>
      </div>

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
      ) : deals.length === 0 ? (
        <div className="panel-card center-empty">
          <p className="muted-sm">No discounted products match your current filter right now.</p>
          {(search || category || maxPrice !== "") && (
            <button
              type="button"
              className="catalog-btn"
              onClick={() => { setSearch(""); setCategory(""); setMaxPrice(""); setPage(1); }}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="catalog-grid">
          {deals.map((p) => {
            const pricing = getProductPricing(p);
            if (!pricing.hasDiscount) return null;
            const outOfStock = Number(p.stock || 0) <= 0;
            const lowStock = !outOfStock && Number(p.stock) <= 10;
            return (
              <article key={p.id} className="product-card deal-card">
                <button
                  type="button"
                  className="product-img-wrap product-img-btn"
                  onClick={() => openDetail(p.id)}
                  aria-label={`View deal for ${p.name}`}
                >
                  <ProductImage product={p} alt={p.name} />
                  <span className="discount-badge deal-card-badge">{formatDiscountLabel(pricing.discountPercentage)}</span>
                  <span className={`stock-badge card-stock-overlay ${outOfStock ? "stock-out" : lowStock ? "stock-low" : "stock-in"}`}>
                    {outOfStock ? "Out of stock" : lowStock ? `Low · ${p.stock}` : `In stock · ${p.stock}`}
                  </span>
                </button>

                <div className="product-card-body">
                  <div className="product-top">
                    <span className="product-category">{p.category}</span>
                    {p.rating && <span className="rating-pill"><IconStar size={12} /> {p.rating}</span>}
                  </div>
                  <h3 className="product-title" onClick={() => openDetail(p.id)}>{p.name}</h3>
                  <div className="product-brand">
                    {p.brand || "Grovia Select"} · {p.unit || "piece"}
                  </div>

                  <footer className="product-footer">
                    <div className="product-price-col">
                      <div className="price-inline">
                        <strong className="product-price">{formatPrice(pricing.sellingPrice)}</strong>
                        <s className="strike-price">{formatPrice(pricing.originalPrice)}</s>
                      </div>
                      <span className="deal-savings">Save {formatPrice(pricing.savings)}</span>
                    </div>
                    <button
                      type="button"
                      className={`btn-add-cart ${addedId === p.id ? "is-added" : ""}`}
                      disabled={outOfStock}
                      onClick={() => addToCart(p.id, p.name)}
                    >
                      {addedId === p.id ? <><IconCheck size={14} /> Added</> : <><IconCart size={14} /> Add</>}
                    </button>
                  </footer>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {total > pageLimit && (
        <div className="catalog-pagination">
          <button type="button" className="catalog-btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button type="button" className="catalog-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next →</button>
        </div>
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
                  <p className="muted-sm detail-desc">{detail.product.description || "Limited-time discounted grocery item."}</p>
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
                        <strong>{r.author_name}</strong> · <span className="rating-pill"><IconStar size={12} /> {r.rating}</span>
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
