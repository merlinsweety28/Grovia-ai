import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDiscountLabel, formatPrice, getProductPricing } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconCart, IconCheck, IconLayers, IconSparkle } from "./Icons.jsx";

const COMBO_BLUEPRINTS = [
  {
    id: "fresh-harvest",
    title: "Fresh Harvest Basket",
    subtitle: "Crisp seasonal fruits & daily farm vegetables paired for healthy meals.",
    tag: "BESTSELLER",
    accent: "emerald",
    categories: ["Fruits", "Vegetables"],
    perCategory: 2,
  },
  {
    id: "breakfast-boost",
    title: "Smart Breakfast Pack",
    subtitle: "Dairy essentials, hearty grains, and energizing morning beverages.",
    tag: "MORNING FUEL",
    accent: "cyan",
    categories: ["Dairy", "Grains", "Beverages"],
    perCategory: 1,
  },
  {
    id: "snack-sip",
    title: "Evening Snack & Sip Box",
    subtitle: "Crunchy snacks paired with refreshing beverages for movie nights or guests.",
    tag: "POPULAR",
    accent: "teal",
    categories: ["Snacks", "Beverages"],
    perCategory: 2,
  },
  {
    id: "pantry-home",
    title: "Home & Pantry Essentials",
    subtitle: "Restock everyday grains and reliable household staples in one tap.",
    tag: "VALUE PACK",
    accent: "emerald",
    categories: ["Grains", "Household"],
    perCategory: 2,
  },
];

