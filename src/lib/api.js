// In development, use Vite's same-origin /api proxy. Set VITE_API_URL when
// the frontend and backend are deployed on separate hosts.
export const API_BASE_URL = (import.meta.env?.VITE_API_URL || "").replace(/\/$/, "");

const TOKEN_KEY = "grovia-auth-token";
const REMEMBERED_USER_KEY = "grovia-remembered-user";

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export async function readApiErrorMessage(response, fallback) {
  try {
    const data = await response.clone().json();
    if (typeof data?.message === "string" && data.message.trim()) return data.message.trim();
  } catch {
    // Non-JSON responses use the caller's contextual fallback.
  }
  return fallback;
}

export function setStoredToken(token, rememberMe = true) {
  try {
    if (!token) {
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
      return;
    }
    if (rememberMe) {
      localStorage.setItem(TOKEN_KEY, token);
      sessionStorage.removeItem(TOKEN_KEY);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    /* ignore storage errors */
  }
}

export function getRememberedIdentifier() {
  try {
    return localStorage.getItem(REMEMBERED_USER_KEY) || "";
  } catch {
    return "";
  }
}

export function setRememberedIdentifier(identifier) {
  try {
    const clean = String(identifier || "").trim();
    if (clean) localStorage.setItem(REMEMBERED_USER_KEY, clean);
    else localStorage.removeItem(REMEMBERED_USER_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export function parseStoredTokenPayload() {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (payload?.exp && Number(payload.exp) * 1000 <= Date.now()) {
      setStoredToken("");
      return null;
    }
    if (!payload?.sub || !payload?.role) return null;
    return {
      id: Number(payload.sub),
      username: payload.username || "",
      role: payload.role,
    };
  } catch {
    setStoredToken("");
    return null;
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const { timeoutMs = 0, signal: externalSignal, ...fetchOptions } = options;
  const headers = {
    "Content-Type": "application/json",
    ...(fetchOptions.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  if (controller && externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }

  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      ...(controller ? { signal: controller.signal } : externalSignal ? { signal: externalSignal } : {}),
    });
  } catch (fetchErr) {
    if (timer) clearTimeout(timer);
    if (externalSignal?.aborted) throw fetchErr;
    const isTimeout = fetchErr?.name === "AbortError";
    const err = new Error(
      isTimeout
        ? "Request timed out. The Grovia server may be waking up—please try again in a moment."
        : API_BASE_URL
        ? "Unable to reach the Grovia server. Please wait a moment and try again."
        : "Backend server is not reachable on port 5000. Start the Grovia backend server and try again."
    );
    err.status = isTimeout ? 408 : 0;
    throw err;
  }
  if (timer) clearTimeout(timer);

  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok || data.success === false) {
    const fallback =
      !isJson && res.status >= 500
        ? API_BASE_URL
          ? "The Grovia server is temporarily unavailable. Please try again shortly."
          : "Backend server is not responding on port 5000. Start the Grovia backend server and try again."
        : !isJson && res.status === 404
        ? `API endpoint not found (${path}).`
        : `Request failed (${res.status})`;
    const err = new Error(data.message || fallback);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function formatPrice(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `₹${n.toFixed(2)}` : "₹0.00";
}

export function calculateDiscountPercentage(originalPrice, sellingPrice) {
  const orig = Number(originalPrice);
  const sell = Number(sellingPrice);
  if (!Number.isFinite(orig) || !Number.isFinite(sell) || orig <= 0 || orig <= sell || sell < 0) {
    return 0;
  }
  return Math.min(100, Math.round(((orig - sell) / orig) * 10000) / 100);
}

export function formatDiscountLabel(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n <= 0) return "";
  const formatted = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  return `${formatted}% OFF`;
}

export function getProductPricing(p) {
  if (!p) return { sellingPrice: 0, originalPrice: null, discountPercentage: 0, hasDiscount: false, savings: 0 };
  const basePrice = Number(p.price ?? 0);
  const legacyDiscount = p.discounted_price !== null && p.discounted_price !== undefined ? Number(p.discounted_price) : null;
  const sellingPrice = legacyDiscount !== null && Number.isFinite(legacyDiscount) && legacyDiscount < basePrice ? legacyDiscount : basePrice;

  const rawOrig = p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null;
  const originalPrice =
    rawOrig !== null && Number.isFinite(rawOrig) && rawOrig > sellingPrice
      ? rawOrig
      : legacyDiscount !== null && Number.isFinite(legacyDiscount) && legacyDiscount < basePrice
      ? basePrice
      : null;

  const storedPct = Number(p.discount_percentage ?? 0);
  const discountPercentage =
    originalPrice !== null
      ? storedPct > 0
        ? storedPct
        : calculateDiscountPercentage(originalPrice, sellingPrice)
      : 0;

  const hasDiscount = originalPrice !== null && originalPrice > sellingPrice && discountPercentage > 0;
  const savings = hasDiscount ? Number((originalPrice - sellingPrice).toFixed(2)) : 0;

  return { sellingPrice, originalPrice, discountPercentage, hasDiscount, savings };
}

export function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
