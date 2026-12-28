import { useState } from "react";
import { apiRequest, setStoredToken } from "../lib/api.js";

export default function AuthModal({ initialMode = "customer-login", onSuccess, onClose }) {
  const [mode, setMode] = useState(initialMode); // customer-login | customer-register | admin-login
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const cleanUsername = username.trim();
      const cleanEmail = email.trim();
      const cleanFullName = fullName.trim();
      const cleanPhone = phone.trim();
      const cleanAddress = address.trim();

      let data;
      if (mode === "admin-login") {
        data = await apiRequest("/api/auth/admin/login", {
          method: "POST",
          body: JSON.stringify({ username: cleanUsername, password }),
        });
      } else if (mode === "customer-register") {
        data = await apiRequest("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            username: cleanUsername,
            email: cleanEmail,
            full_name: cleanFullName,
            password,
            phone: cleanPhone,
            address: cleanAddress,
          }),
        });
      } else {
        data = await apiRequest("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ username: cleanUsername, password }),
        });
      }
      setStoredToken(data.token);
      onSuccess(data.user);
    } catch (err) {
      setError(err.message || "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Grovia sign in">
      <div className="modal-card auth-card">
        <div className="modal-head">
          <div>
            <span className="eyebrow">
              <span className="spark">✦</span>{" "}
              {mode === "admin-login" ? "ADMIN PORTAL" : "GROVIA KIOSK ACCOUNT"}
            </span>
            <h2>
              {mode === "admin-login"
                ? "Administrator Login"
                : mode === "customer-register"
                ? "Create Customer Account"
                : "Sign in to Grovia"}
            </h2>
          </div>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              ✕
            </button>
          )}
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            className={`tab-pill ${mode === "customer-login" ? "active" : ""}`}
            onClick={() => { setMode("customer-login"); setError(""); }}
          >
            Customer Login
          </button>
          <button
            type="button"
            className={`tab-pill ${mode === "customer-register" ? "active" : ""}`}
            onClick={() => { setMode("customer-register"); setError(""); }}
          >
            Register
          </button>
          <button
            type="button"
            className={`tab-pill ${mode === "admin-login" ? "active" : ""}`}
            onClick={() => { setMode("admin-login"); setError(""); }}
          >
            Admin Login
          </button>
        </div>

        {error && <div className="alert-box alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="form-stack">
          <label className="field">
            <span>{mode === "customer-register" ? "Username" : "Username or Email"}</span>
            <input
              className="grovia-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={mode === "customer-register" ? 3 : 1}
              maxLength={mode === "customer-register" ? 60 : 160}
              autoComplete="username"
              placeholder={mode === "admin-login" ? "admin or admin@grovia.local" : "Enter username"}
            />
          </label>

          {mode === "customer-register" && (
            <>
              <label className="field">
                <span>Full Name</span>
                <input
                  className="grovia-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  autoComplete="name"
                  placeholder="Your full name"
                />
              </label>
              <label className="field">
                <span>Email (optional)</span>
                <input
                  className="grovia-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </label>
              <div className="form-row-2">
                <label className="field">
                  <span>Phone (optional)</span>
                  <input
                    className="grovia-input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                    placeholder="+91 ..."
                  />
                </label>
                <label className="field">
                  <span>Address (optional)</span>
                  <input
                    className="grovia-input"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    autoComplete="street-address"
                    placeholder="Delivery address"
                  />
                </label>
              </div>
            </>
          )}

          <label className="field">
            <span>Password</span>
            <input
              className="grovia-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === "customer-register" ? 6 : 1}
              autoComplete={mode === "customer-register" ? "new-password" : "current-password"}
              placeholder="Enter password"
            />
          </label>

          <button type="submit" className="btn-primary" disabled={busy}>
            {busy
              ? "Please wait..."
              : mode === "admin-login"
              ? "Sign in to Admin Dashboard"
              : mode === "customer-register"
              ? "Create Account"
              : "Sign In"}
          </button>
        </form>

        <p className="auth-hint">
          {mode === "admin-login"
            ? "Protected server-side verification with bcrypt hashing & JWT session."
            : "Sign in to save your chat history, shopping lists, cart, orders, and pantry in Neon PostgreSQL."}
        </p>
      </div>
    </div>
  );
}
