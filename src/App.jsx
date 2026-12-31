import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";
import "./theme.css";
import "./grovia-features.css";
import "./dark-theme.css";
import { API_BASE_URL, apiRequest, formatDiscountLabel, formatPrice, getProductPricing, getStoredToken, parseStoredTokenPayload, readApiErrorMessage, setStoredToken } from "./lib/api.js";
import { normalizeCartState } from "./lib/cartState.js";
import { shouldSendChatOnEnter } from "./lib/chatInput.js";
import AnimatedBackground from "./components/AnimatedBackground.jsx";
import ProductImage from "./components/ProductImage.jsx";
import MarkdownView from "./components/MarkdownView.jsx";
import AuthModal from "./components/AuthModal.jsx";
import SettingsModal from "./components/SettingsModal.jsx";
import AdminDashboard from "./components/AdminDashboard.jsx";
import KioskView from "./components/KioskView.jsx";
import DealsSection from "./components/DealsSection.jsx";
import CombosView from "./components/CombosView.jsx";
import CartDrawer from "./components/CartDrawer.jsx";
import DemoPayPage from "./components/DemoPayPage.jsx";
import LoginPage from "./components/LoginPage.jsx";
import { BudgetPanel, MealPlannerPanel, PantryPanel, ShoppingListPanel } from "./components/FeaturePanels.jsx";
import {
  IconArrowUpRight,
  IconBox,
  IconCart,
  IconChat,
  IconCheck,
  IconClock,
  IconClose,
  IconCopy,
  IconDownload,
  IconEdit,
  IconGrid,
  IconLayers,
  IconLeaf,
  IconList,
  IconMenu,
  IconMoon,
  IconPackage,
  IconPlus,
  IconRefresh,
  IconSend,
  IconSettings,
  IconShield,
  IconSidebarToggle,
  IconStar,
  IconSparkle,
  IconSun,
  IconTag,
  IconThumbDown,
  IconThumbUp,
  IconTrash,
  IconVolume,
  IconWallet,
} from "./components/Icons.jsx";

const EMPTY_CART = { items: [], subtotal: 0, discount_total: 0, total: 0, item_count: 0 };

const features = [
  { key: "Shopping Lists", icon: IconList, title: "Smart shopping list", desc: "Organize your weekly grocery essentials intelligently.", tag: "SHOP SMART" },
  { key: "Budget Planner", icon: IconWallet, title: "Smart budget", desc: "Plan grocery expenses and stay on top of spending.", tag: "SPEND WELL" },
  { key: "Meal Planner", icon: IconLeaf, title: "Healthy meal planner", desc: "Find balanced meals for every day of the week.", tag: "EAT WELL" },
  { key: "Pantry Management", icon: IconBox, title: "Pantry management", desc: "Keep track of what you have and reduce food waste.", tag: "WASTE LESS" },
];

const suggestions = [
  "Add 2 kg rice to my cart",
  "Add 1 litre milk",
  "Show me the biryani combo",
  "Add the pasta combo to my cart",
  "Show my cart",
];

const PAGE_LABELS = {
  Chat: { title: "AI Assistant", sub: "Smart grocery chat grounded in live stock" },
  Products: { title: "Products", sub: "Explore 5,000+ fresh groceries" },
  Deals: { title: "Deals", sub: "Live discounts & limited-time offers" },
  Combos: { title: "Combos", sub: "Curated bundles from in-stock items" },
  "Shopping Cart": { title: "Shopping Cart", sub: "Review items and check out" },
  Orders: { title: "Orders", sub: "Track your purchase history" },
  Admin: { title: "Admin Portal", sub: "Manage catalog, orders & reviews" },
  "Shopping Lists": { title: "Shopping Lists", sub: "Organize weekly essentials" },
  "Budget Planner": { title: "Budget Planner", sub: "Stay on top of monthly spending" },
  "Meal Planner": { title: "Meal Planner", sub: "AI-curated weekly nutrition" },
  "Pantry Management": { title: "Pantry", sub: "Track home inventory & expiry" },
};

const VIEW_TO_PATH = {
  Chat: "/chat",
  Products: "/store",
  Deals: "/deals",
  Combos: "/combos",
  "Shopping Cart": "/cart",
  Orders: "/orders",
  Wishlist: "/wishlist",
  Admin: "/admin",
  "Shopping Lists": "/lists",
  "Budget Planner": "/budget",
  "Meal Planner": "/meals",
  "Pantry Management": "/pantry",
};

const PATH_TO_VIEW = Object.fromEntries(
  Object.entries(VIEW_TO_PATH).map(([view, path]) => [path, view])
);

const ADMIN_ONLY_VIEWS = new Set(["Admin"]);

function getViewFromLocation() {
  try {
    const cleanPath = window.location.pathname.replace(/\/+$/, "") || "/";
    return PATH_TO_VIEW[cleanPath] || null;
  } catch {
    return null;
  }
}

