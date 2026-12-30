import express from "express";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import pool from "../db.js";
import { requireAuth, signToken } from "../middleware/auth.js";

const router = express.Router();

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many authentication attempts. Please try again later." },
});

const PHONE_REGEX = /^\d{10}$/;

function validatePhone(raw, required = false) {
    const cleaned = String(raw || "").trim();
    if (!cleaned && !required) return { value: null, error: null };
    if (!PHONE_REGEX.test(cleaned)) {
        return { value: null, error: "Phone number must be exactly 10 digits (numbers only)." };
    }
    return { value: cleaned, error: null };
}

function validatePasswordStrength(password) {
    if (!password || !password.trim()) {
        return "Password is required.";
    }
    if (password.length < 8) {
        return "Password must be at least 8 characters long.";
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        return "Password must contain at least one letter and one number.";
    }
    return null;
}

function sanitizeUser(row) {
    return {
        id: row.id,
        username: row.username,
        email: row.email,
        full_name: row.full_name,
        role: row.role,
        phone: row.phone,
        address: row.address,
        created_at: row.created_at,
    };
}

// Admin login (supports username or email, requires role = 'admin')
router.post("/admin/login", authLimiter, async (req, res) => {
    try {
        const identifier = String(req.body?.username || req.body?.email || "").trim();
        const password = String(req.body?.password || "");

        if (!identifier || !password) {
            return res.status(400).json({ success: false, message: "Username/email and password are required" });
        }

        const result = await pool.query(
            `SELECT * FROM app_users
             WHERE (LOWER(username) = LOWER($1) OR LOWER(COALESCE(email, '')) = LOWER($1))
               AND role = 'admin'
             LIMIT 1`,
            [identifier]
        );
        if (result.rows.length === 0) {
            return res.status(401).json({ success: false, message: "Invalid administrator credentials" });
        }

        const user = result.rows[0];
        const valid = user.password_hash ? await bcrypt.compare(password, user.password_hash) : false;
        if (!valid) {
            return res.status(401).json({ success: false, message: "Invalid administrator credentials" });
        }

        const rememberMe = typeof req.body?.rememberMe === "boolean" ? req.body.rememberMe : undefined;
        const token = signToken(user, { rememberMe });
        return res.json({ success: true, token, user: sanitizeUser(user) });
    } catch (error) {
        console.error("Admin login error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to complete admin login" });
    }
});

// Customer (or general) login
router.post("/login", authLimiter, async (req, res) => {
    try {
        const identifier = String(req.body?.username || req.body?.email || "").trim();
        const password = String(req.body?.password || "");

        if (!identifier || !password) {
            return res.status(400).json({ success: false, message: "Username/email and password are required" });
        }

        const result = await pool.query(
            `SELECT * FROM app_users
             WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(email, '')) = LOWER($1)
             LIMIT 1`,
            [identifier]
        );
        if (result.rows.length === 0) {
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const user = result.rows[0];
        const valid = user.password_hash ? await bcrypt.compare(password, user.password_hash) : false;
        if (!valid) {
            return res.status(401).json({ success: false, message: "Invalid credentials" });
        }

        const rememberMe = typeof req.body?.rememberMe === "boolean" ? req.body.rememberMe : undefined;
        const token = signToken(user, { rememberMe });
        return res.json({ success: true, token, user: sanitizeUser(user) });
    } catch (error) {
        console.error("Login error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to complete login" });
    }
});

