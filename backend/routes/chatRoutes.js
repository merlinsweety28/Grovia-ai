import express from "express";
import { rateLimit } from "express-rate-limit";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import {
    buildUnconfiguredResponse,
    isAiConfigured,
    runAgentTurn,
} from "../services/aiService.js";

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
    const search = String(req.query?.search || "").trim().slice(0, 200);
    try {
        const result = await pool.query(
            `SELECT c.id, c.title, c.created_at, c.updated_at,
                    c.state,
                    (SELECT COUNT(*)::int FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count
             FROM conversations c
             WHERE c.user_id = $1 AND ($2 = '' OR c.title ILIKE '%' || $2 || '%' OR EXISTS (
                 SELECT 1 FROM chat_messages sm WHERE sm.conversation_id = c.id AND sm.content ILIKE '%' || $2 || '%'
             ))
             ORDER BY (COALESCE(c.state->'workspace'->>'pinned', 'false') = 'true') DESC, c.updated_at DESC
             LIMIT 100`,
            [req.user.id, search]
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
    const title = req.body?.title === undefined ? null : String(req.body.title || "").trim().slice(0, 200);
    const workspace = req.body?.workspace;
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Invalid conversation ID" });
    if (title !== null && !title) return res.status(400).json({ success: false, message: "Conversation title is required" });
    if (title === null && (!workspace || typeof workspace !== "object" || Array.isArray(workspace))) {
        return res.status(400).json({ success: false, message: "A title or workspace update is required" });
    }
    try {
        const result = await pool.query(
            `UPDATE conversations
             SET title = COALESCE($1, title),
                 state = CASE WHEN $2::jsonb IS NULL THEN state ELSE jsonb_set(COALESCE(state, '{}'::jsonb), '{workspace}', COALESCE(state->'workspace', '{}'::jsonb) || $2::jsonb, TRUE) END,
                 updated_at = NOW()
             WHERE id = $3 AND user_id = $4 RETURNING *`,
            [title, workspace ? JSON.stringify(workspace) : null, id, req.user.id]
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
    const streamController = new AbortController();
    res.on("close", () => {
        if (!res.writableEnded) streamController.abort();
    });

    const sendEvent = (event, data) => {
        if (streamController.signal.aborted || res.writableEnded) return;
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

        const historyRes = await pool.query(
            `SELECT sender, content FROM (
                 SELECT sender, content, created_at, id FROM chat_messages
                 WHERE conversation_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20
             ) recent_messages ORDER BY created_at ASC, id ASC`,
            [convId]
        );

        let fullText = "";
        let aiConfigured = isAiConfigured();
        let recommendedProducts = [];
        let updatedState = convRes.rows[0].state || {};

        try {
            const agentResult = await runAgentTurn({
                userId: req.user.id,
                conversationId: convId,
                history: historyRes.rows,
                state: updatedState,
                message: content,
                onStatus: (stage) => sendEvent("status", { stage }),
                onChunk: (delta) => sendEvent("delta", { text: delta }),
                signal: streamController.signal,
            });

            fullText = agentResult.text;
            recommendedProducts = agentResult.recommendedProducts || [];
            updatedState = agentResult.state || updatedState;
            aiConfigured = agentResult.aiConfigured;

            if (agentResult.touchedCart) {
                sendEvent("cart", { cart: agentResult.touchedCart });
            }
            if (recommendedProducts.length > 0) {
                sendEvent("products", { products: recommendedProducts });
            }
        } catch (aiErr) {
            if (streamController.signal.aborted) return;
            console.error("AI agent error:", aiErr.message);
            const fallback = await buildUnconfiguredResponse(content);
            fullText = `> Note: The AI provider encountered a temporary error (\`${aiErr.message}\`). Showing live database results instead.\n\n${fallback}`;
            sendEvent("delta", { text: fullText });
            aiConfigured = false;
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
        await pool.query(
            "UPDATE conversations SET state = $1::jsonb, updated_at = NOW() WHERE id = $2",
            [JSON.stringify(updatedState), convId]
        );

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
        const agentResult = await runAgentTurn({
            userId: null,
            conversationId: null,
            history: [],
            state: {},
            message: content,
        });
        return res.json({
            success: true,
            answer: agentResult.text,
            products: agentResult.recommendedProducts || [],
            aiConfigured: agentResult.aiConfigured,
        });
    } catch (error) {
        console.error("Guest chat error:", error.message);
        return res.status(500).json({ success: false, message: "Unable to search the live grocery catalog." });
    }
});

export default router;
