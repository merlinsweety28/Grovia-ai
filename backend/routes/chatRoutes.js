import express from "express";
import { rateLimit } from "express-rate-limit";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import {
    buildUnconfiguredResponse,
    isAiConfigured,
    retrieveDatabaseContext,
    streamAiCompletion,
} from "../services/aiService.js";
import { handleAiCartOrComboIntent } from "../services/aiCartService.js";

const router = express.Router();

const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Rate limit exceeded for AI chat. Please wait a moment." },
});

// List authenticated user's conversations sorted by latest activity
router.get("/chats", requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT c.id, c.title, c.created_at, c.updated_at,
                    (SELECT COUNT(*)::int FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count
             FROM conversations c
             WHERE c.user_id = $1
             ORDER BY c.updated_at DESC
             LIMIT 100`,
            [req.user.id]
        );
        return res.json({ success: true, conversations: result.rows });
    } catch (error) {
        console.error("List chats error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load chat history" });
    }
});

// Create a new conversation
router.post("/chats", requireAuth, async (req, res) => {
    try {
        const title = String(req.body?.title || "New chat").trim().slice(0, 200) || "New chat";
        const result = await pool.query(
            "INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING *",
            [req.user.id, title]
        );
        return res.status(201).json({ success: true, conversation: result.rows[0] });
    } catch (error) {
        console.error("Create chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to create conversation" });
    }
});

// Load a conversation and its messages (strict ownership)
router.get("/chats/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    try {
        const convRes = await pool.query(
            "SELECT * FROM conversations WHERE id = $1 AND user_id = $2",
            [id, req.user.id]
        );
        if (convRes.rows.length === 0) {
            return res.status(404).json({ success: false, message: "Conversation not found" });
        }
        const msgRes = await pool.query(
            "SELECT id, conversation_id, sender, content, metadata, feedback, created_at FROM chat_messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC",
            [id]
        );
        return res.json({ success: true, conversation: convRes.rows[0], messages: msgRes.rows });
    } catch (error) {
        console.error("Load chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to load conversation" });
    }
});

// Rename a conversation
router.patch("/chats/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const title = String(req.body?.title || "").trim().slice(0, 200);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    if (!title) return res.status(400).json({ success: false, message: "Conversation title is required" });
    try {
        const result = await pool.query(
            "UPDATE conversations SET title = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3 RETURNING *",
            [title, id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Conversation not found" });
        return res.json({ success: true, conversation: result.rows[0] });
    } catch (error) {
        console.error("Rename chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to rename conversation" });
    }
});

// Delete a conversation (cascades its messages)
router.delete("/chats/:id", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    try {
        const result = await pool.query(
            "DELETE FROM conversations WHERE id = $1 AND user_id = $2 RETURNING id",
            [id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Conversation not found" });
        return res.json({ success: true });
    } catch (error) {
        console.error("Delete chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to delete conversation" });
    }
});

// Send a message & stream database-aware AI response over Server-Sent Events (SSE)
router.post("/chats/:id/messages", requireAuth, aiLimiter, async (req, res) => {
    const convId = parseInt(req.params.id, 10);
    const content = String(req.body?.content || "").trim();
    const regenerate = Boolean(req.body?.regenerate);

    if (!Number.isInteger(convId) || convId <= 0) {
        return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    }
    if (!content) {
        return res.status(400).json({ success: false, message: "Message content is required" });
    }

    // Verify ownership before starting stream
    const convRes = await pool.query(
        "SELECT * FROM conversations WHERE id = $1 AND user_id = $2",
        [convId, req.user.id]
    );
    if (convRes.rows.length === 0) {
        return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    // Setup SSE headers
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const sendEvent = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
        // Save user message (unless regenerating the last assistant reply)
        if (!regenerate) {
            await pool.query(
                "INSERT INTO chat_messages (conversation_id, sender, content) VALUES ($1, 'user', $2)",
                [convId, content]
            );
            // Auto-title conversation on first message
            if (convRes.rows[0].title === "New chat") {
                const autoTitle = content.length > 52 ? `${content.slice(0, 49)}...` : content;
                await pool.query("UPDATE conversations SET title = $1, updated_at = NOW() WHERE id = $2", [autoTitle, convId]);
                sendEvent("title", { title: autoTitle });
            } else {
                await pool.query("UPDATE conversations SET updated_at = NOW() WHERE id = $1", [convId]);
            }
        }

        sendEvent("status", { stage: "Understanding your request..." });

        // Handle natural-language shopping cart and Smart Cooking Combo operations directly in Neon
        const directIntent = await handleAiCartOrComboIntent(req.user.id, content);
        if (directIntent && directIntent.handled) {
            if (directIntent.cart) {
                sendEvent("cart", { cart: directIntent.cart });
            }
            if (Array.isArray(directIntent.products) && directIntent.products.length > 0) {
                sendEvent("products", { products: directIntent.products });
            }
            sendEvent("delta", { text: directIntent.text });
            const savedRes = await pool.query(
                `INSERT INTO chat_messages (conversation_id, sender, content, metadata)
                 VALUES ($1, 'assistant', $2, $3::jsonb)
                 RETURNING id, conversation_id, sender, content, metadata, feedback, created_at`,
                [
                    convId,
                    directIntent.text,
                    JSON.stringify({ products: directIntent.products || [], aiConfigured: true, action: "cart_or_combo" }),
                ]
            );
            await pool.query("UPDATE conversations SET updated_at = NOW() WHERE id = $1", [convId]);
            sendEvent("done", { message: savedRes.rows[0], aiConfigured: true });
            res.end();
            return;
        }

        const historyRes = await pool.query(
            "SELECT sender, content FROM chat_messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC LIMIT 20",
            [convId]
        );

        sendEvent("status", { stage: "Checking grocery products in Neon database..." });
        const dbResult = await retrieveDatabaseContext(content);

        if (dbResult.context.wantsDeals && !dbResult.context.wantsBasket) {
            sendEvent("status", { stage: "Checking live deals & discounts in Neon..." });
        } else if (dbResult.context.exactPrice !== null) {
            sendEvent("status", { stage: `Finding products priced at ₹${dbResult.context.exactPrice.toFixed(2)}...` });
        } else if (dbResult.context.maxPrice !== null) {
            sendEvent("status", { stage: `Finding products under ₹${dbResult.context.maxPrice}...` });
        } else {
            sendEvent("status", { stage: "Comparing available options..." });
        }

        const recommendedProducts = dbResult.products.slice(0, 6);
        sendEvent("products", { products: recommendedProducts });

        let fullText = "";
        let aiConfigured = isAiConfigured();

        if (aiConfigured) {
            sendEvent("status", { stage: "Preparing your recommendations..." });
            try {
                fullText = await streamAiCompletion({
                    history: historyRes.rows,
                    dbResult,
                    onChunk: (delta) => {
                        sendEvent("delta", { text: delta });
                    },
                });
            } catch (aiErr) {
                console.error("AI provider error:", aiErr.message);
                fullText = `> Note: The configured AI provider returned an error (\`${aiErr.message}\`). Showing live database results instead.\n\n` + buildUnconfiguredResponse(dbResult);
                sendEvent("delta", { text: fullText });
                aiConfigured = false;
            }
        } else {
            sendEvent("status", { stage: "Preparing live database summary..." });
            fullText = buildUnconfiguredResponse(dbResult);
            sendEvent("delta", { text: fullText });
        }

        const savedRes = await pool.query(
            `INSERT INTO chat_messages (conversation_id, sender, content, metadata)
             VALUES ($1, 'assistant', $2, $3::jsonb)
             RETURNING id, conversation_id, sender, content, metadata, feedback, created_at`,
            [
                convId,
                fullText,
                JSON.stringify({ products: recommendedProducts, aiConfigured }),
            ]
        );
        await pool.query("UPDATE conversations SET updated_at = NOW() WHERE id = $1", [convId]);

        sendEvent("done", { message: savedRes.rows[0], aiConfigured });
        res.end();
    } catch (error) {
        console.error("Chat streaming error:", error.message);
        sendEvent("error", { message: "Unable to generate response right now" });
        res.end();
    }
});

