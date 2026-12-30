import jwt from "jsonwebtoken";
import crypto from "node:crypto";

// Uses JWT_SECRET from backend/.env; generates a random ephemeral secret only if missing
// (with a console warning so production deploys set JWT_SECRET explicitly).
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
if (!process.env.JWT_SECRET) {
    console.warn("WARNING: JWT_SECRET is not set in backend/.env. Using an ephemeral session secret for this process.");
}

function getSecret() {
    return process.env.JWT_SECRET || EPHEMERAL_SECRET;
}

export function signToken(user, options = {}) {
    const expiresIn =
        options.rememberMe === false
            ? "12h"
            : options.rememberMe === true
            ? "30d"
            : "7d";
    return jwt.sign(
        {
            sub: user.id,
            username: user.username,
            role: user.role,
        },
        getSecret(),
        { expiresIn }
    );
}

export function verifyToken(token) {
    return jwt.verify(token, getSecret());
}

export function extractToken(req) {
    const header = req.headers.authorization || "";
    if (header.startsWith("Bearer ")) {
        return header.slice(7).trim();
    }
    return null;
}

export function requireAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
        return res.status(401).json({ success: false, message: "Authentication required" });
    }
    try {
        const payload = verifyToken(token);
        req.user = {
            id: Number(payload.sub),
            username: payload.username,
            role: payload.role,
        };
        return next();
    } catch {
        return res.status(401).json({ success: false, message: "Invalid or expired session token" });
    }
}

export function optionalAuth(req, res, next) {
    const token = extractToken(req);
    if (!token) {
        req.user = null;
        return next();
    }
    try {
        const payload = verifyToken(token);
        req.user = {
            id: Number(payload.sub),
            username: payload.username,
            role: payload.role,
        };
    } catch {
        req.user = null;
    }
    return next();
}

export function requireAdmin(req, res, next) {
    return requireAuth(req, res, () => {
        if (req.user?.role !== "admin") {
            return res.status(403).json({ success: false, message: "Administrator access required" });
        }
        return next();
    });
}
