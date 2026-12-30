import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pool from "./db.js";
import authRoutes from "./routes/authRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import shopRoutes from "./routes/shopRoutes.js";
import featureRoutes from "./routes/featureRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import dealRoutes from "./routes/dealRoutes.js";
import comboRoutes from "./routes/comboRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import { isAiConfigured } from "./services/aiService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

const app = express();

// Trust the first reverse proxy hop (required on Render for accurate IP rate limiting)
app.set("trust proxy", 1);

// Production-ready CORS configuration
const allowedOrigins = [
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
    process.env.FRONTEND_URL || "",
]
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

const isProduction = process.env.NODE_ENV === "production";
const localOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

app.use(
    cors({
        origin(origin, callback) {
            // Allow requests with no Origin header (health checks, curl, server-to-server)
            if (!origin) return callback(null, true);
            const normalized = origin.trim().replace(/\/$/, "");
            if (allowedOrigins.includes(normalized)) return callback(null, true);
            if (!isProduction && localOriginPattern.test(normalized)) return callback(null, true);
            if (allowedOrigins.length === 0) return callback(null, true);
            const err = new Error("Origin not allowed by CORS");
            err.status = 403;
            return callback(err);
        },
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
    })
);
app.use(
    express.json({
        limit: "2mb",
        verify: (req, _res, buf) => {
            if (req.originalUrl && req.originalUrl.startsWith("/api/payments/webhook")) {
                req.rawBody = buf.toString("utf8");
            }
        },
    })
);

// Home & health check
app.get("/", (req, res) => {
    res.send("Grovia Backend is Running!");
});

app.get("/api/health", async (req, res) => {
    try {
        const result = await pool.query("SELECT NOW()");
        res.json({
            success: true,
            message: "Grovia connected to Neon successfully!",
            databaseTime: result.rows[0].now,
            aiConfigured: isAiConfigured(),
            aiModel: isAiConfigured() ? (process.env.AI_MODEL || "gemini-3.5-flash-lite") : null,
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({
            success: false,
            message: "Database connection failed",
        });
    }
});

// Mount API routers
app.use("/api/auth", authRoutes);
app.use("/api", productRoutes);
app.use("/api", shopRoutes);
app.use("/api", featureRoutes);
app.use("/api", chatRoutes);
app.use("/api", dealRoutes);
app.use("/api", comboRoutes);
app.use("/api", paymentRoutes);

// Global error handler (never leaks stack traces or DB secrets)
app.use((err, req, res, _next) => {
    if (err?.status === 403 && err?.message === "Origin not allowed by CORS") {
        return res.status(403).json({
            success: false,
            message: "CORS origin not allowed",
        });
    }
    console.error("Unhandled API error:", err?.message || err);
    res.status(500).json({
        success: false,
        message: "Internal server error",
    });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Grovia backend running on port ${PORT}`);
    console.log(`AI Provider configured: ${isAiConfigured() ? `YES (${process.env.AI_MODEL || "gemini-3.5-flash-lite"})` : "NO (set AI_API_KEY in environment)"}`);
    if (isProduction && allowedOrigins.length === 0) {
        console.warn("WARNING: ALLOWED_ORIGINS is not set in production. Set ALLOWED_ORIGINS to your Vercel frontend URL to restrict CORS.");
    }
});