export default function CombosView({ user, onOpenAuth, onCartChange, onCartAdded, refreshKey = 0 }) {
  const [combos, setCombos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addingId, setAddingId] = useState(null);
  const [addedId, setAddedId] = useState(null);

  const loadCombos = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const catNames = [...new Set(COMBO_BLUEPRINTS.flatMap((c) => c.categories))];
      const results = await Promise.all(
        catNames.map(async (cat) => {
          const params = new URLSearchParams({
            category: cat,
            availability: "in_stock",
            sort: "discount_desc",
            limit: "6",
            page: "1",
          });
          const data = await apiRequest(`/api/products?${params.toString()}`);
          return [cat, data.products || []];
        })
      );
      const byCategory = Object.fromEntries(results);

      const built = COMBO_BLUEPRINTS.map((bp, bpIdx) => {
        const picked = [];
        const usedIds = new Set();
        for (const cat of bp.categories) {
          const pool = byCategory[cat] || [];
          let added = 0;
          // Rotate slightly per combo so bundles showcase varied products
          for (let i = 0; i < pool.length && added < bp.perCategory; i++) {
            const candidate = pool[(i + bpIdx) % pool.length];
            if (!candidate || usedIds.has(candidate.id)) continue;
            usedIds.add(candidate.id);
            picked.push(candidate);
            added++;
          }
        }
        const totalSelling = picked.reduce((acc, p) => acc + getProductPricing(p).sellingPrice, 0);
        const totalOriginal = picked.reduce((acc, p) => {
          const pr = getProductPricing(p);
          return acc + (pr.hasDiscount ? pr.originalPrice : pr.sellingPrice);
        }, 0);
        const savings = Math.max(0, totalOriginal - totalSelling);
        const avgDiscount = totalOriginal > 0 && savings > 0
          ? Math.round((savings / totalOriginal) * 100)
          : 0;

        return {
          ...bp,
          items: picked,
          totalSelling: Number(totalSelling.toFixed(2)),
          totalOriginal: Number(totalOriginal.toFixed(2)),
          savings: Number(savings.toFixed(2)),
          discountPct: avgDiscount,
        };
      }).filter((c) => c.items.length > 0);

      setCombos(built);
    } catch (err) {
      setError(err.message || "Unable to load live combo bundles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCombos();
  }, [loadCombos, refreshKey]);

  const addComboToCart = async (combo) => {
    if (!user) {
      onOpenAuth("customer-login");
      return;
    }
    setAddingId(combo.id);
    setError("");
    try {
      let lastCart = null;
      for (const item of combo.items) {
        if (Number(item.stock || 0) <= 0) continue;
        lastCart = await apiRequest("/api/cart", {
          method: "POST",
          body: JSON.stringify({ product_id: item.id, quantity: 1 }),
        });
      }
      if (lastCart && onCartChange) {
        onCartChange(lastCart);
      }
      setAddedId(combo.id);
      if (onCartAdded) {
        onCartAdded(`Added ${combo.title} (${combo.items.length} items) to cart`);
      }
      setTimeout(() => setAddedId((prev) => (prev === combo.id ? null : prev)), 2200);
    } catch (err) {
      setError(err.message || "Unable to add combo to cart.");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="catalog-wrap page-enter">
      <div className="catalog-header">
        <div>
          <span className="eyebrow">
            <IconSparkle size={12} className="spark" /> GROVIA COMBOS <i /> CURATED LIVE BUNDLES
          </span>
          <h2>Smart Grocery Combos</h2>
          <p className="section-subtitle">
            Intelligently paired bundles built directly from in-stock products in your Neon PostgreSQL catalog.
          </p>
        </div>
        <span className="discount-count-pill">
          <IconLayers size={14} /> {combos.length} live bundles
        </span>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}

      {loading ? (
        <div className="combo-grid">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="combo-card skeleton-card" aria-hidden="true">
              <div className="skeleton-media" />
              <div className="skeleton-line w-60" />
              <div className="skeleton-line w-90" />
              <div className="skeleton-line w-40" />
            </div>
          ))}
        </div>
      ) : combos.length === 0 ? (
        <div className="panel-card center-empty">
          <p className="muted-sm">No combo bundles are available right now.</p>
        </div>
      ) : (
        <div className="combo-grid">
          {combos.map((combo) => (
            <article key={combo.id} className={`combo-card combo-accent-${combo.accent}`}>
              <div className="combo-collage">
                {combo.items.slice(0, 4).map((item) => (
                  <div key={item.id} className="combo-collage-tile">
                    <ProductImage product={item} alt={item.name} />
                  </div>
                ))}
                <span className="combo-tag">{combo.tag}</span>
                {combo.discountPct > 0 && (
                  <span className="discount-badge combo-discount-pill">
                    {formatDiscountLabel(combo.discountPct)}
                  </span>
                )}
              </div>

              <div className="combo-body">
                <h3>{combo.title}</h3>
                <p className="combo-desc">{combo.subtitle}</p>

                <ul className="combo-item-list">
                  {combo.items.map((item) => {
                    const pr = getProductPricing(item);
                    return (
                      <li key={item.id} className="combo-item-row">
                        <div className="combo-item-thumb">
                          <ProductImage product={item} alt={item.name} />
                        </div>
                        <div className="combo-item-meta">
                          <span className="combo-item-name">{item.name}</span>
                          <small>{item.category} · {item.stock} in stock</small>
                        </div>
                        <span className="combo-item-price">{formatPrice(pr.sellingPrice)}</span>
                      </li>
                    );
                  })}
                </ul>

                <footer className="combo-footer">
                  <div className="combo-price-block">
                    <div className="price-inline">
                      <strong className="product-price">{formatPrice(combo.totalSelling)}</strong>
                      {combo.savings > 0 && (
                        <s className="strike-price">{formatPrice(combo.totalOriginal)}</s>
                      )}
                    </div>
                    <span className="combo-savings-note">
                      {combo.savings > 0
                        ? `You save ${formatPrice(combo.savings)} on this bundle`
                        : `${combo.items.length} fresh items included`}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`btn-primary combo-cta ${addedId === combo.id ? "is-added" : ""}`}
                    disabled={addingId === combo.id}
                    onClick={() => addComboToCart(combo)}
                  >
                    {addedId === combo.id ? (
                      <><IconCheck size={16} /> Added!</>
                    ) : addingId === combo.id ? (
                      "Adding…"
                    ) : (
                      <><IconCart size={16} /> Add Combo</>
                    )}
                  </button>
                </footer>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
