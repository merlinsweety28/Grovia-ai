import { useMemo, useState } from "react";
import {
  apiRequest,
  getRememberedIdentifier,
  setRememberedIdentifier,
  setStoredToken,
} from "../lib/api.js";
import { IconEye, IconEyeOff, IconSparkle } from "./Icons.jsx";
import "./LoginPage.css";

function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: "", cls: "" };
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score++;
  if (score <= 1) return { score: 1, label: "Weak", cls: "weak" };
  if (score === 2) return { score: 2, label: "Fair", cls: "fair" };
  if (score === 3) return { score: 3, label: "Good", cls: "good" };
  return { score: 4, label: "Strong", cls: "strong" };
}

function sanitizePhoneInput(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 10);
}

const PARTICLES = [
  { id: 1, left: "6%", top: "18%", size: 5, delay: "0s", dur: "11s", tone: "mint" },
  { id: 2, left: "14%", top: "72%", size: 4, delay: "-2.4s", dur: "13s", tone: "turquoise" },
  { id: 3, left: "22%", top: "38%", size: 6, delay: "-4.1s", dur: "15s", tone: "emerald" },
  { id: 4, left: "29%", top: "84%", size: 3, delay: "-1.2s", dur: "10s", tone: "mint" },
  { id: 5, left: "36%", top: "14%", size: 4, delay: "-5.7s", dur: "14s", tone: "turquoise" },
  { id: 6, left: "44%", top: "64%", size: 5, delay: "-3.3s", dur: "12s", tone: "emerald" },
  { id: 7, left: "54%", top: "12%", size: 4, delay: "-6.5s", dur: "16s", tone: "mint" },
  { id: 8, left: "62%", top: "78%", size: 6, delay: "-2.0s", dur: "13s", tone: "turquoise" },
  { id: 9, left: "71%", top: "24%", size: 5, delay: "-4.8s", dur: "11s", tone: "emerald" },
  { id: 10, left: "78%", top: "58%", size: 3, delay: "-1.5s", dur: "14s", tone: "mint" },
  { id: 11, left: "86%", top: "16%", size: 5, delay: "-7.2s", dur: "15s", tone: "turquoise" },
  { id: 12, left: "92%", top: "74%", size: 4, delay: "-3.9s", dur: "12s", tone: "emerald" },
  { id: 13, left: "11%", top: "48%", size: 3, delay: "-5.1s", dur: "17s", tone: "turquoise" },
  { id: 14, left: "83%", top: "40%", size: 4, delay: "-0.8s", dur: "13s", tone: "mint" },
  { id: 15, left: "48%", top: "88%", size: 5, delay: "-6.1s", dur: "14s", tone: "turquoise" },
  { id: 16, left: "66%", top: "44%", size: 3, delay: "-2.9s", dur: "11s", tone: "mint" },
];

