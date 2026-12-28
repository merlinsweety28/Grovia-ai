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
import { isAiConfigured } from "./services/aiService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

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
            aiModel: isAiConfigured() ? (process.env.AI_MODEL || "gpt-4o-mini") : null,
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

// Global error handler (never leaks stack traces or DB secrets)
app.use((err, req, res, _next) => {
    console.error("Unhandled API error:", err?.message || err);
    res.status(500).json({
        success: false,
        message: "Internal server error",
    });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Grovia backend running on port ${PORT}`);
    console.log(`AI Provider configured: ${isAiConfigured() ? `YES (${process.env.AI_MODEL || "gpt-4o-mini"})` : "NO (add AI_API_KEY in backend/.env)"}`);
});
