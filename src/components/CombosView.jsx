import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDiscountLabel, formatPrice } from "../lib/api.js";
import ProductImage from "./ProductImage.jsx";
import { IconCart, IconCheck, IconLayers, IconSparkle } from "./Icons.jsx";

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
      const data = await apiRequest("/api/combos");
      setCombos(data.combos || []);
    } catch (err) {
      setError(err.message || "Unable to load smart cooking combos.");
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
    if (!combo.is_available) {
      setError(`${combo.name} is currently unavailable.`);
      return;
    }
    setAddingId(combo.id);
    setError("");
    try {
      const data = await apiRequest(`/api/combos/${combo.id}/add-to-cart`, {
        method: "POST",
      });
      if (onCartChange) {
        onCartChange(data);
      }
      setAddedId(combo.id);
      if (onCartAdded) {
        onCartAdded(`Added ${combo.name} (${combo.items.length} ingredients) to cart`);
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
            <IconSparkle size={12} className="spark" /> SMART COOKING COMBOS <i /> ONE-CLICK INGREDIENTS
          </span>
          <h2>Cooking Combos</h2>
          <p className="section-subtitle">
            Complete dish bundles built from real Neon PostgreSQL products with live inventory checks and combo savings.
          </p>
        </div>
        <span className="discount-count-pill">
          <IconLayers size={14} /> {combos.length} {combos.length === 1 ? "combo" : "combos"}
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
          <IconLayers size={34} className="empty-svg" />
          <h3>No cooking combos available right now</h3>
          <p className="muted-sm">Check back soon for curated meal bundles.</p>
        </div>
      ) : (
        <div className="combo-grid">
          {combos.map((combo) => (
            <article key={combo.id} className="combo-card">
              <div className="combo-hero-photo">
                <img src={combo.image_url} alt={combo.name} loading="lazy" />
                <span className="combo-tag">
                  {combo.is_available ? `${combo.items.length} INGREDIENTS` : "UNAVAILABLE"}
                </span>
                {combo.discount_percentage > 0 && (
                  <span className="discount-badge combo-discount-pill">
                    {formatDiscountLabel(combo.discount_percentage)}
                  </span>
                )}
              </div>

              <div className="combo-body">
                <h3>{combo.name}</h3>
                <p className="combo-desc">{combo.description}</p>

                {!combo.is_available && combo.unavailable_items?.length > 0 && (
                  <div className="alert-box alert-error" style={{ margin: 0 }}>
                    Out of stock: {combo.unavailable_items.join(", ")}
                  </div>
                )}

                <ul className="combo-item-list">
                  {combo.items.map((item) => (
                    <li key={item.product_id} className="combo-item-row">
                      <div className="combo-item-thumb">
                        <ProductImage product={item} alt={item.name} />
                      </div>
                      <div className="combo-item-meta">
                        <span className="combo-item-name">{item.name}</span>
                        <small>
                          {item.quantity} × {item.unit_label} · {item.is_available ? `${item.stock} in stock` : "Out of stock"}
                        </small>
                      </div>
                      <span className="combo-item-price">{formatPrice(item.line_total)}</span>
                    </li>
                  ))}
                </ul>

                <footer className="combo-footer">
                  <div className="combo-price-block">
                    <div className="price-inline">
                      <strong className="product-price">{formatPrice(combo.combo_total)}</strong>
                      {combo.savings > 0 && (
                        <s className="strike-price">{formatPrice(combo.original_total)}</s>
                      )}
                    </div>
                    <span className="combo-savings-note">
                      {combo.savings > 0
                        ? `Save ${formatPrice(combo.savings)} on this combo`
                        : `${combo.items.length} real items included`}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`btn-primary combo-cta ${addedId === combo.id ? "is-added" : ""}`}
                    disabled={!combo.is_available || addingId === combo.id}
                    onClick={() => addComboToCart(combo)}
                  >
                    {addedId === combo.id ? (
                      <><IconCheck size={16} /> Added!</>
                    ) : !combo.is_available ? (
                      "Out of Stock"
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
