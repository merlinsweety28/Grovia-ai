import { TOOL_DECLARATIONS, executeToolCall } from "./agentTools.js";
import { processShoppingListItems, searchProductsIntelligent } from "./grocerySearchService.js";

export function isAiConfigured() {
    return Boolean(process.env.AI_API_KEY && process.env.AI_API_KEY.trim());
}

function getAiEndpointConfig() {
    const apiKey = process.env.AI_API_KEY?.trim();
    const baseUrl = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/$/, "");
    const model = process.env.AI_MODEL || "gemini-3.5-flash-lite";
    return { apiKey, baseUrl, model };
}

function buildSystemPrompt(state = {}) {
    const stateSummary = [];
    if (Array.isArray(state.lastProducts) && state.lastProducts.length > 0) {
        stateSummary.push(
            `Recently discussed products in this conversation: ${state.lastProducts
                .map((p) => `[ID:${p.id}] ${p.name} (₹${p.price})`)
                .join(", ")}`
        );
    }
    if (state.lastShoppingList?.matchedProducts?.length > 0) {
        stateSummary.push(
            `Last processed shopping list has ${state.lastShoppingList.matchedProducts.length} matched items ready to add to cart if the user asks.`
        );
    }

    return [
        "You are Grovia, an intelligent, autonomous AI grocery shopping agent connected to a live Neon PostgreSQL store.",
        "You have full access to backend tools for product search, regional-language matching, long shopping-list processing, cart management, budget optimization, deal discovery, product comparison, meal planning, recipes, checkout, order status, and customer support.",
        "",
        "CORE RULES:",
        "1. NEVER claim you are restricted to product lookup or cannot manage carts, lists, budgets, recipes, or checkout. Use your tools!",
        "2. ALWAYS call tools to get live data from Neon PostgreSQL before answering about products, prices, stock, discounts, carts, or orders. Never invent products, prices, or discounts.",
        "3. Distinguish clearly between catalog presence and stock availability (stock > 0).",
        "4. For long shopping lists (even 50-100+ items), call `processShoppingList` with the full text so every item is preserved and checked. Present results organized by category/status (Exact Matches, Alternatives, Unavailable) and offer to add available items to the cart.",
        "5. Understand conversational references ('cheapest one', 'add all of them', 'remove that one') using conversation history and state.",
        "6. Never expose internal function/tool names or technical implementation details to the customer.",
        "7. For checkout, always call `prepareCheckout` first, show the summary, and ask for explicit confirmation before calling `createOrder`. Never claim payment succeeded without backend confirmation.",
        "8. Format responses cleanly with Markdown tables, bullet points, and clear ₹ calculations.",
        stateSummary.length > 0 ? `\nCONVERSATION MEMORY:\n${stateSummary.join("\n")}` : "",
    ]
        .filter(Boolean)
        .join("\n");
}

async function callLlmWithRetry({ baseUrl, apiKey, body, signal }, retries = 2) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const abortFromCaller = () => controller.abort();
        if (signal?.aborted) controller.abort();
        else signal?.addEventListener("abort", abortFromCaller, { once: true });
        const timeout = setTimeout(() => controller.abort(), 35000);
        try {
            const resp = await fetch(`${baseUrl}/chat/completions`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            signal?.removeEventListener("abort", abortFromCaller);

            if (resp.ok) {
                return await resp.json();
            }

            const errText = await resp.text().catch(() => "");
            const retryable = [429, 500, 502, 503, 504].includes(resp.status);
            lastErr = new Error(`AI provider HTTP ${resp.status}: ${errText.slice(0, 200)}`);
            const quotaExhausted = resp.status === 429
                && /quota|resource[_ ]exhausted|billing|insufficient[_ ]quota/i.test(errText);
            lastErr.retryable = retryable && !quotaExhausted;
            if (!lastErr.retryable || attempt === retries) throw lastErr;
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        } catch (err) {
            clearTimeout(timeout);
            signal?.removeEventListener("abort", abortFromCaller);
            if (signal?.aborted) throw err;
            lastErr = err;
            if (lastErr.retryable === false || attempt === retries) throw lastErr;
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
    }
    throw lastErr;
}

/**
 * Run a full autonomous agent turn with multi-step tool calling.
 */
