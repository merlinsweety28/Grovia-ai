import { useState } from "react";
import { apiRequest } from "../lib/api.js";

export default function SettingsModal({ user, theme, onToggleTheme, onUserUpdate, onLogout, onOpenAuth, onClose }) {
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(String(user?.phone || "").replace(/\D/g, "").slice(0, 10));
  const [phoneError, setPhoneError] = useState("");
  const [address, setAddress] = useState(user?.address || "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const handleSave = async (e) => {
    e.preventDefault();
    setNotice("");
    setError("");
    if (phone.length > 0 && phone.length !== 10) {
      setPhoneError("Phone number must be exactly 10 digits.");
      setError("Please enter a valid 10-digit Indian mobile number.");
      return;
    }
    setSaving(true);
    try {
      const data = await apiRequest("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({ full_name: fullName, email, phone, address }),
      });
      onUserUpdate(data.user);
      setNotice("Profile saved to Neon PostgreSQL.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <span className="eyebrow"><span className="spark">✦</span> PREFERENCES</span>
            <h2>Settings</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">✕</button>
        </div>

        <div className="settings-section">
          <div className="settings-row">
            <div>
              <strong>Appearance</strong>
              <p className="muted-sm">Switch between futuristic dark mode and light mode.</p>
            </div>
            <button type="button" className="catalog-btn" onClick={onToggleTheme}>
              {theme === "dark" ? "☼ Switch to Light" : "☾ Switch to Dark"}
            </button>
          </div>
        </div>

        {user ? (
          <form onSubmit={handleSave} className="form-stack settings-section">
            <strong>Account Profile ({user.role.toUpperCase()})</strong>
            {notice && <div className="alert-box alert-ok">{notice}</div>}
            {error && <div className="alert-box alert-error">{error}</div>}
            <label className="field">
              <span>Full Name</span>
              <input className="grovia-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </label>
            <label className="field">
              <span>Email</span>
              <input className="grovia-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <div className="form-row-2">
              <label className="field">
                <span>Phone (10 digits)</span>
                <input
                  className={`grovia-input ${phoneError ? "input-invalid" : ""}`}
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{10}"
                  placeholder="9876543210"
                  value={phone}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setPhone(cleaned);
                    setPhoneError(cleaned.length > 0 && cleaned.length < 10 ? "Phone number must be exactly 10 digits." : "");
                  }}
                  onKeyDown={(e) => {
                    const ok = ["Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight", "Home", "End", "Enter"];
                    if (ok.includes(e.key) || e.ctrlKey || e.metaKey) return;
                    if (!/^\d$/.test(e.key) || phone.length >= 10) e.preventDefault();
                  }}
                  onPaste={(e) => {
                    const digits = (e.clipboardData?.getData("text") || "").replace(/\D/g, "");
                    e.preventDefault();
                    if (digits.length > 10) {
                      setPhoneError("Cannot paste more than 10 digits.");
                      return;
                    }
                    setPhone(digits);
                    setPhoneError(digits.length > 0 && digits.length < 10 ? "Phone number must be exactly 10 digits." : "");
                  }}
                />
                {phoneError && <span className="field-error">{phoneError}</span>}
              </label>
              <label className="field">
                <span>Default Address</span>
                <input className="grovia-input" value={address} onChange={(e) => setAddress(e.target.value)} />
              </label>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? "Saving..." : "Save Profile"}
              </button>
              <button type="button" className="btn-danger" onClick={onLogout}>
                Log out
              </button>
            </div>
          </form>
        ) : (
          <div className="settings-section">
            <p className="muted-sm">Sign in to manage your profile, saved chats, orders, and lists.</p>
            <div className="btn-row">
              <button type="button" className="btn-primary" onClick={() => { onClose(); onOpenAuth("customer-login"); }}>
                Customer Login
              </button>
              <button type="button" className="catalog-btn" onClick={() => { onClose(); onOpenAuth("admin-login"); }}>
                Admin Login
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
