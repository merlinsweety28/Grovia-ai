import { useEffect, useState } from "react";

const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "");
const PAGE_LIMIT = 12;

function formatPrice(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? `₹${numeric.toFixed(2)}` : "₹0.00";
}

function formatExpiryDate(value) {
  if (!value) return "N/A";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getStockInfo(stock) {
  const quantity = Number(stock);
  const count = Number.isFinite(quantity) ? quantity : 0;
  if (count <= 0) return { label: `Out of stock (${count})`, tone: "out" };
  if (count <= 10) return { label: `Low stock (${count})`, tone: "low" };
  return { label: `In stock (${count})`, tone: "in" };
}

function ProductCatalog() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [settledKey, setSettledKey] = useState("");
  const [errorState, setErrorState] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const requestKey = `${page}|${search}|${category}|${reloadKey}`;
  const loading = settledKey !== requestKey;
  const error = errorState?.key === requestKey ? errorState.message : "";
  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  useEffect(() => {
    const controller = new AbortController();

    fetch(`${API_BASE_URL}/api/categories`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch categories (${res.status})`);
        return res.json();
      })
      .then((data) => {
        if (data.success && Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setCategories([]);
        }
      });

    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      setSearch((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 250);

    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();

    const params = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    if (search) params.set("search", search);
    if (category) params.set("category", category);

    fetch(`${API_BASE_URL}/api/products?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || `Request failed with status ${res.status}`);
        }
        setProducts(Array.isArray(data.products) ? data.products : []);
        setTotal(Number(data.total) || 0);
        setErrorState(null);
        setSettledKey(requestKey);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setProducts([]);
          setErrorState({
            key: requestKey,
            message: err.message || "Unable to load products from the Grovia backend.",
          });
          setSettledKey(requestKey);
        }
      });

    return () => controller.abort();
  }, [page, search, category, reloadKey, requestKey]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setSearch(trimmed);
    setPage(1);
  };

  const handleReset = () => {
    setSearchInput("");
    setSearch("");
    setCategory("");
    setPage(1);
  };

  return (
    <div className="catalog-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow">
            <span className="spark">✦</span> GROVIA CATALOG <i /> LIVE FROM NEON POSTGRESQL
          </span>
          <h2>Grocery Products</h2>
        </div>
        <span className="catalog-count" role="status" aria-live="polite">
          {loading
            ? "Loading products..."
            : `${total.toLocaleString("en-IN")} ${total === 1 ? "product" : "products"} available`}
        </span>
      </div>

      <search>
        <form className="catalog-filters" onSubmit={handleSearchSubmit}>
          <label htmlFor="grovia-product-search" className="visually-hidden">
            Search grocery products
          </label>
          <input
            id="grovia-product-search"
            name="search"
            type="search"
            className="catalog-input"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search products by name..."
            autoCorrect="off"
            spellCheck={false}
          />

          <label htmlFor="grovia-category-filter" className="visually-hidden">
            Filter by category
          </label>
          <select
            id="grovia-category-filter"
            name="category"
            className="catalog-select"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <button type="submit" className="catalog-btn">
            Search
          </button>

          {(searchInput || category) && (
            <button type="button" className="catalog-btn" onClick={handleReset}>
              Reset
            </button>
          )}
        </form>
      </search>

      {error && (
        <div className="catalog-state catalog-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="catalog-btn"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Retry
          </button>
        </div>
      )}

      {!error && loading && (
        <div className="catalog-state" role="status" aria-live="polite">
          Fetching real grocery products from Neon PostgreSQL...
        </div>
      )}

      {!error && !loading && products.length === 0 && (
        <div className="catalog-state" role="status">
          <p>No grocery products matched your search or category filter.</p>
          {(search || category) && (
            <button type="button" className="catalog-btn" onClick={handleReset}>
              Show all products
            </button>
          )}
        </div>
      )}

      {!error && !loading && products.length > 0 && (
        <div className="catalog-grid">
          {products.map((product) => {
            const stockInfo = getStockInfo(product.stock);
            return (
              <article key={product.id} className="product-card">
                <header className="product-top">
                  <span className="product-category">
                    {product.category || "Uncategorized"}
                  </span>
                  <span className={`stock-badge stock-${stockInfo.tone}`}>
                    {stockInfo.label}
                  </span>
                </header>

                <h3 className="product-title">{product.name}</h3>

                <div className="product-content">
                  <div className="product-brand">
                    Brand: {product.brand || "Unbranded"}
                  </div>
                  <p className="product-desc">
                    {product.description || "No description available."}
                  </p>
                </div>

                <footer className="product-footer">
                  <strong className="product-price">
                    {formatPrice(product.price)}
                  </strong>
                  <span className="product-expiry">
                    Expiry: {formatExpiryDate(product.expiry_date)}
                  </span>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {!error && total > 0 && (
        <nav className="catalog-pagination" aria-label="Product pagination">
          <button
            type="button"
            className="catalog-btn"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            ← Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="catalog-btn"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next →
          </button>
        </nav>
      )}
    </div>
  );
}

export default ProductCatalog;