export default function LoginPage({ onSuccess, onGuest, initialNotice = "", isAdminRoute = false }) {
  const remembered = useMemo(() => getRememberedIdentifier(), []);
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [identifier, setIdentifier] = useState(remembered);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => Boolean(remembered) || true);

  // Registration-only fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [address, setAddress] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialNotice);

  const strength = getPasswordStrength(password);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
    setNotice("");
    setPhoneError("");
    setPassword("");
    setShowPassword(false);
  };

  const handlePhoneChange = (e) => {
    const cleaned = sanitizePhoneInput(e.target.value);
    setPhone(cleaned);
    if (cleaned.length > 0 && cleaned.length < 10) {
      setPhoneError("Phone number must be exactly 10 digits.");
    } else {
      setPhoneError("");
    }
  };

  const handlePhonePaste = (e) => {
    const pasted = e.clipboardData?.getData("text") || "";
    const digitsOnly = pasted.replace(/\D/g, "");
    e.preventDefault();
    if (digitsOnly.length > 10) {
      setPhoneError("Cannot paste more than 10 digits. Enter a 10-digit mobile number.");
      return;
    }
    setPhone(digitsOnly.slice(0, 10));
    setPhoneError(digitsOnly.length > 0 && digitsOnly.length < 10 ? "Phone number must be exactly 10 digits." : "");
  };

  const handlePhoneKeyDown = (e) => {
    const allowedKeys = ["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Home", "End", "Enter"];
    if (allowedKeys.includes(e.key) || e.ctrlKey || e.metaKey) return;
    if (!/^\d$/.test(e.key) || phone.length >= 10) {
      e.preventDefault();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier) {
      setError(mode === "register" ? "Please choose a username." : "Please enter your username or email.");
      return;
    }
    if (!password || !password.trim()) {
      setError("Password cannot be empty.");
      return;
    }

    if (mode === "register") {
      if (cleanIdentifier.length < 3 || cleanIdentifier.length > 60) {
        setError("Username must be between 3 and 60 characters.");
        return;
      }
      if (!fullName.trim()) {
        setError("Please enter your full name.");
        return;
      }
      const cleanEmail = email.trim();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError("Please provide a valid email address.");
        return;
      }
      if (phone.length !== 10) {
        setPhoneError("Phone number must be exactly 10 digits.");
        setError("Please enter a valid 10-digit mobile number.");
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError("Password must be at least 8 characters and include a letter and a number.");
        return;
      }
    }

    setBusy(true);
    try {
      let data;
      if (mode === "register") {
        data = await apiRequest("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            username: cleanIdentifier,
            email: email.trim(),
            full_name: fullName.trim(),
            password,
            phone,
            address: address.trim(),
          }),
        });
        setStoredToken(data.token, true);
        setRememberedIdentifier(cleanIdentifier);
      } else {
        data = await apiRequest("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({
            username: cleanIdentifier,
            password,
            rememberMe,
          }),
        });
        setStoredToken(data.token, rememberMe);
        if (rememberMe) {
          setRememberedIdentifier(cleanIdentifier);
        } else {
          setRememberedIdentifier("");
        }
      }
      onSuccess(data.user);
    } catch (err) {
      setError(err.message || "Authentication failed. Please check your credentials.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grovia-login-page">
      {/* Multi-layered emerald, mint & turquoise ambient gradient background */}
      <div className="login-bg" aria-hidden="true">
        <div className="login-mesh" />
        <div className="login-orb login-orb-emerald" />
        <div className="login-orb login-orb-mint" />
        <div className="login-orb login-orb-turquoise" />
        <div className="login-grid" />

        {/* Glowing ambient particles */}
        <div className="login-particles">
          {PARTICLES.map((p) => (
            <span
              key={p.id}
              className={`login-particle tone-${p.tone}`}
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: p.delay,
                animationDuration: p.dur,
              }}
            />
          ))}
        </div>

        {/* Animated floating grocery elements */}
        <div className="login-floating-groceries">
          {/* Fresh Leaf */}
          <div className="grocery-float gf-1">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M14 50C14 24 32 10 52 10C52 30 38 48 14 50Z" stroke="currentColor" strokeWidth="1.8" />
              <path d="M14 50L40 24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
          {/* Citrus Slice */}
          <div className="grocery-float gf-2">
            <svg viewBox="0 0 64 64" fill="none">
              <circle cx="32" cy="32" r="22" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="32" cy="32" r="16" stroke="currentColor" strokeWidth="1.2" strokeDasharray="4 4" />
              <path d="M32 16v32M16 32h32M21 21l22 22M43 21 21 43" stroke="currentColor" strokeWidth="1.2" opacity="0.75" />
            </svg>
          </div>
          {/* Smart Basket */}
          <div className="grocery-float gf-3">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M14 28h36l-4 24H18L14 28Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M22 28c0-8 4.5-14 10-14s10 6 10 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M26 36v10M32 36v10M38 36v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.75" />
            </svg>
          </div>
          {/* Organic Apple */}
          <div className="grocery-float gf-4">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M32 18c-8-4-18 3-18 16 0 12 8 21 14 21 2 0 3-1 4-1s2 1 4 1c6 0 14-9 14-21 0-13-10-20-18-16Z" stroke="currentColor" strokeWidth="1.8" />
              <path d="M32 18c1-5 5-8 9-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          {/* Avocado */}
          <div className="grocery-float gf-5">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M32 10c-9 0-16 14-16 26a16 16 0 0 0 32 0c0-12-7-26-16-26Z" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="32" cy="39" r="6.5" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </div>
          {/* Sprout / Herb */}
          <div className="grocery-float gf-6">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M32 52V28" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M32 34c-11 0-18-6-18-16 11 0 18 6 18 16Z" stroke="currentColor" strokeWidth="1.8" />
              <path d="M32 28c11 0 18-6 18-16-11 0-18 6-18 16Z" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </div>
          {/* AI Sparkle */}
          <div className="grocery-float gf-7">
            <svg viewBox="0 0 48 48" fill="none">
              <path d="m24 4 4.2 15.8L44 24l-15.8 4.2L24 44l-4.2-15.8L4 24l15.8-4.2L24 4Z" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </div>
          {/* Carrot / Fresh Produce */}
          <div className="grocery-float gf-8">
            <svg viewBox="0 0 64 64" fill="none">
              <path d="M40 24c4 4 3 10-2 15L20 50l11-18c5-5 11-6 9-8Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              <path d="M42 22c2-5 6-8 10-9M40 20c-1-5 1-9 4-12M44 24c5-1 9 1 11 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>
        </div>
      </div>

      {/* Centred Glassmorphism Login Card */}
      <section
        className={`login-glass-card ${mode === "register" ? "is-register" : ""}`}
        aria-label={mode === "register" ? "Create Grovia account" : "Sign in to Grovia"}
      >
        <div className="login-card-glow" aria-hidden="true" />

        {/* Grovia Logo & Brand Header */}
        <header className="login-brand">
          <div className="login-logo-badge" aria-hidden="true">
            <svg viewBox="0 0 36 36" width="28" height="28" fill="none">
              <path
                d="M18 5C10.8 5 5 10.8 5 18c0 5.4 3.3 10 8 12 0-6.2 4.8-12 12.2-13.6C23 22 18.6 25.5 14 26.8c1.2.8 2.6 1.2 4 1.2 7.2 0 13-5.8 13-13C31 9.5 25.2 5 18 5Z"
                fill="currentColor"
                opacity="0.95"
              />
              <circle cx="23.5" cy="11.5" r="2.2" fill="#22d3ee" />
            </svg>
          </div>
          <div className="login-brand-text">
            <span className="login-wordmark">Grovia</span>
            <span className="login-ai-pill">
              <IconSparkle size={11} /> {isAdminRoute && mode === "login" ? "ADMIN PORTAL" : "AI GROCERY"}
            </span>
          </div>
        </header>

        <div className="login-heading">
          <h1>
            {mode === "register"
              ? "Create your account"
              : isAdminRoute
              ? "Administrator Sign In"
              : "Welcome back"}
          </h1>
          <p>
            {mode === "register"
              ? "Join Grovia for fresh groceries, smart combos & AI meal planning."
              : isAdminRoute
              ? "Sign in with your administrator account to open the Admin Portal."
              : "Sign in to continue to your grocery store or admin portal."}
          </p>
        </div>

        {notice && (
          <div className="login-alert login-alert-info" role="status">
            {notice}
          </div>
        )}
        {error && (
          <div className="login-alert login-alert-error" role="alert">
            {error}
          </div>
        )}

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="login-field">
            <label htmlFor="grovia-identifier">
              {mode === "register" ? "Username" : "Username or Email"}
            </label>
            <div className="login-input-wrap">
              <span className="login-input-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21a8 8 0 0 0-16 0" />
                  <circle cx="12" cy="8" r="4.2" />
                </svg>
              </span>
              <input
                id="grovia-identifier"
                type="text"
                className="login-input"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                placeholder={mode === "register" ? "Choose a username" : "Enter username or email"}
                required
              />
            </div>
          </div>

          {mode === "register" && (
            <>
              <div className="login-row-2">
                <div className="login-field">
                  <label htmlFor="grovia-fullname">Full Name</label>
                  <div className="login-input-wrap">
                    <input
                      id="grovia-fullname"
                      type="text"
                      className="login-input login-input-plain"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                      placeholder="Your full name"
                      required
                    />
                  </div>
                </div>
                <div className="login-field">
                  <label htmlFor="grovia-email">Email</label>
                  <div className="login-input-wrap">
                    <input
                      id="grovia-email"
                      type="email"
                      className="login-input login-input-plain"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      placeholder="you@example.com"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="login-row-2">
                <div className="login-field">
                  <label htmlFor="grovia-phone">Mobile Number</label>
                  <div className="login-input-wrap">
                    <input
                      id="grovia-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      className={`login-input login-input-plain ${phoneError ? "is-invalid" : ""}`}
                      value={phone}
                      onChange={handlePhoneChange}
                      onKeyDown={handlePhoneKeyDown}
                      onPaste={handlePhonePaste}
                      autoComplete="tel-national"
                      placeholder="10-digit number"
                      aria-invalid={Boolean(phoneError)}
                      required
                    />
                  </div>
                  {phoneError && <span className="login-field-err">{phoneError}</span>}
                </div>
                <div className="login-field">
                  <label htmlFor="grovia-address">Address (optional)</label>
                  <div className="login-input-wrap">
                    <input
                      id="grovia-address"
                      type="text"
                      className="login-input login-input-plain"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      autoComplete="street-address"
                      placeholder="Delivery address"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="login-field">
            <label htmlFor="grovia-password">Password</label>
            <div className="login-input-wrap">
              <span className="login-input-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="11" width="16" height="10" rx="2.5" />
                  <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
                </svg>
              </span>
              <input
                id="grovia-password"
                type={showPassword ? "text" : "password"}
                className="login-input login-input-pw"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                placeholder={mode === "register" ? "Min 8 chars, letter & number" : "Enter your password"}
                required
              />
              <button
                type="button"
                className="login-pw-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <IconEyeOff size={17} /> : <IconEye size={17} />}
              </button>
            </div>
            {mode === "register" && password.length > 0 && (
              <div className="login-pw-strength" aria-live="polite">
                <div className="login-pw-track">
                  <div
                    className={`login-pw-bar ${strength.cls}`}
                    style={{ width: `${(strength.score / 4) * 100}%` }}
                  />
                </div>
                <span className={`login-pw-label ${strength.cls}`}>{strength.label}</span>
              </div>
            )}
          </div>

          {mode === "login" && (
            <div className="login-options-row">
              <label className="login-remember">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span className="login-checkbox-ui" aria-hidden="true">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <span>Remember me</span>
              </label>
              <span className="login-role-note">Role-verified access</span>
            </div>
          )}

          <button type="submit" className="login-submit-btn" disabled={busy}>
            <span className="login-submit-sheen" aria-hidden="true" />
            {busy ? (
              <span className="login-btn-loading">
                <span className="login-spinner" aria-hidden="true" />
                {mode === "register" ? "Creating account..." : "Signing in..."}
              </span>
            ) : (
              <span>{mode === "register" ? "Create Customer Account" : "Sign In"}</span>
            )}
          </button>
        </form>

        <div className="login-footer">
          {mode === "login" ? (
            <p className="login-switch">
              New to Grovia?{" "}
              <button type="button" onClick={() => switchMode("register")}>
                Create an account
              </button>
            </p>
          ) : (
            <p className="login-switch">
              Already have an account?{" "}
              <button type="button" onClick={() => switchMode("login")}>
                Sign in
              </button>
            </p>
          )}

          {onGuest && (
            <button type="button" className="login-guest-link" onClick={onGuest}>
              Browse store as guest <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