function syncBrowserUrl(path, replace = false) {
  try {
    if (typeof window === "undefined") return;
    const current = window.location.pathname + window.location.search;
    if (current === path) return;
    if (replace) window.history.replaceState({}, "", path);
    else window.history.pushState({}, "", path);
  } catch {
    /* ignore history errors */
  }
}

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 36 36" width="24" height="24" fill="none">
        <path
          d="M18 5C10.8 5 5 10.8 5 18c0 5.4 3.3 10 8 12 0-6.2 4.8-12 12.2-13.6C23 22 18.6 25.5 14 26.8c1.2.8 2.6 1.2 4 1.2 7.2 0 13-5.8 13-13C31 9.5 25.2 5 18 5Z"
          fill="currentColor"
          opacity="0.92"
        />
        <circle cx="23.5" cy="11.5" r="2.1" fill="#22d3ee" />
      </svg>
    </span>
  );
}

function ChatProductStrip({ products, onNavigate }) {
  const [visibleCount, setVisibleCount] = useState(5);
  const total = products.length;
  const shown = Math.min(visibleCount, total);

  return (
    <div className="chat-prod-section">
      <div className="chat-prod-strip">
        {products.slice(0, visibleCount).map((p) => {
          const pricing = getProductPricing(p);
          return (
            <button
              key={p.id}
              type="button"
              className="chat-prod-chip"
              onClick={() => onNavigate(pricing.hasDiscount ? "Deals" : "Products")}
            >
              <div className="chat-prod-thumb">
                <ProductImage product={p} alt={p.name} />
                {pricing.hasDiscount && (
                  <span className="discount-badge discount-badge-xs">{formatDiscountLabel(pricing.discountPercentage)}</span>
                )}
              </div>
              <b className="chat-prod-name">{p.name}</b>
              <span className="price-inline">
                <span className="md-price">{formatPrice(pricing.sellingPrice)}</span>
                {pricing.hasDiscount && <s className="strike-price">{formatPrice(pricing.originalPrice)}</s>}
              </span>
              <small>{p.brand ? `${p.brand} · ` : ""}{p.category} · {p.stock > 0 ? `${p.stock} left` : "Out"}</small>
            </button>
          );
        })}
      </div>
      <div className="chat-prod-controls" style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", fontSize: "12px" }}>
        <span className="muted-sm">Showing {shown} of {total} {total === 1 ? "product" : "products"}</span>
        {shown < total && (
          <button
            type="button"
            className="catalog-btn-sm"
            onClick={() => setVisibleCount((c) => Math.min(c + 5, total))}
          >
            View More
          </button>
        )}
        {visibleCount > 5 && (
          <button
            type="button"
            className="catalog-btn-sm"
            onClick={() => setVisibleCount(5)}
          >
            Show Less
          </button>
        )}
      </div>
    </div>
  );
}

