import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatDate, formatPrice } from "../lib/api.js";

export function ShoppingListPanel({ user, onRequireAuth }) {
  const [lists, setLists] = useState([]);
  const [newListName, setNewListName] = useState("");
  const [itemForms, setItemForms] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/api/shopping-lists");
      setLists(data.lists || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  if (!user) {
    return (
      <div className="panel-card center-empty">
        <h3>Smart Shopping Lists</h3>
        <p className="muted-sm">Sign in to create and persist grocery shopping lists in Neon PostgreSQL.</p>
        <button type="button" className="btn-primary" onClick={() => onRequireAuth("customer-login")}>Sign In</button>
      </div>
    );
  }

  const createList = async (e) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    try {
      await apiRequest("/api/shopping-lists", {
        method: "POST",
        body: JSON.stringify({ name: newListName.trim() }),
      });
      setNewListName("");
      load();
    } catch (err) { setError(err.message); }
  };

  const deleteList = async (id) => {
    if (!window.confirm("Delete this shopping list and all its items?")) return;
    try {
      await apiRequest(`/api/shopping-lists/${id}`, { method: "DELETE" });
      load();
    } catch (err) { setError(err.message); }
  };

  const addItem = async (listId, e) => {
    e.preventDefault();
    const form = itemForms[listId] || {};
    if (!form.name?.trim()) return;
    try {
      await apiRequest(`/api/shopping-lists/${listId}/items`, {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          quantity: Number(form.quantity) || 1,
          unit: form.unit || "piece",
        }),
      });
      setItemForms((prev) => ({ ...prev, [listId]: { name: "", quantity: 1, unit: "piece" } }));
      load();
    } catch (err) { setError(err.message); }
  };

  const togglePurchased = async (listId, item) => {
    try {
      await apiRequest(`/api/shopping-lists/${listId}/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_purchased: !item.is_purchased }),
      });
      load();
    } catch (err) { setError(err.message); }
  };

  const removeItem = async (listId, itemId) => {
    try {
      await apiRequest(`/api/shopping-lists/${listId}/items/${itemId}`, { method: "DELETE" });
      load();
    } catch (err) { setError(err.message); }
  };

  return (
    <div className="feature-panel-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> SMART SHOPPING LIST</span>
          <h2>Your Shopping Lists</h2>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}

      <form onSubmit={createList} className="inline-form">
        <input
          className="grovia-input"
          value={newListName}
          onChange={(e) => setNewListName(e.target.value)}
          placeholder="New list name (e.g. Weekly Essentials)"
          required
        />
        <button type="submit" className="btn-primary">＋ Create List</button>
      </form>

      {loading && <div className="catalog-state">Loading shopping lists...</div>}

      {!loading && lists.length === 0 && (
        <div className="catalog-state">No shopping lists yet. Create your first one above.</div>
      )}

      <div className="lists-grid">
        {lists.map((list) => {
          const form = itemForms[list.id] || { name: "", quantity: 1, unit: "piece" };
          const estTotal = (list.items || []).reduce((sum, it) => {
            const p = Number(it.discounted_price ?? it.live_price ?? it.estimated_price ?? 0);
            return sum + p * Number(it.quantity || 1);
          }, 0);

          return (
            <div key={list.id} className="panel-card">
              <div className="panel-head-row">
                <div>
                  <h3>{list.name}</h3>
                  <small className="muted-sm">Est. total: {formatPrice(estTotal)}</small>
                </div>
                <button type="button" className="btn-danger-sm" onClick={() => deleteList(list.id)}>Delete</button>
              </div>

              <form onSubmit={(e) => addItem(list.id, e)} className="inline-form compact">
                <input
                  className="grovia-input"
                  placeholder="Add item (e.g. Rice)"
                  value={form.name}
                  onChange={(e) => setItemForms((p) => ({ ...p, [list.id]: { ...form, name: e.target.value } }))}
                  required
                />
                <input
                  className="grovia-input qty-input"
                  type="number"
                  min="0.1"
                  step="0.5"
                  value={form.quantity}
                  onChange={(e) => setItemForms((p) => ({ ...p, [list.id]: { ...form, quantity: e.target.value } }))}
                />
                <button type="submit" className="catalog-btn">Add</button>
              </form>

              <ul className="check-list">
                {(list.items || []).length === 0 && <li className="muted-sm">No items in this list.</li>}
                {(list.items || []).map((it) => (
                  <li key={it.id} className={`check-item ${it.is_purchased ? "done" : ""}`}>
                    <label>
                      <input type="checkbox" checked={Boolean(it.is_purchased)} onChange={() => togglePurchased(list.id, it)} />
                      <span>{it.name} · {it.quantity} {it.unit}</span>
                    </label>
                    <div className="item-right">
                      {(it.discounted_price ?? it.live_price ?? it.estimated_price) != null && (
                        <small className="md-price">{formatPrice(it.discounted_price ?? it.live_price ?? it.estimated_price)}</small>
                      )}
                      <button type="button" className="icon-btn-sm" onClick={() => removeItem(list.id, it.id)} aria-label="Remove item">✕</button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BudgetPanel({ user, onRequireAuth, onAskAI, onCartChange }) {
  const [data, setData] = useState(null);
  const [inputBudget, setInputBudget] = useState("2000");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const res = await apiRequest("/api/budget");
      setData(res);
      setInputBudget(String(res.budget.monthly_budget));
    } catch (err) { setError(err.message); }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  if (!user) {
    return (
      <div className="panel-card center-empty">
        <h3>Smart Budget Planner</h3>
        <p className="muted-sm">Sign in to track your grocery budget against live Neon database prices.</p>
        <button type="button" className="btn-primary" onClick={() => onRequireAuth("customer-login")}>Sign In</button>
      </div>
    );
  }

  const saveBudget = async (e) => {
    e.preventDefault();
    setNotice("");
    setError("");
    try {
      await apiRequest("/api/budget", {
        method: "PUT",
        body: JSON.stringify({ monthly_budget: Number(inputBudget) }),
      });
      setNotice("Budget updated.");
      load();
    } catch (err) { setError(err.message); }
  };

  const b = data?.budget;
  const pct = b && b.monthly_budget > 0 ? Math.min(100, Math.round((b.total_committed / b.monthly_budget) * 100)) : 0;

  return (
    <div className="feature-panel-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> SMART BUDGET</span>
          <h2>Grocery Budget Planner</h2>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {notice && <div className="alert-box alert-ok">{notice}</div>}

      <form onSubmit={saveBudget} className="inline-form">
        <label className="field-inline">
          <span>Monthly Budget (₹)</span>
          <input
            className="grovia-input"
            type="number"
            min="0"
            step="50"
            value={inputBudget}
            onChange={(e) => setInputBudget(e.target.value)}
            required
          />
        </label>
        <button type="submit" className="btn-primary">Update Budget</button>
      </form>

      {b && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card"><span>Budget Limit</span><strong>{formatPrice(b.monthly_budget)}</strong></div>
            <div className="kpi-card"><span>Shopping Lists</span><strong>{formatPrice(b.estimated_list_spend)}</strong></div>
            <div className="kpi-card"><span>Cart Total</span><strong>{formatPrice(b.cart_spend)}</strong></div>
            <div className="kpi-card"><span>Orders This Month</span><strong>{formatPrice(b.orders_this_month)}</strong></div>
            <div className={`kpi-card ${b.remaining < 0 ? "kpi-warn" : ""}`}>
              <span>Remaining</span><strong>{formatPrice(b.remaining)}</strong>
            </div>
          </div>

          <div className="panel-card">
            <div className="panel-head-row">
              <span>Budget Utilization</span>
              <strong>{pct}%</strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </>
      )}

      {data?.suggested_list?.length > 0 && <div className="panel-card budget-ai-plan">
        <div className="panel-head-row"><div><h3>Suggested Grocery List</h3><small className="muted-sm">Live prices · within your remaining monthly budget</small></div><strong className="md-price">Estimate {formatPrice(data.suggested_total)}</strong></div>
        <ul className="simple-list">{data.suggested_list.map((item) => <li key={item.id}><span>{item.name} × {item.suggested_quantity}</span><span>{formatPrice(item.estimated_line_total)}</span></li>)}</ul>
        <button type="button" className="btn-primary" disabled={!data.suggested_within_remaining_budget} onClick={async () => {
          try {
            await apiRequest("/api/budget/add-suggestions", { method: "POST", body: JSON.stringify({ product_ids: data.suggested_list.map((item) => item.id), budget_cap: Math.max(0, Number(b?.remaining || 0)) }) });
            onCartChange?.(await apiRequest("/api/cart"));
            setNotice("Suggested products added to your cart within the remaining budget.");
            await load();
          } catch (err) { setError(err.message); }
        }}>Add Suggested List to Cart</button>
      </div>}

      <div className="panel-card">
        <div className="panel-head-row"><h3>Affordable Suggestions (Live from Neon)</h3><button type="button" className="catalog-btn-sm" onClick={() => onAskAI?.(`Create a practical grocery list from Grovia's live catalogue for a total budget of ₹${inputBudget}. Recommend products and quantities, calculate the estimated total, and clearly report any unavailable ingredients. Never exceed the budget.`)}>Ask Grovia AI</button></div>
        <div className="mini-prod-grid">
          {(data?.suggestions || []).map((p) => (
            <div key={p.id} className="mini-prod-card">
              <span className="product-category">{p.category}</span>
              <b>{p.name}</b>
              <div className="panel-head-row">
                <strong className="md-price">{formatPrice(p.discounted_price ?? p.price)}</strong>
                <small className="muted-sm">Stock: {p.stock}</small>
              </div>
              <button type="button" className="catalog-btn-sm" disabled={Number(p.discounted_price ?? p.price) > Number(b?.remaining ?? 0)} onClick={async () => {
                try {
                  const cart = await apiRequest("/api/cart", { method: "POST", body: JSON.stringify({ product_id: p.id, quantity: 1 }) });
                  onCartChange?.(cart);
                  await load();
                  setNotice(`${p.name} added. Current suggestion stays within your remaining budget.`);
                } catch (err) { setError(err.message); }
              }}>Add 1 to Cart</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MealPlannerPanel({ onAskAI }) {
  const [diet, setDiet] = useState("vegetarian");
  const [people, setPeople] = useState(4);
  const [budget, setBudget] = useState(2000);
  const [goal, setGoal] = useState("balanced & high-protein");

  const handleGenerate = (e) => {
    e.preventDefault();
    const prompt = `Create a healthy ${diet} weekly meal plan for ${people} people with a budget under ₹${budget}. Focus on ${goal} meals using available products from the Grovia database, list required ingredients, and estimate the total grocery cost.`;
    onAskAI(prompt);
  };

  return (
    <div className="feature-panel-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> HEALTHY MEAL PLANNER</span>
          <h2>AI Weekly Meal Planner</h2>
        </div>
      </div>

      <form onSubmit={handleGenerate} className="panel-card form-stack">
        <div className="form-row-2">
          <label className="field">
            <span>Dietary Preference</span>
            <select className="grovia-input" value={diet} onChange={(e) => setDiet(e.target.value)}>
              <option value="vegetarian">Vegetarian</option>
              <option value="non-vegetarian">Non-Vegetarian</option>
              <option value="vegan">Vegan</option>
              <option value="eggetarian">Eggetarian</option>
            </select>
          </label>
          <label className="field">
            <span>Household Size</span>
            <input className="grovia-input" type="number" min="1" max="12" value={people} onChange={(e) => setPeople(e.target.value)} />
          </label>
        </div>
        <div className="form-row-2">
          <label className="field">
            <span>Weekly Grocery Budget (₹)</span>
            <input className="grovia-input" type="number" min="300" step="100" value={budget} onChange={(e) => setBudget(e.target.value)} />
          </label>
          <label className="field">
            <span>Goal / Focus</span>
            <input className="grovia-input" value={goal} onChange={(e) => setGoal(e.target.value)} />
          </label>
        </div>
        <button type="submit" className="btn-primary">✦ Generate Meal Plan with Grovia AI</button>
      </form>
    </div>
  );
}

export function PantryPanel({ user, onRequireAuth }) {
  const [items, setItems] = useState([]);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Grains");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("kg");
  const [threshold, setThreshold] = useState("1");
  const [expiryDate, setExpiryDate] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const res = await apiRequest("/api/pantry");
      setItems(res.items || []);
    } catch (err) { setError(err.message); }
  }, [user]);

  useEffect(() => { load(); }, [load]);

  if (!user) {
    return (
      <div className="panel-card center-empty">
        <h3>Pantry Management</h3>
        <p className="muted-sm">Sign in to track your pantry inventory, expiry dates, and low-stock alerts.</p>
        <button type="button" className="btn-primary" onClick={() => onRequireAuth("customer-login")}>Sign In</button>
      </div>
    );
  }

  const addItem = async (e) => {
    e.preventDefault();
    try {
      await apiRequest("/api/pantry", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          category,
          quantity: Number(quantity),
          unit,
          low_stock_threshold: Number(threshold),
          expiry_date: expiryDate || null,
        }),
      });
      setName("");
      setQuantity("1");
      setExpiryDate("");
      load();
    } catch (err) { setError(err.message); }
  };

  const adjustQty = async (item, delta) => {
    const next = Math.max(0, Number(item.quantity) + delta);
    try {
      await apiRequest(`/api/pantry/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: next }),
      });
      load();
    } catch (err) { setError(err.message); }
  };

  const removeItem = async (id) => {
    if (!window.confirm("Remove this pantry item?")) return;
    try {
      await apiRequest(`/api/pantry/${id}`, { method: "DELETE" });
      load();
    } catch (err) { setError(err.message); }
  };

  return (
    <div className="feature-panel-wrap">
      <div className="catalog-header">
        <div>
          <span className="eyebrow"><span className="spark">✦</span> PANTRY MANAGEMENT</span>
          <h2>Home Pantry Tracker</h2>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}

      <form onSubmit={addItem} className="panel-card form-stack">
        <div className="form-row-3">
          <input className="grovia-input" placeholder="Item name (e.g. Basmati Rice)" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="grovia-input" placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
          <input className="grovia-input" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} aria-label="Expiry date" />
        </div>
        <div className="form-row-3">
          <input className="grovia-input" type="number" min="0" step="0.5" placeholder="Qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
          <input className="grovia-input" placeholder="Unit (kg, L, pkt)" value={unit} onChange={(e) => setUnit(e.target.value)} />
          <input className="grovia-input" type="number" min="0" step="0.5" placeholder="Low alert at" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </div>
        <button type="submit" className="btn-primary">＋ Add to Pantry</button>
      </form>

      <div className="table-wrap panel-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Category</th>
              <th>Quantity</th>
              <th>Expiry</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan={6} className="muted-sm">No pantry items yet. Add one above!</td></tr>
            )}
            {items.map((it) => (
              <tr key={it.id}>
                <td><strong>{it.name}</strong></td>
                <td>{it.category || "—"}</td>
                <td>{it.quantity} {it.unit}</td>
                <td>{formatDate(it.expiry_date)}</td>
                <td>
                  {it.is_low_stock && <span className="stock-badge stock-low">Low stock</span>}{" "}
                  {it.is_expiring_soon && <span className="stock-badge stock-out">Expiring soon</span>}
                  {!it.is_low_stock && !it.is_expiring_soon && <span className="stock-badge stock-in">Good</span>}
                </td>
                <td>
                  <div className="btn-row-tight">
                    <button type="button" className="icon-btn-sm" onClick={() => adjustQty(it, -1)}>−</button>
                    <button type="button" className="icon-btn-sm" onClick={() => adjustQty(it, 1)}>+</button>
                    <button type="button" className="btn-danger-sm" onClick={() => removeItem(it.id)}>✕</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
