import { useEffect } from "react";
import { formatDiscountLabel, formatPrice } from "../lib/api.js";

export default function CartDrawer({
  user,
  cart,
  open,
  onToggle,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onViewCart,
  onOpenAuth,
  busyId = null,
}) {
  const items = Array.isArray(cart?.items) ? cart.items : [];
  const itemCount = Number(cart?.item_count || 0);
  const subtotal = Number(cart?.subtotal || 0);
  const discountTotal = Number(cart?.discount_total || 0);
  const total = Number(cart?.total || 0);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <>
      <button
        type="button"
        className={`cart-fab ${open ? "is-open" : ""}`}
        onClick={onToggle}
        aria-label={`Open shopping cart (${itemCount} ${itemCount === 1 ? "item" : "items"})`}
        aria-expanded={open}
      >
        <svg className="cart-fab-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="9" cy="20" r="1.5" />
          <circle cx="18" cy="20" r="1.5" />
          <path d="M2.5 3h2.8l2.2 11.2a1.5 1.5 0 0 0 1.5 1.2h9.2a1.5 1.5 0 0 0 1.5-1.1L21.5 7H6.2" />
        </svg>
        <span className={`cart-fab-badge ${itemCount > 0 ? "has-items" : ""}`} aria-hidden="true">
          {itemCount > 99 ? "99+" : itemCount}
        </span>
      </button>

      <div
        className={`cart-drawer-backdrop ${open ? "is-open" : ""}`}
        onClick={onClose}
        aria-hidden={!open}
      />

      <aside
        className={`cart-drawer ${open ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Shopping Cart"
        aria-hidden={!open}
      >
        <header className="cart-drawer-head">
          <div>
            <span className="eyebrow cart-drawer-eyebrow">
              <span className="spark">✦</span> GROVIA CART
            </span>
            <h2>
              Your Cart{" "}
              <span className="cart-drawer-count">({itemCount})</span>
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close cart panel"
          >
            ✕
          </button>
        </header>

        <div className="cart-drawer-body">
          {!user ? (
            <div className="cart-drawer-empty">
              <div className="cart-empty-icon" aria-hidden="true">🛒</div>
              <h3>Sign in to view your cart</h3>
              <p className="muted-sm">
                Your shopping cart syncs directly with your Grovia account in Neon PostgreSQL.
              </p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose();
                  onOpenAuth("customer-login");
                }}
              >
                Sign In
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="cart-drawer-empty">
              <div className="cart-empty-icon" aria-hidden="true">🛒</div>
              <h3>Your cart is empty</h3>
              <p className="muted-sm">
                Add items from Products or Deals &amp; Discounts to see them here instantly.
              </p>
            </div>
          ) : (
            <ul className="cart-drawer-list">
              {items.map((it) => {
                const isBusy = busyId === it.product_id;
                const hasDiscount = it.original_price && Number(it.original_price) > Number(it.effective_price);
                return (
                  <li key={it.product_id} className="cart-drawer-item">
                    <div className="cart-drawer-item-top">
                      <div className="cart-drawer-item-info">
                        <div className="cart-drawer-meta">
                          <span className="product-category">{it.category || "Grocery"}</span>
                          {hasDiscount && Number(it.discount_percentage) > 0 && (
                            <span className="discount-badge discount-badge-xs">
                              {formatDiscountLabel(it.discount_percentage)}
                            </span>
                          )}
                        </div>
                        <h3 className="cart-drawer-item-name">{it.name}</h3>
                        <div className="cart-drawer-item-price">
                          <strong className="md-price">{formatPrice(it.effective_price)}</strong>
                          {hasDiscount && (
                            <s className="strike-price">{formatPrice(it.original_price)}</s>
                          )}
                          <span className="muted-sm"> / {it.unit || "piece"}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        className="cart-remove-btn"
                        disabled={isBusy}
                        onClick={() => onRemoveItem(it.product_id)}
                        aria-label={`Remove ${it.name} from cart`}
                        title="Remove item"
                      >
                        🗑
                      </button>
                    </div>

                    <div className="cart-drawer-item-bottom">
                      <div className="cart-qty-control" role="group" aria-label={`Quantity for ${it.name}`}>
                        <button
                          type="button"
                          className="cart-qty-btn"
                          disabled={isBusy}
                          onClick={() => onUpdateQty(it.product_id, Number(it.quantity) - 1)}
                          aria-label={`Decrease quantity of ${it.name}`}
                        >
                          −
                        </button>
                        <span className="cart-qty-value">{it.quantity}</span>
                        <button
                          type="button"
                          className="cart-qty-btn"
                          disabled={isBusy || Number(it.quantity) >= Number(it.stock || 0)}
                          onClick={() => onUpdateQty(it.product_id, Number(it.quantity) + 1)}
                          aria-label={`Increase quantity of ${it.name}`}
                        >
                          +
                        </button>
                      </div>
                      <strong className="cart-drawer-line-total">{formatPrice(it.line_total)}</strong>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {user && items.length > 0 && (
          <footer className="cart-drawer-footer">
            <div className="cart-drawer-summary">
              <div className="summary-line">
                <span>Subtotal</span>
                <span>{formatPrice(subtotal)}</span>
              </div>
              {discountTotal > 0 && (
                <div className="summary-line">
                  <span>Discounts</span>
                  <span className="md-price">−{formatPrice(discountTotal)}</span>
                </div>
              )}
              <div className="summary-line total">
                <strong>Total</strong>
                <strong className="md-price">{formatPrice(total)}</strong>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary cart-drawer-cta"
              onClick={onViewCart}
            >
              View Cart / Checkout →
            </button>
          </footer>
        )}
      </aside>
    </>
  );
}