// Save feedback (+1 / -1) on an assistant message
router.patch("/messages/:id/feedback", requireAuth, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const feedback = req.body?.feedback === 1 ? 1 : req.body?.feedback === -1 ? -1 : null;
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid message ID" });
    try {
        const result = await pool.query(
            `UPDATE chat_messages m
             SET feedback = $1
             FROM conversations c
             WHERE m.conversation_id = c.id AND m.id = $2 AND c.user_id = $3
             RETURNING m.id, m.feedback`,
            [feedback, id, req.user.id]
        );
        if (result.rows.length === 0) return res.status(404).json({ success: false, message: "Message not found" });
        return res.json({ success: true, message: result.rows[0] });
    } catch (error) {
        console.error("Message feedback error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to save feedback" });
    }
});

// Stateless database-grounded AI for guests. It never creates chat records or
// exposes account/cart actions, but lets visitors ask product and recipe questions.
router.post("/guest/chat", aiLimiter, async (req, res) => {
    const content = String(req.body?.content || "").trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: "Message content is required." });
    try {
        const dbResult = await retrieveDatabaseContext(content);
        const products = dbResult.products.slice(0, 8);
        let answer = buildUnconfiguredResponse(dbResult);
        if (isAiConfigured()) {
            try { answer = await streamAiCompletion({ history: [], dbResult, onChunk: () => {} }); }
            catch (error) { console.error("Guest AI provider error:", error.message); }
        }
        return res.json({ success: true, answer, products, aiConfigured: isAiConfigured() });
    } catch (error) {
        console.error("Guest chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to search the live grocery catalog." });
    }
});

export default router;