// Customer registration
router.post("/register", authLimiter, async (req, res) => {
    try {
        const username = String(req.body?.username || "").trim();
        const rawEmail = String(req.body?.email || "").trim().toLowerCase();
        const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username);
        const email = rawEmail || (emailLooksValid ? username.toLowerCase() : null);
        const fullName = String(req.body?.full_name || req.body?.fullName || "").trim();
        const password = String(req.body?.password || "");
        const phoneCheck = validatePhone(req.body?.phone, true);
        if (phoneCheck.error) {
            return res.status(400).json({ success: false, message: phoneCheck.error });
        }
        const phone = phoneCheck.value;
        const address = String(req.body?.address || "").trim() || null;

        if (!username || username.length < 3 || username.length > 60) {
            return res.status(400).json({ success: false, message: "Username must be 3–60 characters" });
        }
        if (!fullName || fullName.length > 120) return res.status(400).json({ success: false, message: "Please enter your full name." });
        if (!email) return res.status(400).json({ success: false, message: "Email address is required." });
        const pwError = validatePasswordStrength(password);
        if (pwError) {
            return res.status(400).json({ success: false, message: pwError });
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Please provide a valid email address" });
        }

        if (phone) {
            const dupPhone = await pool.query("SELECT id FROM app_users WHERE phone = $1 LIMIT 1", [phone]);
            if (dupPhone.rows.length > 0) {
                return res.status(409).json({ success: false, message: "This phone number is already registered." });
            }
        }

        const hash = await bcrypt.hash(password, 12);
        const result = await pool.query(
            `INSERT INTO app_users (username, email, full_name, password_hash, role, phone, address)
             VALUES ($1, $2, $3, $4, 'customer', $5, $6)
             RETURNING *`,
            [username, email, fullName || username, hash, phone, address]
        );

        const user = result.rows[0];
        const token = signToken(user);
        return res.status(201).json({ success: true, token, user: sanitizeUser(user) });
    } catch (error) {
        if (error.code === "23505") {
            const msg = String(error.constraint || error.detail || "").toLowerCase().includes("phone")
                ? "This phone number is already registered."
                : "Username or email is already registered";
            return res.status(409).json({ success: false, message: msg });
        }
        console.error("Registration error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to create customer account" });
    }
});

// Get current authenticated user
router.get("/me", requireAuth, async (req, res) => {
    try {
        const result = await pool.query("SELECT * FROM app_users WHERE id = $1 LIMIT 1", [req.user.id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, message: "User not found" });
        }
        return res.json({ success: true, user: sanitizeUser(result.rows[0]) });
    } catch (error) {
        console.error("Auth me error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load profile" });
    }
});

// Update profile
router.patch("/profile", requireAuth, async (req, res) => {
    try {
        const fullName = req.body?.full_name !== undefined ? String(req.body.full_name).trim() : null;
        const email = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() || null : undefined;
        let phone = undefined;
        if (req.body?.phone !== undefined) {
            const phoneCheck = validatePhone(req.body.phone);
            if (phoneCheck.error) {
                return res.status(400).json({ success: false, message: phoneCheck.error });
            }
            phone = phoneCheck.value;
            if (phone) {
                const dupPhone = await pool.query(
                    "SELECT id FROM app_users WHERE phone = $1 AND id <> $2 LIMIT 1",
                    [phone, req.user.id]
                );
                if (dupPhone.rows.length > 0) {
                    return res.status(409).json({ success: false, message: "This phone number is already registered." });
                }
            }
        }
        const address = req.body?.address !== undefined ? String(req.body.address).trim() || null : undefined;

        const existingRes = await pool.query("SELECT * FROM app_users WHERE id = $1", [req.user.id]);
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "User not found" });
        }
        const cur = existingRes.rows[0];

        const result = await pool.query(
            `UPDATE app_users
             SET full_name = $1,
                 email = $2,
                 phone = $3,
                 address = $4,
                 updated_at = NOW()
             WHERE id = $5
             RETURNING *`,
            [
                fullName !== null && fullName !== "" ? fullName : cur.full_name,
                email !== undefined ? email : cur.email,
                phone !== undefined ? phone : cur.phone,
                address !== undefined ? address : cur.address,
                req.user.id,
            ]
        );
        return res.json({ success: true, user: sanitizeUser(result.rows[0]) });
    } catch (error) {
        if (error.code === "23505") {
            const msg = String(error.constraint || error.detail || "").toLowerCase().includes("phone")
                ? "This phone number is already registered."
                : "Email is already in use";
            return res.status(409).json({ success: false, message: msg });
        }
        console.error("Profile update error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to update profile" });
    }
});

export default router;
