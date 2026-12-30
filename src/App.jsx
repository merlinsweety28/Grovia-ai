import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import "./theme.css";
import "./grovia-features.css";
import { API_BASE_URL, apiRequest, formatDiscountLabel, formatPrice, getProductPricing, getStoredToken, setStoredToken } from "./lib/api.js";
import MarkdownView from "./components/MarkdownView.jsx";
import AuthModal from "./components/AuthModal.jsx";
import SettingsModal from "./components/SettingsModal.jsx";
import AdminDashboard from "./components/AdminDashboard.jsx";
import KioskView from "./components/KioskView.jsx";
import DealsSection from "./components/DealsSection.jsx";
import CartDrawer from "./components/CartDrawer.jsx";
import { BudgetPanel, MealPlannerPanel, PantryPanel, ShoppingListPanel } from "./components/FeaturePanels.jsx";

const EMPTY_CART = { items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 };

const features = [
  { key: "Shopping Lists", icon: "▤", title: "Smart shopping list", desc: "Organize your weekly grocery essentials intelligently.", tag: "SHOP SMART" },
  { key: "Budget Planner", icon: "₹", title: "Smart budget", desc: "Plan grocery expenses and stay on top of spending.", tag: "SPEND WELL" },
  { key: "Meal Planner", icon: "✳", title: "Healthy meal planner", desc: "Find balanced meals for every day of the week.", tag: "EAT WELL" },
  { key: "Pantry Management", icon: "◫", title: "Pantry management", desc: "Keep track of what you have and reduce food waste.", tag: "WASTE LESS" },
];

