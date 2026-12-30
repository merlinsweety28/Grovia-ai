import { useState } from "react";
import { apiRequest, setStoredToken } from "../lib/api.js";
import { IconEye, IconEyeOff } from "./Icons.jsx";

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

export default function AuthModal({ initialMode = "customer-login", onSuccess, onClose }) {
  const [mode, setMode] = useState(initialMode); // customer-login | customer-register | admin-login
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const strength = getPasswordStrength(password);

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
      setPhoneError("Cannot paste more than 10 digits. Enter a 10-digit Indian mobile number.");
      return;
    }
    setPhone(digitsOnly.slice(0, 10));
    if (digitsOnly.length > 0 && digitsOnly.length < 10) {
      setPhoneError("Phone number must be exactly 10 digits.");
    } else {
      setPhoneError("");
    }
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

    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError("Please enter your username or email.");
      return;
    }
    if (!password || !password.trim()) {
      setError("Password cannot be empty.");
      return;
    }

    if (mode === "customer-register") {
      if (phone.length !== 10) {
        setPhoneError("Phone number must be exactly 10 digits.");
        setError("Please enter a valid 10-digit Indian mobile number.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters long.");
        return;
      }
      if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError("Password must contain at least one letter and one number.");
        return;
      }
    }

    setBusy(true);
    try {
      const cleanEmail = email.trim();
      const cleanFullName = fullName.trim();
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
            phone,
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
            onClick={() => { setMode("customer-login"); setError(""); setPhoneError(""); }}
          >
            Customer Login
          </button>
          <button
            type="button"
            className={`tab-pill ${mode === "customer-register" ? "active" : ""}`}
            onClick={() => { setMode("customer-register"); setError(""); setPhoneError(""); }}
          >
            Register
          </button>
          <button
            type="button"
            className={`tab-pill ${mode === "admin-login" ? "active" : ""}`}
            onClick={() => { setMode("admin-login"); setError(""); setPhoneError(""); }}
          >
            Admin Login
          </button>
        </div>

        {error && <div className="alert-box alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="form-stack" noValidate>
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
                <span>Email</span>
                <input
                  className="grovia-input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </label>
              <div className="form-row-2">
                <label className="field">
                  <span>Mobile Number (10 digits)</span>
                  <input
                    className={`grovia-input ${phoneError ? "input-invalid" : ""}`}
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    required
                    value={phone}
                    onChange={handlePhoneChange}
                    onKeyDown={handlePhoneKeyDown}
                    onPaste={handlePhonePaste}
                    autoComplete="tel-national"
                    placeholder="9876543210"
                    aria-invalid={Boolean(phoneError)}
                  />
                  {phoneError && <span className="field-error">{phoneError}</span>}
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
            <div className="password-input-wrap">
              <input
                className="grovia-input password-input"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "customer-register" ? 8 : 1}
                autoComplete={mode === "customer-register" ? "new-password" : "current-password"}
                placeholder={mode === "customer-register" ? "Min 8 chars, letter & number" : "Enter password"}
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              </button>
            </div>
            {mode === "customer-register" && password.length > 0 && (
              <div className="pw-strength" aria-live="polite">
                <div className="pw-strength-track">
                  <div
                    className={`pw-strength-bar ${strength.cls}`}
                    style={{ width: `${(strength.score / 4) * 100}%` }}
                  />
                </div>
                <span className={`pw-strength-label ${strength.cls}`}>{strength.label}</span>
              </div>
            )}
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
            : "Passwords are securely hashed with bcrypt and never stored in plain text."}
        </p>
      </div>
    </div>
  );
}