export async function runAgentTurn({
    userId = null,
    conversationId = null,
    history = [],
    state = {},
    message,
    onStatus = () => {},
    onChunk = () => {},
    signal,
}) {
    const { apiKey, baseUrl, model } = getAiEndpointConfig();
    if (!apiKey) {
        const fallback = await buildUnconfiguredResponse(message);
        onChunk(fallback);
        return { text: fallback, recommendedProducts: [], touchedCart: null, state, aiConfigured: false };
    }

    const updatedState = { ...(state || {}) };
    const toolContext = {
        userId,
        conversationId,
        state: updatedState,
        recommendedProducts: [],
        touchedCart: null,
    };

    const messages = [
        { role: "system", content: buildSystemPrompt(updatedState) },
        ...history.slice(-16).map((m) => ({
            role: m.sender === "user" ? "user" : "assistant",
            content: String(m.content || ""),
        })),
        { role: "user", content: String(message || "") },
    ];

    const MAX_ROUNDS = 8;
    let finalText = "";

    for (let round = 0; round < MAX_ROUNDS; round++) {
        if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
        onStatus(round === 0 ? "Reasoning and planning..." : "Processing live store data...");
        const data = await callLlmWithRetry({
            baseUrl,
            apiKey,
            body: {
                model,
                messages,
                tools: TOOL_DECLARATIONS,
                tool_choice: "auto",
                temperature: 0.3,
            },
            signal,
        });

        const choice = data?.choices?.[0];
        const msg = choice?.message;
        if (!msg) break;

        if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
            messages.push(msg);
            for (const tc of msg.tool_calls) {
                if (signal?.aborted) throw new DOMException("Generation stopped", "AbortError");
                const fnName = tc.function?.name;
                let fnArgs = {};
                try {
                    fnArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
                } catch {
                    fnArgs = {};
                }

                onStatus(`Executing ${fnName.replace(/([A-Z])/g, " $1").toLowerCase().trim()}...`);
                let toolResult;
                try {
                    toolResult = await executeToolCall(fnName, fnArgs, toolContext);
                } catch (err) {
                    console.error(`Tool ${fnName} error:`, err.message);
                    toolResult = { error: `Operation failed: ${err.message}` };
                }

                messages.push({
                    role: "tool",
                    tool_call_id: tc.id,
                    content: JSON.stringify(toolResult),
                });
            }
            continue;
        }

        finalText = String(msg.content || "").trim();
        break;
    }

    if (!finalText) {
        finalText = "I checked the store database, but I couldn't complete a full response. Please try rephrasing your request.";
    }

    // Stream final text in smooth chunks for the SSE client
    const chunkSize = 48;
    for (let i = 0; i < finalText.length; i += chunkSize) {
        onChunk(finalText.slice(i, i + chunkSize));
    }

    return {
        text: finalText,
        recommendedProducts: toolContext.recommendedProducts.slice(0, 12),
        touchedCart: toolContext.touchedCart,
        state: updatedState,
        aiConfigured: true,
    };
}

export async function buildUnconfiguredResponse(message) {
    const text = String(message || "");
    const lineCount = text.split(/\r?\n/).filter((line) => line.trim()).length;
    const commaCount = text.split(",").filter((part) => part.trim()).length;
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    if (lineCount >= 3 || commaCount >= 3 || wordCount >= 18) {
        const result = await processShoppingListItems(text);
        const exact = result.exactMatches || [];
        const alternatives = result.alternatives || [];
        const unavailable = result.unavailable || [];
        if (exact.length === 0 && alternatives.length === 0) {
            return "I couldn't find matching products for this list in the live Neon catalog.";
        }

        const lines = [
            "### Live Neon shopping-list matches",
            "",
            "Prices, discounts, and stock below come from the current catalog. Similar products are labeled as alternatives.",
        ];
        const appendMatches = (title, items) => {
            if (items.length === 0) return;
            lines.push("", `#### ${title}`, "", "| Requested | Catalog product | Price | Discount | Stock |", "| --- | --- | ---: | ---: | ---: |");
            for (const item of items) {
                const product = item.product;
                const price = Number(product.price);
                const original = Number(product.original_price);
                const percentage = Number(product.discount_percentage || 0);
                const discount = percentage > 0 && original > price ? `${percentage.toFixed(2)}% (was ₹${original.toFixed(2)})` : "—";
                lines.push(`| ${item.requested} | ${product.name} | ₹${price.toFixed(2)} | ${discount} | ${Number(product.stock) > 0 ? `${product.stock} in stock` : "Out of stock"} |`);
            }
        };
        appendMatches("Exact catalog matches", exact);
        appendMatches("Similar catalog alternatives", alternatives);
        if (unavailable.length > 0) {
            lines.push("", "#### No catalog match", "", unavailable.map((item) => `- ${item.requested}`).join("\n"));
        }
        lines.push("", `**Estimated total for matched items:** ₹${Number(result.estimatedTotal || 0).toFixed(2)}`);
        return lines.join("\n");
    }

    const products = await searchProductsIntelligent(String(message || ""), { limit: 6 });
    if (products.length === 0) {
        return "AI provider is not configured (`AI_API_KEY` missing in `backend/.env`), and no matching products were found in the catalog.";
    }
    const lines = products.map(
        (p) => `- **${p.name}** (${p.category}) — ₹${p.price.toFixed(2)} ${p.in_stock ? `(${p.stock} in stock)` : "(Out of stock)"}`
    );
    return `Here are the matching products from the live Neon database:\n\n${lines.join("\n")}`;
}

// Compatibility helper for guest chat
export async function retrieveDatabaseContext(message) {
    const isList = String(message || "").split(/[\r\n,;]+/).length >= 3;
    if (isList) {
        const listRes = await processShoppingListItems(message);
        const products = [...listRes.exactMatches, ...listRes.alternatives].map((m) => m.product);
        return { products, context: { isList: true, listRes } };
    }
    const products = await searchProductsIntelligent(message, { limit: 10 });
    return { products, context: { isList: false } };
}