function App() {
  const [demoPayToken] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("demoPay") || "";
    } catch {
      return "";
    }
  });
  const [user, setUser] = useState(() => parseStoredTokenPayload());
  const [authNotice, setAuthNotice] = useState("");
  const [guestMode, setGuestMode] = useState(false);
  const [authModal, setAuthModal] = useState(null);
  const [initialAdminRoute] = useState(() => {
    try {
      return window.location.pathname.replace(/\/+$/, "") === "/admin";
    } catch {
      return false;
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem("grovia-sidebar-collapsed") === "true"; }
    catch { return false; }
  });
  const [refreshKeys, setRefreshKeys] = useState({
    products: 0,
    deals: 0,
    combos: 0,
    orders: 0,
  });
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlightRef = useRef(false);

  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("grovia-theme") === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });

  // Views: Chat | Products | Deals | Combos | Shopping Cart | Orders | Admin | Shopping Lists | Budget Planner | Meal Planner | Pantry Management
  const [active, setActive] = useState(() => {
    const initialUser = parseStoredTokenPayload();
    if (!initialUser) return "Products";
    const requestedView = getViewFromLocation();
    if (initialUser.role === "admin") {
      return requestedView && requestedView !== "Chat" ? requestedView : "Admin";
    }
    return requestedView && !ADMIN_ONLY_VIEWS.has(requestedView) ? requestedView : "Products";
  });

  // Shared shopping cart state (backed by existing /api/cart endpoints & Neon PostgreSQL)
  const [cart, setCart] = useState(EMPTY_CART);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [cartBusyId, setCartBusyId] = useState(null);
  const [cartToast, setCartToast] = useState("");
  const toastTimerRef = useRef(null);

  // Chat state (persisted in Neon PostgreSQL)
  const [conversations, setConversations] = useState([]);
  const [chatSearch, setChatSearch] = useState("");
  const [showArchivedChats, setShowArchivedChats] = useState(false);
  const [currentConvId, setCurrentConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const sendInFlightRef = useRef(false);
  const activeRequestRef = useRef(null);
  const recognitionRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState("");
  const [aiStatus, setAiStatus] = useState("");
  const [speakingId, setSpeakingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [aiHealth, setAiHealth] = useState({ online: null, aiConfigured: false, aiModel: null });
  const endRef = useRef(null);

  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("grovia-theme", theme); } catch { /* ignore */ }
  }, [theme]);

  const checkHealth = useCallback(async () => {
    try {
      const d = await apiRequest("/api/health", { timeoutMs: 12000 });
      setAiHealth({ online: true, aiConfigured: Boolean(d.aiConfigured), aiModel: d.aiModel || null });
    } catch {
      setAiHealth({ online: false, aiConfigured: false, aiModel: null });
    }
  }, []);

  useEffect(() => { checkHealth(); }, [checkHealth]);

  // Verify stored session with Neon DB in the background without blocking first paint
  useEffect(() => {
    if (demoPayToken) return;
    const token = getStoredToken();
    if (!token || !parseStoredTokenPayload()) {
      setStoredToken("");
      setUser(null);
      if (!initialAdminRoute) syncBrowserUrl("/login", true);
      return;
    }

    let cancelled = false;
    apiRequest("/api/auth/me", { timeoutMs: 10000 })
      .then((d) => {
        if (cancelled || !d?.user) return;
        const authedUser = d.user;
        setUser(authedUser);
        const requestedView = getViewFromLocation();
        if (authedUser.role === "admin") {
          const target = requestedView && requestedView !== "Chat" ? requestedView : "Admin";
          setActive(target);
          syncBrowserUrl(VIEW_TO_PATH[target] || "/admin", true);
        } else {
          const safeTarget =
            requestedView && !ADMIN_ONLY_VIEWS.has(requestedView) ? requestedView : "Products";
          setActive(safeTarget);
          syncBrowserUrl(VIEW_TO_PATH[safeTarget] || "/store", true);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // Only force logout when the server explicitly rejects the token (401/403/404)
        if (err?.status === 401 || err?.status === 403 || err?.status === 404) {
          setStoredToken("");
          setUser(null);
          setAuthNotice("Your session has expired. Please sign in again.");
          syncBrowserUrl("/login", true);
        }
      });
    return () => { cancelled = true; };
  }, [demoPayToken, initialAdminRoute]);

  const userId = user?.id || null;

  const loadConversations = useCallback(async () => {
    if (!userId) {
      setConversations([]);
      return;
    }
    try {
      const params = new URLSearchParams();
      if (chatSearch.trim()) params.set("search", chatSearch.trim());
      const data = await apiRequest(`/api/chats${params.size ? `?${params}` : ""}`);
      setConversations(data.conversations || []);
    } catch { /* ignore */ }
  }, [userId, chatSearch]);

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
    if (!userId) {
      setCart(EMPTY_CART);
      return;
    }
    try {
      const data = await apiRequest("/api/cart");
      setCart(data);
    } catch { /* ignore */ }
  }, [userId]);

  useEffect(() => { loadCart(); }, [loadCart]);

  // Cmd/Ctrl+K shortcut for New Chat
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCurrentConvId(null);
        setMessages([]);
        setInput("");
        setActive("Chat");
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Refresh ONLY the currently active page's data without reloading the app
  const handleRefresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setRefreshing(true);
    try {
      if (active === "Products") {
        setRefreshKeys((prev) => ({ ...prev, products: prev.products + 1 }));
        await checkHealth();
      } else if (active === "Deals") {
        setRefreshKeys((prev) => ({ ...prev, deals: prev.deals + 1 }));
        await checkHealth();
      } else if (active === "Combos") {
        setRefreshKeys((prev) => ({ ...prev, combos: prev.combos + 1 }));
        await checkHealth();
      } else if (active === "Shopping Cart") {
        await loadCart();
      } else if (active === "Orders") {
        setRefreshKeys((prev) => ({ ...prev, orders: prev.orders + 1 }));
      } else if (active === "Chat") {
        const tasks = [checkHealth(), loadConversations()];
        if (currentConvId && user) {
          tasks.push(
            apiRequest(`/api/chats/${currentConvId}`).then((data) => {
              if (Array.isArray(data.messages)) {
                setMessages(data.messages);
              }
            })
          );
        }
        await Promise.all(tasks);
      } else {
        await checkHealth();
      }
      showCartToast(`${PAGE_LABELS[active]?.title || active} refreshed`);
    } catch (err) {
      showCartToast(err.message || "Unable to refresh right now.");
    } finally {
      setTimeout(() => {
        setRefreshing(false);
        refreshInFlightRef.current = false;
      }, 450);
    }
  }, [active, checkHealth, currentConvId, loadCart, loadConversations, showCartToast, user]);

  const navigate = useCallback((view) => {
    if (ADMIN_ONLY_VIEWS.has(view) && user?.role !== "admin") {
      setMobileNavOpen(false);
      if (!user) {
        setAuthModal("admin-login");
      } else {
        showCartToast("Administrator access is required for the Admin Portal.");
      }
      return;
    }
    setActive(view);
    setMobileNavOpen(false);
    syncBrowserUrl(VIEW_TO_PATH[view] || "/store");
  }, [user, showCartToast]);

  // Keep browser Back/Forward navigation protected
  useEffect(() => {
    const onPopState = () => {
      if (!user && !guestMode) {
        syncBrowserUrl("/login", true);
        return;
      }
      const view = getViewFromLocation();
      if (!view) return;
      if (ADMIN_ONLY_VIEWS.has(view) && user?.role !== "admin") {
        const fallback = "Products";
        setActive(fallback);
        syncBrowserUrl(VIEW_TO_PATH[fallback], true);
        return;
      }
      setActive(view);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [user, guestMode]);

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
    navigate("Shopping Cart");
  }, [navigate]);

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
    setGuestMode(false);
    setAuthNotice("");
    setConversations([]);
    setCurrentConvId(null);
    setMessages([]);
    setCart(EMPTY_CART);
    setCartDrawerOpen(false);
    setSettingsOpen(false);
    setActive("Products");
    syncBrowserUrl("/login");
  };

  const handleAuthenticated = useCallback((loggedInUser) => {
    setUser(loggedInUser);
    setGuestMode(false);
    setAuthModal(null);
    setAuthNotice("");
    const targetView = loggedInUser?.role === "admin" ? "Admin" : "Products";
    setActive(targetView);
    syncBrowserUrl(VIEW_TO_PATH[targetView]);
  }, []);

  const openConversation = async (convId) => {
    stopSpeech();
    navigate("Chat");
    try {
      const data = await apiRequest(`/api/chats/${convId}`);
      setCurrentConvId(convId);
      setMessages(data.messages || []);
    } catch (err) {
      showCartToast(err.message || "Unable to load conversation.");
    }
  };

  useEffect(() => {
    if (!user) return;
    const sharedId = new URLSearchParams(window.location.search).get("chat");
    if (!sharedId || !/^\d+$/.test(sharedId)) return;
    apiRequest(`/api/chats/${sharedId}`).then((data) => {
      setCurrentConvId(Number(sharedId));
      setMessages(data.messages || []);
      setActive("Chat");
      window.history.replaceState({}, "", "/chat");
    }).catch((err) => showCartToast(err.message || "Unable to open conversation link."));
  }, [user, showCartToast]);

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
    } catch (err) { showCartToast(err.message); }
  };

  const updateConversationWorkspace = async (conv, workspace) => {
    try {
      const data = await apiRequest(`/api/chats/${conv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ workspace }),
      });
      setConversations((prev) => prev.map((item) => item.id === conv.id ? { ...item, state: data.conversation.state } : item));
    } catch (err) { showCartToast(err.message || "Unable to update conversation."); }
  };

  const shareConversation = async (conv, e) => {
    e.stopPropagation();
    const link = new URL(window.location.href);
    link.searchParams.set("chat", conv.id);
    try {
      await navigator.clipboard.writeText(link.toString());
      showCartToast("Conversation link copied. Sign in is required to open it.");
    } catch { showCartToast("Unable to copy conversation link in this browser."); }
  };

  const setConversationFolder = async (conv, e) => {
    e.stopPropagation();
    const current = conv.state?.workspace || {};
    const folder = window.prompt("Project or folder name (leave blank to remove):", current.folder || "");
    if (folder === null) return;
    await updateConversationWorkspace(conv, { folder: folder.trim() });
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
    } catch (err) { showCartToast(err.message); }
  };

  const newChat = () => {
    stopSpeech();
    setCurrentConvId(null);
    setMessages([]);
    setInput("");
    setAiStatus("");
    navigate("Chat");
  };

  const sendMessage = async (text, opts = {}) => {
    const trimmed = String(text || "").trim();
    if (!trimmed || streaming || sendInFlightRef.current) return;
    sendInFlightRef.current = true;
    const requestController = new AbortController();
    activeRequestRef.current = requestController;

    if (!user) {
      navigate("Chat");
      setInput("");
      setStreaming(true);
      const userId = `guest-u-${Date.now()}`;
      const botId = `guest-b-${Date.now()}`;
      const guestRecipeIntent = /recipe|ingredients|biryani|pasta|dosa|meal|grocery list|shopping list|budget/i.test(trimmed);
      setMessages((prev) => [...prev, { id: userId, sender: "user", content: trimmed }, { id: botId, sender: "assistant", content: "", metadata: { products: [] } }]);
      try {
        const result = await apiRequest("/api/guest/chat", { method: "POST", body: JSON.stringify({ content: trimmed }), signal: requestController.signal });
        setMessages((prev) => prev.map((m) => m.id === botId ? { id: botId, sender: "assistant", content: result.answer, metadata: { products: result.products || [], recipeIntent: guestRecipeIntent } } : m));
      } catch (err) {
        if (err.name === "AbortError") return;
        setMessages((prev) => prev.map((m) => m.id === botId ? { ...m, content: err.message || "Grovia AI is unavailable right now." } : m));
      } finally {
        setStreaming(false);
        sendInFlightRef.current = false;
        activeRequestRef.current = null;
      }
      return;
    }

    navigate("Chat");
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
      const recipeIntent = /recipe|ingredients|biryani|pasta|dosa|meal|grocery list|shopping list|budget/i.test(trimmed);
      setMessages((prev) => [
        ...(opts.regenerate ? prev : [...prev, { id: `u-${Date.now()}`, sender: "user", content: trimmed }]),
        { id: tempBotId, sender: "assistant", content: "", metadata: { products: [], recipeIntent } },
      ]);

      const token = getStoredToken();
      const response = await fetch(`${API_BASE_URL}/api/chats/${convId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content: trimmed, regenerate: Boolean(opts.regenerate) }),
        signal: requestController.signal,
      });

      if (!response.ok) {
        const message = await readApiErrorMessage(response, `Chat request failed (${response.status})`);
        throw new Error(message);
      }
      if (!response.body) throw new Error("Chat response did not include a stream.");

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
        } else if (eventName === "cart" && payload.cart) {
          setCart(normalizeCartState(payload.cart));
        } else if (eventName === "products") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, metadata: { ...m.metadata, products: payload.products || [] } } : m)));
        } else if (eventName === "delta") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId ? { ...m, content: (m.content || "") + (payload.text || "") } : m)));
        } else if (eventName === "done") {
          setMessages((prev) => prev.map((m) => (m.id === tempBotId
            ? { ...payload.message, metadata: { ...payload.message.metadata, recipeIntent: m.metadata?.recipeIntent } }
            : m)));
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
      if (err.name === "AbortError") {
        setMessages((prev) => prev.map((m) => m.id.startsWith("streaming-") && !m.content ? { ...m, content: "Generation stopped." } : m));
        return;
      }
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, sender: "assistant", content: `Error: ${err.message}` },
      ]);
      setAiStatus("");
    } finally {
      setStreaming(false);
      sendInFlightRef.current = false;
      activeRequestRef.current = null;
    }
  };

  const stopGeneration = () => {
    activeRequestRef.current?.abort();
    setAiStatus("");
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNotice("Voice input is not supported in this browser. You can type your request instead.");
      window.setTimeout(() => setVoiceNotice(""), 4200);
      return;
    }
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = navigator.language || "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => { setListening(true); setVoiceNotice("Listening… edit the transcription before sending."); };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0]?.transcript || "").join("");
      setInput((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}${transcript}`);
    };
    recognition.onerror = () => setVoiceNotice("Could not capture speech. Check microphone access and try again.");
    recognition.onend = () => { setListening(false); recognitionRef.current = null; window.setTimeout(() => setVoiceNotice(""), 4200); };
    recognition.start();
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

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("grovia-sidebar-collapsed", String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));
  const pageMeta = PAGE_LABELS[active] || { title: active, sub: "Grovia Workspace" };
  const cartCount = Number(cart?.item_count || 0);

  // Dedicated mobile-friendly demo payment confirmation page (opened by scanning QR code)
  if (demoPayToken) {
    return <DemoPayPage token={demoPayToken} />;
  }

  if (!user && !guestMode) {
    return (
      <LoginPage
        initialNotice={authNotice}
        isAdminRoute={initialAdminRoute}
        onSuccess={handleAuthenticated}
        onGuest={() => {
          setGuestMode(true);
          setActive("Products");
          syncBrowserUrl("/store");
        }}
      />
    );
  }

  const renderMainContent = () => {
    if (active === "Products" || active === "Shopping Cart" || active === "Orders" || active === "Wishlist") {
      const tabMap = { Products: "shop", "Shopping Cart": "cart", Orders: "orders", Wishlist: "wishlist" };
      const reverseMap = { shop: "Products", deals: "Deals", cart: "Shopping Cart", orders: "Orders", wishlist: "Wishlist" };
      return (
        <KioskView
          user={user}
          onOpenAuth={(m) => setAuthModal(m)}
          cart={cart}
          onCartChange={setCart}
          onReloadCart={loadCart}
          onCartAdded={showCartToast}
          subTab={tabMap[active] || "shop"}
          onSubTabChange={(nextTab) => navigate(reverseMap[nextTab] || "Products")}
          onOpenCombos={() => navigate("Combos")}
          refreshKey={active === "Orders" ? refreshKeys.orders : refreshKeys.products}
        />
      );
    }
    if (active === "Deals") {
      return (
        <DealsSection
          user={user}
          onOpenAuth={(m) => setAuthModal(m)}
          refreshKey={refreshKeys.deals}
          onAddedToCart={(cartData, productName) => {
            setCart(cartData);
            showCartToast(productName ? `Added ${productName} to cart` : "Added item to cart");
          }}
        />
      );
    }
    if (active === "Combos") {
      return (
        <CombosView
          user={user}
          onOpenAuth={(m) => setAuthModal(m)}
          onCartChange={setCart}
          onCartAdded={showCartToast}
          refreshKey={refreshKeys.combos}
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
        <div className="welcome-wrap page-enter">
          <div className="eyebrow">
            <IconSparkle size={12} className="spark" /> GROVIA AI <i /> NEXT-GEN GROCERY COMMERCE
          </div>
          <div className="hero-mark">
            <BrandMark />
            <span className="orbit orbit-one" />
            <span className="orbit orbit-two" />
          </div>
          <h1>
            Your Smart Grocery<br />
            <em>Assistant</em>
          </h1>
          <p className="intro">
            Discover fresh groceries, compare live prices, unlock curated combos,<br className="desktop-break" /> and manage meals &amp; budgets effortlessly.
          </p>

          <div className="hero-quick-links">
            <button type="button" className="hero-cta-primary" onClick={() => navigate("Products")}>
              <IconGrid size={16} /> Explore 5,000+ Products
            </button>
            <button type="button" className="hero-cta-ghost" onClick={() => navigate("Deals")}>
              <IconTag size={16} /> View Live Deals
            </button>
            <button type="button" className="hero-cta-ghost" onClick={() => navigate("Combos")}>
              <IconLayers size={16} /> Smart Combos
            </button>
          </div>

          <div className="feature-grid">
            {features.map((feature, i) => {
              const Icon = feature.icon;
              return (
                <button
                  className="feature-card"
                  key={feature.title}
                  onClick={() => navigate(feature.key)}
                >
                  <div className={`feature-icon icon-${i}`}>
                    <Icon size={18} />
                  </div>
                  <span className="feature-tag">{feature.tag}</span>
                  <h2>{feature.title}</h2>
                  <p>{feature.desc}</p>
                  <span className="card-arrow"><IconArrowUpRight size={15} /></span>
                </button>
              );
            })}
          </div>

          <div className="suggestion-row">
            <span className="suggestion-label">TRY ASKING</span>
            <div className="chips">
              {suggestions.map((s) => (
                <button key={s} className="chip" onClick={() => sendMessage(s)}>
                  {s}
                  <IconArrowUpRight size={13} />
                </button>
              ))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="messages page-enter">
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
                    <ChatProductStrip products={message.metadata.products} onNavigate={navigate} />
                  )}
                  {message.metadata?.recipeIntent && Array.isArray(message.metadata?.products) && message.metadata.products.length > 0 && (
                    <div className="recipe-cart-action">
                      <span>Matched product estimate: {formatPrice(message.metadata.products.reduce((sum, p) => sum + Number(p.discounted_price ?? p.price ?? 0), 0))}</span>
                      <button type="button" className="btn-primary" onClick={async () => {
                        if (!user) { setAuthModal("customer-login"); return; }
                        try {
                          let nextCart = cart;
                          for (const p of message.metadata.products.filter((item) => Number(item.stock) > 0)) {
                            nextCart = await apiRequest("/api/cart", { method: "POST", body: JSON.stringify({ product_id: p.id, quantity: 1 }) });
                          }
                          setCart(nextCart);
                          showCartToast("Available recipe products added to your cart.");
                        } catch (err) { showCartToast(err.message || "Unable to add recipe items."); }
                      }}>Add All Available to Cart</button>
                    </div>
                  )}
                  {message.content && (
                    <div className="msg-actions">
                      <button type="button" onClick={() => copyMessage(message)} title="Copy response">
                        {copiedId === message.id ? <><IconCheck size={13} /> Copied</> : <><IconCopy size={13} /> Copy</>}
                      </button>
                      <button type="button" onClick={() => speakMessage(message)} title={speakingId === message.id ? "Stop audio" : "Listen"}>
                        <IconVolume size={13} /> {speakingId === message.id ? "Stop" : "Listen"}
                      </button>
                      <button type="button" onClick={() => downloadMessage(message)} title="Download as text">
                        <IconDownload size={13} /> Download
                      </button>
                      <button type="button" onClick={() => regenerateFrom(idx)} disabled={streaming} title="Regenerate response">
                        <IconRefresh size={13} /> Regenerate
                      </button>
                      <button
                        type="button"
                        className={message.feedback === 1 ? "fb-active" : ""}
                        onClick={() => submitFeedback(message, 1)}
                        title="Helpful"
                        aria-label="Mark helpful"
                      >
                        <IconThumbUp size={13} />
                      </button>
                      <button
                        type="button"
                        className={message.feedback === -1 ? "fb-active" : ""}
                        onClick={() => submitFeedback(message, -1)}
                        title="Not helpful"
                        aria-label="Mark not helpful"
                      >
                        <IconThumbDown size={13} />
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

  const primaryNav = [
    { key: "Chat", label: "Chat", icon: IconChat },
    { key: "Products", label: "Products", icon: IconGrid },
    { key: "Deals", label: "Deals", icon: IconTag },
    { key: "Combos", label: "Combos", icon: IconLayers },
    { key: "Shopping Cart", label: "Shopping Cart", icon: IconCart, badge: cartCount > 0 ? cartCount : null },
    { key: "Orders", label: "Orders", icon: IconPackage },
    { key: "Wishlist", label: "Wishlist", icon: IconStar },
  ];

  return (
    <div className={`app theme-${theme} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <AnimatedBackground />

      <div
        className={`sidebar-backdrop ${mobileNavOpen ? "is-open" : ""}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden={!mobileNavOpen}
      />

      <aside className={`sidebar ${mobileNavOpen ? "is-open" : ""} ${sidebarCollapsed ? "is-collapsed" : ""}`}>
        <div className="sidebar-brand-row">
          <button className="brand lockup" onClick={newChat} aria-label="Grovia home" title="Grovia">
            <BrandMark />
            <span className="brand-copy">
              <b>grovia</b>
              <small>SMART GROCERY OS</small>
            </span>
          </button>
          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <IconSidebarToggle size={17} />
          </button>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <IconClose size={18} />
          </button>
        </div>

        <button className="new-chat" onClick={newChat} title="New Chat (⌘K)">
          <IconPlus size={16} />
          <span className="new-chat-label">New Chat</span>
          <kbd>⌘K</kbd>
        </button>

        <nav className="nav-group" aria-label="Primary navigation">
          <div className="side-heading">NAVIGATION</div>
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${active === item.key ? "selected" : ""}`}
                onClick={() => navigate(item.key)}
                title={item.badge ? `${item.label} (${item.badge})` : item.label}
                aria-label={item.label}
              >
                <span className="nav-icon"><Icon size={17} /></span>
                <span className="nav-label">{item.label}</span>
                {item.badge !== undefined && item.badge !== null && (
                  <span className="nav-count">{item.badge > 99 ? "99+" : item.badge}</span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            className={`nav-item ${active === "Admin" ? "selected" : ""}`}
            onClick={() => (user?.role === "admin" ? navigate("Admin") : setAuthModal("admin-login"))}
            title="Admin Portal"
            aria-label="Admin Portal"
          >
            <span className="nav-icon"><IconShield size={17} /></span>
            <span className="nav-label">Admin Portal</span>
          </button>
        </nav>

        <div className="nav-group recent">
          <div className="side-heading recent-heading"><span>{showArchivedChats ? "ARCHIVED CHATS" : "RECENT CHATS"}</span><button type="button" className="recent-act" onClick={() => setShowArchivedChats((value) => !value)} title={showArchivedChats ? "Show recent chats" : "Show archived chats"}>⇄</button></div>
          {user && <input className="chat-history-search" value={chatSearch} onChange={(e) => setChatSearch(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" />}
          {!user && <div className="recent-empty">Sign in to sync chat history</div>}
          {user && conversations.filter((conv) => Boolean(conv.state?.workspace?.archived) === showArchivedChats).length === 0 && <div className="recent-empty">No saved chats found</div>}
          {conversations.filter((conv) => Boolean(conv.state?.workspace?.archived) === showArchivedChats).map((conv) => (
            <div key={conv.id} className={`recent-row ${currentConvId === conv.id && active === "Chat" ? "selected" : ""}`}>
              <button className="nav-item recent-item" onClick={() => openConversation(conv.id)} title={conv.title}>
                <span className="nav-icon"><IconClock size={14} /></span>
                <span className="recent-title">{conv.title}</span>
              </button>
              <button className="recent-act" onClick={(e) => renameConversation(conv, e)} title="Rename chat" aria-label="Rename chat">
                <IconEdit size={13} />
              </button>
              <button className="recent-act" onClick={(e) => { e.stopPropagation(); updateConversationWorkspace(conv, { pinned: !conv.state?.workspace?.pinned }); }} title={conv.state?.workspace?.pinned ? "Unpin chat" : "Pin chat"} aria-label={conv.state?.workspace?.pinned ? "Unpin chat" : "Pin chat"}>⌖</button>
              <button className="recent-act" onClick={(e) => setConversationFolder(conv, e)} title={`Project${conv.state?.workspace?.folder ? `: ${conv.state.workspace.folder}` : ""}`} aria-label="Set project folder">▱</button>
              <button className="recent-act" onClick={(e) => { e.stopPropagation(); updateConversationWorkspace(conv, { archived: !showArchivedChats }); }} title={showArchivedChats ? "Restore chat" : "Archive chat"} aria-label={showArchivedChats ? "Restore chat" : "Archive chat"}>⌑</button>
              <button className="recent-act" onClick={(e) => shareConversation(conv, e)} title="Copy conversation link" aria-label="Copy conversation link">↗</button>
              <button className="recent-act" onClick={(e) => deleteConversation(conv, e)} title="Delete chat" aria-label="Delete chat">
                <IconTrash size={13} />
              </button>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-utility-row">
            <button
              type="button"
              className="nav-item"
              onClick={() => { setSettingsOpen(true); setMobileNavOpen(false); }}
              title="Settings"
              aria-label="Settings"
            >
              <span className="nav-icon"><IconSettings size={17} /></span>
              <span className="nav-label">Settings</span>
            </button>
            <button
              type="button"
              className="sidebar-theme-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              aria-pressed={theme === "light"}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              <span key={theme} className="theme-symbol">
                {theme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
              </span>
            </button>
          </div>

          <div
            className="profile"
            role="button"
            tabIndex={0}
            title={user ? `${user.full_name || user.username} (${user.role})` : "Sign in"}
            onClick={() => (user ? setSettingsOpen(true) : setAuthModal("customer-login"))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (user) setSettingsOpen(true);
                else setAuthModal("customer-login");
              }
            }}
          >
            <div className="avatar">{user ? (user.full_name || user.username)[0].toUpperCase() : "G"}</div>
            <div className="profile-meta">
              <b>{user ? user.full_name || user.username : "Sign in"}</b>
              <small>{user ? `${user.role} account` : "Customer / Admin"}</small>
            </div>
            <span className="more">···</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="topbar-icon-btn mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <IconMenu size={19} />
            </button>
            <div className="page-heading">
              <div className="page-title-row">
                <b>{pageMeta.title}</b>
                <span className="page-crumb-sep">/</span>
                <span className="page-sub">{pageMeta.sub}</span>
              </div>
            </div>
          </div>

          <div className="top-actions">
            <span className={`online ${aiHealth.online === false ? "is-offline" : ""}`} title="Grovia live backend status">
              <i />
              <span className="online-label">
                {aiHealth.online === false
                  ? "Offline"
                  : aiHealth.aiConfigured
                  ? "Grovia AI Online"
                  : "Grovia Online"}
              </span>
            </span>

            <button
              type="button"
              className={`topbar-icon-btn ${refreshing ? "is-spinning" : ""}`}
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label={`Refresh ${pageMeta.title}`}
              title={`Refresh ${pageMeta.title}`}
            >
              <IconRefresh size={16} />
            </button>

            <button
              type="button"
              className="topbar-icon-btn hide-xs"
              onClick={() => navigate("Products")}
              aria-label="Browse Products"
              title="Browse Products"
            >
              <IconGrid size={16} />
            </button>

            <button
              type="button"
              className="topbar-icon-btn hide-xs"
              onClick={() => navigate("Deals")}
              aria-label="View Deals"
              title="View Deals"
            >
              <IconTag size={16} />
            </button>

            <button
              type="button"
              className="topbar-icon-btn topbar-cart-btn"
              onClick={() => navigate("Shopping Cart")}
              aria-label={`Open Shopping Cart (${cartCount} items)`}
              title="Shopping Cart"
            >
              <IconCart size={16} />
              {cartCount > 0 && <span className="topbar-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
            </button>

            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              aria-pressed={theme === "light"}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              <span key={theme} className="theme-symbol" aria-hidden="true">
                {theme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
              </span>
            </button>

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              title="Settings"
            >
              <IconSettings size={16} />
            </button>
          </div>
        </header>

        <section className={`content ${(messages.length > 0 && active === "Chat") || active !== "Chat" ? "chat-mode" : ""}`}>
          <div key={active} className="view-transition">
            {renderMainContent()}
          </div>
        </section>

        {active === "Chat" && (
          <div className="composer-wrap">
            <div className="composer">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
                }}
                onKeyDown={(e) => {
                  if (shouldSendChatOnEnter(e, input, streaming || sendInFlightRef.current)) sendMessage(input);
                }}
                placeholder={user ? "Ask Grovia anything about groceries, deals, budgets, or meals..." : "Sign in to chat with Grovia AI..."}
                aria-label="Message Grovia"
              />
              <div className="composer-tools">
                <button
                  className={`voice-button ${listening ? "is-listening" : ""}`}
                  type="button"
                  onClick={toggleVoiceInput}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={listening}
                  title={listening ? "Stop voice input" : "Dictate a message"}
                  disabled={streaming}
                >
                  {listening ? "■" : "🎙"}
                </button>
                <button
                  className="send-button"
                  disabled={!streaming && !input.trim()}
                  onClick={() => streaming ? stopGeneration() : sendMessage(input)}
                  aria-label={streaming ? "Stop generation" : "Send message"}
                  title={streaming ? "Stop generation" : "Send message"}
                >
                  {streaming ? "■" : <IconSend size={17} />}
                </button>
              </div>
            </div>
            {voiceNotice && <div className="voice-notice" role="status">{voiceNotice}</div>}
            <p className="composer-note">
              <IconSparkle size={11} className="spark" />{" "}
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
          onSuccess={handleAuthenticated}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          user={user}
          theme={theme}
          onToggleTheme={toggleTheme}
          onUserUpdate={setUser}
          onLogout={handleLogout}
          onOpenAuth={(m) => setAuthModal(m)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {(active === "Products" || active === "Deals" || active === "Combos") && (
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
          <span className="cart-toast-check" aria-hidden="true"><IconCheck size={14} /></span>
          <span>{cartToast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