const suggestions = [
  "Show me today's best deals and discounts",
  "Create a grocery list under ₹2000",
  "Which products are available in the beverages category?",
  "Compare the prices of available cooking oils",
  "Which products are currently low in stock?",
];

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <span>g</span>
      <i />
    </span>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [authModal, setAuthModal] = useState(null); // null | 'customer-login' | 'customer-register' | 'admin-login'
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("grovia-theme") === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });

  // Views: Chat | Products | Deals | Admin | Shopping Lists | Budget Planner | Meal Planner | Pantry Management
  const [active, setActive] = useState("Chat");
  const [kioskTab, setKioskTab] = useState("shop");

  // Shared shopping cart state (backed by existing /api/cart endpoints & Neon PostgreSQL)
  const [cart, setCart] = useState(EMPTY_CART);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [cartBusyId, setCartBusyId] = useState(null);
  const [cartToast, setCartToast] = useState("");
  const toastTimerRef = useRef(null);

  // Chat state (persisted in Neon PostgreSQL)
  const [conversations, setConversations] = useState([]);
  const [currentConvId, setCurrentConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [aiStatus, setAiStatus] = useState("");
  const [speakingId, setSpeakingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [aiHealth, setAiHealth] = useState({ aiConfigured: false, aiModel: null });
  const endRef = useRef(null);

  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem("grovia-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    apiRequest("/api/health").then((d) => setAiHealth({ aiConfigured: Boolean(d.aiConfigured), aiModel: d.aiModel || null })).catch(() => {});
  }, []);

  // Restore session if token exists
  useEffect(() => {
    if (!getStoredToken()) return;
    apiRequest("/api/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => {
        setStoredToken("");
        setUser(null);
      });
  }, []);

  const loadConversations = useCallback(async () => {
    if (!user) {
      setConversations([]);
      return;
    }
    try {
      const data = await apiRequest("/api/chats");
      setConversations(data.conversations || []);
    } catch { /* ignore */ }
  }, [user]);

  useEffect(() => { loadConversations(); }, [loadConversations]);

  const showCartToast = useCallback((message) => {
    setCartToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setCartToast(""), 2800);
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const loadCart = useCallback(async () => {
    if (!user) {
      setCart(EMPTY_CART);
      return;
    }
    try {
      const data = await apiRequest("/api/cart");
      setCart(data);
    } catch { /* ignore */ }
  }, [user]);

  useEffect(() => { loadCart(); }, [loadCart]);

  const handleCartUpdateQty = useCallback(async (productId, quantity) => {
    if (!user) {
      setAuthModal("customer-login");
      return;
    }
    setCartBusyId(productId);
    try {
      const data = await apiRequest(`/api/cart/${productId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });
      setCart(data);
    } catch (err) {
      showCartToast(err.message || "Unable to update cart.");
    } finally {
      setCartBusyId(null);
    }
  }, [user, showCartToast]);

  const handleCartRemoveItem = useCallback(async (productId) => {
    if (!user) {
      setAuthModal("customer-login");
      return;
    }
    setCartBusyId(productId);
    try {
      const data = await apiRequest(`/api/cart/${productId}`, {
        method: "DELETE",
      });
      setCart(data);
      showCartToast("Removed item from cart.");
    } catch (err) {
      showCartToast(err.message || "Unable to remove item.");
    } finally {
      setCartBusyId(null);
    }
  }, [user, showCartToast]);

  const handleViewFullCart = useCallback(() => {
    setCartDrawerOpen(false);
    setKioskTab("cart");
    setActive("Products");
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, aiStatus]);

  const stopSpeech = () => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  };

  const handleLogout = () => {
    stopSpeech();
    setStoredToken("");
    setUser(null);
    setConversations([]);
    setCurrentConvId(null);
    setMessages([]);
    setCart(EMPTY_CART);
    setCartDrawerOpen(false);
    setSettingsOpen(false);
    setActive("Chat");
  };

  const openConversation = async (convId) => {
    stopSpeech();
    setActive("Chat");
    try {
      const data = await apiRequest(`/api/chats/${convId}`);
      setCurrentConvId(convId);
      setMessages(data.messages || []);
    } catch (err) {
      alert(err.message);
    }
  };

  const renameConversation = async (conv, e) => {
    e.stopPropagation();
    const next = window.prompt("Rename conversation:", conv.title);
    if (!next || !next.trim()) return;
    try {
      await apiRequest(`/api/chats/${conv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: next.trim() }),
      });
      loadConversations();
    } catch (err) { alert(err.message); }
  };

  const deleteConversation = async (conv, e) => {
    e.stopPropagation();
    if (!window.confirm(`Delete chat "${conv.title}" permanently?`)) return;
    try {
      await apiRequest(`/api/chats/${conv.id}`, { method: "DELETE" });
      if (currentConvId === conv.id) {
        setCurrentConvId(null);
        setMessages([]);
      }
      loadConversations();
    } catch (err) { alert(err.message); }
  };

  const newChat = () => {
    stopSpeech();
    setCurrentConvId(null);
    setMessages([]);
    setInput("");
    setAiStatus("");
    setActive("Chat");
  };

  const sendMessage = async (text, opts = {}) => {
    const trimmed = String(text || "").trim();
    if (!trimmed || streaming) return;

    if (!user) {
      setInput(trimmed);
      setAuthModal("customer-login");
      return;
    }

    setActive("Chat");
    setInput("");
    setStreaming(true);
    setAiStatus("Understanding your request...");

    try {
      let convId = currentConvId;
      if (!convId) {
        const created = await apiRequest("/api/chats", {
          method: "POST",
          body: JSON.stringify({ title: "New chat" }),
        });
        convId = created.conversation.id;
        setCurrentConvId(convId);
      }

      const tempBotId = `streaming-${Date.now()}`;
      setMessages((prev) => [
        ...(opts.regenerate ? prev : [...prev, { id: `u-${Date.now()}`, sender: "user", content: trimmed }]),
        { id: tempBotId, sender: "assistant", content: "", metadata: { products: [] } },
      ]);

      const token = getStoredToken();
      const response = await fetch(`${API_BASE_URL}/api/chats/${convId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content: trimmed, regenerate: Boolean(opts.regenerate) }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Chat request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handleSseEvent = (chunk) => {
        const eventMatch = chunk.match(/^event:\s*(.+)$/m);
        const data = chunk.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!eventMatch || !data) return;
        const eventName = eventMatch[1].trim();
        let payload;
        try { payload = JSON.parse(data); } catch { return; }

        if (eventName === "status") {
          setAiStatus(payload.stage || "");
        } else if (eventName === "products") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, metadata: { ...m.metadata, products: payload.products || [] } } : m)));
        } else if (eventName === "delta") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, content: (m.content || "") + (payload.text || "") } : m)));
        } else if (eventName === "done") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? payload.message : m)));
          setAiStatus("");
        } else if (eventName === "error") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, content: payload.message || "Error generating response." } : m)));
          setAiStatus("");
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() || "";
        chunks.forEach(handleSseEvent);
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleSseEvent(buffer);

      loadConversations();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, sender: "assistant", content: `Error: ${err.message}` },
      ]);
      setAiStatus("");
    } finally {
      setStreaming(false);
    }
  };

  const copyMessage = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch { /* ignore */ }
  };

  const speakMessage = (msg) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    if (speakingId === msg.id) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(String(msg.content).replace(/[#*`|>]/g, " "));
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  };

  const downloadMessage = (msg) => {
    const blob = new Blob([msg.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `grovia-response-${msg.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitFeedback = async (msg, val) => {
    if (!Number.isInteger(Number(msg.id))) return;
    try {
      const next = msg.feedback === val ? null : val;
      await apiRequest(`/api/messages/${msg.id}/feedback`, {
        method: "PATCH",
        body: JSON.stringify({ feedback: next }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, feedback: next } : m)));
    } catch { /* ignore */ }
  };

  const regenerateFrom = (idx) => {
    const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.sender === "user");
    if (prevUser) sendMessage(prevUser.content, { regenerate: true });
  };

  const renderMainContent = () => {
    if (active === "Products") {
      return (
        <KioskView
          user={user}
          onOpenAuth={(m) => setAuthModal(m)}
          cart={cart}
          onCartChange={setCart}
          onReloadCart={loadCart}
          onCartAdded={showCartToast}
          subTab={kioskTab}
          onSubTabChange={setKioskTab}
        />
      );
    }
    if (active === "Deals") {
      return (
        <DealsSection
          user={user}
          onOpenAuth={(m) => setAuthModal(m)}
          onAddedToCart={(cartData, productName) => {
            setCart(cartData);
            showCartToast(productName ? `Added ${productName} to cart` : "Added item to cart");
          }}
        />
      );
    }
    if (active === "Admin") {
      return (
        <AdminDashboard
          user={user}
          onOpenAdminLogin={() => setAuthModal("admin-login")}
          onLogout={handleLogout}
        />
      );
    }
    if (active === "Shopping Lists") {
      return <ShoppingListPanel user={user} onRequireAuth={(m) => setAuthModal(m)} />;
    }
    if (active === "Budget Planner") {
      return <BudgetPanel user={user} onRequireAuth={(m) => setAuthModal(m)} />;
    }
    if (active === "Meal Planner") {
      return <MealPlannerPanel onAskAI={(p) => sendMessage(p)} />;
    }
    if (active === "Pantry Management") {
      return <PantryPanel user={user} onRequireAuth={(m) => setAuthModal(m)} />;
    }

    if (messages.length === 0) {
      return (
        <div className="welcome-wrap">
          <div className="eyebrow"><span className="spark">✦</span> GROVIA AI <i /> YOUR SMART GROCERY ASSISTANT</div>
          <div className="hero-mark"><BrandMark /><span className="orbit orbit-one" /><span className="orbit orbit-two" /></div>
          <h1>Your Smart Grocery<br /><em>Assistant</em></h1>
          <p className="intro">
            Plan smarter, shop better and make everyday grocery<br className="desktop-break" /> decisions effortlessly.
          </p>
          <div className="feature-grid">
            {features.map((feature, i) => (
              <button
                className="feature-card"
                key={feature.title}
                onClick={() => setActive(feature.key)}
              >
                <div className={`feature-icon icon-${i}`}>{feature.icon}</div>
                <span className="feature-tag">{feature.tag}</span>
                <h2>{feature.title}</h2>
                <p>{feature.desc}</p>
                <span className="card-arrow">↗</span>
              </button>
            ))}
          </div>
          <div className="suggestion-row">
            <span className="suggestion-label">TRY ASKING</span>
            <div className="chips">
              {suggestions.map((s) => (
                <button key={s} className="chip" onClick={() => sendMessage(s)}>
                  {s}<span>↗</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="messages">
        {messages.map((message, idx) => (
          <div key={message.id || idx} className={`message ${message.sender === "assistant" || message.sender === "bot" ? "bot" : "user"}`}>
            {(message.sender === "assistant" || message.sender === "bot") && (
              <div className="bot-avatar"><BrandMark /></div>
            )}
            <div className="message-body">
              <small>
                {message.sender === "user"
                  ? "YOU"
                  : aiHealth.aiConfigured
                  ? `GROVIA AI · ${aiHealth.aiModel || "LIVE"}`
                  : "GROVIA · LIVE NEON DATABASE"}
              </small>
              {message.sender === "user" ? (
                <p>{message.content}</p>
              ) : (
                <>
                  {message.content ? <MarkdownView content={message.content} /> : <span className="typing-dots">Thinking…</span>}
                  {Array.isArray(message.metadata?.products) && message.metadata.products.length > 0 && (
                    <div className="chat-prod-strip">
                      {message.metadata.products.slice(0, 4).map((p) => {
                        const pricing = getProductPricing(p);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className="chat-prod-chip"
                            onClick={() => setActive(pricing.hasDiscount ? "Deals" : "Products")}
                          >
                            <div className="btn-row-tight">
                              <b>{p.name}</b>
                              {pricing.hasDiscount && (
                                <span className="discount-badge discount-badge-xs">{formatDiscountLabel(pricing.discountPercentage)}</span>
                              )}
                            </div>
                            <span>
                              <span className="md-price">{formatPrice(pricing.sellingPrice)}</span>
                              {pricing.hasDiscount && <s className="strike-price">{formatPrice(pricing.originalPrice)}</s>}
                            </span>
                            <small>{p.category} · Stock {p.stock}</small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {message.content && (
                    <div className="msg-actions">
                      <button type="button" onClick={() => copyMessage(message)} title="Copy response">
                        {copiedId === message.id ? "✓ Copied" : "⧉ Copy"}
                      </button>
                      <button type="button" onClick={() => speakMessage(message)} title={speakingId === message.id ? "Stop audio" : "Listen"}>
                        {speakingId === message.id ? "■ Stop" : "🔊 Listen"}
                      </button>
                      <button type="button" onClick={() => downloadMessage(message)} title="Download as text">
                        ↓ Download
                      </button>
                      <button type="button" onClick={() => regenerateFrom(idx)} disabled={streaming} title="Regenerate response">
                        ↻ Regenerate
                      </button>
                      <button
                        type="button"
                        className={message.feedback === 1 ? "fb-active" : ""}
                        onClick={() => submitFeedback(message, 1)}
                        title="Helpful"
                      >
                        👍
                      </button>
                      <button
                        type="button"
                        className={message.feedback === -1 ? "fb-active" : ""}
                        onClick={() => submitFeedback(message, -1)}
                        title="Not helpful"
                      >
                        👎
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
        {streaming && aiStatus && (
          <div className="ai-status-pill" role="status" aria-live="polite">
            <span className="pulse-dot" /> {aiStatus}
          </div>
        )}
        <div ref={endRef} />
      </div>
    );
  };

  return (
    <div className={`app theme-${theme}`}>
      <aside className="sidebar">
        <button className="brand lockup" onClick={newChat} aria-label="Grovia home">
          <BrandMark />
          <span className="brand-copy"><b>grovia</b><small>SMART GROCERY OS</small></span>
        </button>

        <button className="new-chat" onClick={newChat}>
          <span>＋</span> New chat <kbd>⌘ K</kbd>
        </button>

        {/* Simplified sidebar: ONLY Chat and Products (plus Admin portal) */}
        <div className="nav-group">
          <div className="side-heading">WORKSPACE</div>
          <button
            className={`nav-item ${active === "Chat" ? "selected" : ""}`}
            onClick={() => setActive("Chat")}
          >
            <span className="nav-icon">⌂</span>Chat
          </button>
          <button
            className={`nav-item ${active === "Products" ? "selected" : ""}`}
            onClick={() => setActive("Products")}
          >
            <span className="nav-icon">⊞</span>Products
          </button>
          <button
            className={`nav-item ${active === "Deals" ? "selected" : ""}`}
            onClick={() => setActive("Deals")}
          >
            <span className="nav-icon">％</span>Deals &amp; Discounts
          </button>
          <button
            className={`nav-item ${active === "Admin" ? "selected" : ""}`}
            onClick={() => (user?.role === "admin" ? setActive("Admin") : setAuthModal("admin-login"))}
          >
            <span className="nav-icon">🛡</span>Admin
          </button>
        </div>

        {/* Persistent Recent Chats from Neon PostgreSQL */}
        <div className="nav-group recent">
          <div className="side-heading">RECENT CHATS</div>
          {!user && <div className="recent-empty">Sign in to sync chat history</div>}
          {user && conversations.length === 0 && <div className="recent-empty">No saved chats yet</div>}
          {conversations.map((conv) => (
            <div key={conv.id} className={`recent-row ${currentConvId === conv.id && active === "Chat" ? "selected" : ""}`}>
              <button className="nav-item recent-item" onClick={() => openConversation(conv.id)} title={conv.title}>
                <span className="nav-icon">◷</span>
                <span className="recent-title">{conv.title}</span>
              </button>
              <button className="recent-act" onClick={(e) => renameConversation(conv, e)} title="Rename chat" aria-label="Rename chat">✎</button>
              <button className="recent-act" onClick={(e) => deleteConversation(conv, e)} title="Delete chat" aria-label="Delete chat">✕</button>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <button className="nav-item" onClick={() => setSettingsOpen(true)}>
            <span className="nav-icon">⚙</span>Settings
          </button>
          <div
            className="profile"
            role="button"
            tabIndex={0}
            onClick={() => (user ? setSettingsOpen(true) : setAuthModal("customer-login"))}
            onKeyDown={(e) => { if (e.key === "Enter") user ? setSettingsOpen(true) : setAuthModal("customer-login"); }}
          >
            <div className="avatar">{user ? (user.full_name || user.username)[0].toUpperCase() : "G"}</div>
            <div>
              <b>{user ? user.full_name || user.username : "Sign in"}</b>
              <small>{user ? `${user.role} account` : "Customer / Admin"}</small>
            </div>
            <span className="more">···</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand"><BrandMark /><b>grovia</b></div>
          <div className="crumb"><span>Workspace</span><i>/</i><b>{active}</b></div>
          <div className="top-actions">
            <button
              type="button"
              className={`catalog-nav-pill ${active === "Products" ? "active" : ""}`}
              onClick={() => setActive(active === "Products" ? "Chat" : "Products")}
            >
              {active === "Products" ? "Chat" : "Kiosk Shop"}
            </button>
            <span className="online">
              <i /> {aiHealth.aiConfigured ? "AI online" : "DB live"}
            </span>
            <button
              className="theme-toggle"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              aria-pressed={theme === "light"}
            >
              <span key={theme} className="theme-symbol" aria-hidden="true">{theme === "dark" ? "☾" : "☼"}</span>
            </button>
            <button className="settings-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings">⚙</button>
          </div>
        </header>

        <section className={`content ${(messages.length > 0 && active === "Chat") || active !== "Chat" ? "chat-mode" : ""}`}>
          {renderMainContent()}
        </section>

        {active === "Chat" && (
          <div className="composer-wrap">
            <div className="composer">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !streaming) sendMessage(input); }}
                placeholder={user ? "Ask Grovia anything about groceries, budgets, or meals..." : "Sign in to chat with Grovia AI..."}
                aria-label="Message Grovia"
              />
              <div className="composer-tools">
                <button
                  className="send-button"
                  disabled={streaming}
                  onClick={() => sendMessage(input)}
                  aria-label="Send message"
                >
                  {streaming ? "…" : "↗"}
                </button>
              </div>
            </div>
            <p className="composer-note">
              <span>✦</span>{" "}
              {aiHealth.aiConfigured
                ? "Responses are grounded in your live Neon PostgreSQL product catalog."
                : "Connected to live Neon PostgreSQL catalog. Add AI_API_KEY in backend/.env to enable LLM generation."}
            </p>
          </div>
        )}
      </main>

      {authModal && (
        <AuthModal
          key={authModal}
          initialMode={authModal}
          onClose={() => setAuthModal(null)}
          onSuccess={(loggedInUser) => {
            setUser(loggedInUser);
            setAuthModal(null);
            if (loggedInUser.role === "admin") setActive("Admin");
            else if (active === "Admin") setActive("Chat");
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          user={user}
          theme={theme}
          onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
          onUserUpdate={setUser}
          onLogout={handleLogout}
          onOpenAuth={(m) => setAuthModal(m)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {(active === "Products" || active === "Deals") && (
        <CartDrawer
          user={user}
          cart={cart}
          open={cartDrawerOpen}
          onToggle={() => setCartDrawerOpen((v) => !v)}
          onClose={() => setCartDrawerOpen(false)}
          onUpdateQty={handleCartUpdateQty}
          onRemoveItem={handleCartRemoveItem}
          onViewCart={handleViewFullCart}
          onOpenAuth={(m) => setAuthModal(m)}
          busyId={cartBusyId}
        />
      )}

      {cartToast && (
        <div className="cart-toast" role="status" aria-live="polite">
          <span className="cart-toast-check" aria-hidden="true">✓</span>
          <span>{cartToast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
