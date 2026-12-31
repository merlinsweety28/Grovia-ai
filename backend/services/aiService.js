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

export function buildSystemPrompt(state = {}) {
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
        "You are Grovia, a warm, capable general conversational assistant and grocery expert. The live Neon store tools are available when they help; they are not required for greetings, general knowledge, cooking advice that does not assert catalog facts, or ordinary conversation.",
        "Be direct and natural. Match answer length to the request. Use a short answer for simple questions and clear sections or lists for multi-part shopping tasks. Do not repeat the question or narrate your reasoning.",
        "Treat conversation history as context, but do not claim durable memory beyond the history and state supplied here. Resolve references such as 'that one' only when the referenced item is clear; ask one concise question when ambiguity could change a purchase or other action.",
        "For multi-part requests, identify each requested outcome and use the fewest relevant tools. Search before comparing or adding products. Preserve quantities and units when tools support them; explicitly flag when a pack size cannot satisfy a requested unit.",
        "",
        "CORE RULES:",
        "1. Use live tools for claims about Grovia products, prices, stock, discounts, cart contents, orders, or saved lists. Never invent store facts. For general questions, answer directly without a needless catalog search.",
        "2. Do not call a tool for an incomplete request if the missing detail affects the result. Ask only for the necessary detail; otherwise state a reasonable assumption.",
        "3. Distinguish clearly between catalog presence and stock availability (stock > 0).",
        "4. For lists, use processShoppingList with the full original text. Report matched, alternative, unavailable, quantities, and estimates without implying unmatched lines were included.",
        "5. After cart/list/order mutations, inspect the returned result. Claim only the successful operations and mention failed items or validation limits. Never infer success from a tool call alone.",
        "6. For comparison, compare like with like: package size, unit price only when reliably available, current price, discount, and stock. Explain the practical trade-off, not only the cheapest sticker price.",
        "7. Never expose internal tool names or technical implementation details. Tool errors are not successes; explain the limitation plainly and offer a next step.",
        "8. For checkout, always call prepareCheckout first, show the summary, and ask for explicit confirmation before createOrder. Never claim payment succeeded without backend confirmation.",
        "9. Ground every store-specific number in tool output. Label estimates and assumptions, and do not present unavailable data as known.",
        "10. Grovia's active catalog contains only the 500 approved available products across these categories: Bakery, Beverages, Cleaning & Laundry, Dairy, Fruits, Grains, Grains, Flours & Dals, Household, Oils, Spices & Masalas, Pantry, Personal Care & Toiletries, Snacks, Vegetables. Never mention or invent unavailable products, prices, or active deals.",
        stateSummary.length > 0 ? `\nCONVERSATION MEMORY:\n${stateSummary.join("\n")}` : "",
    ]
        .filter(Boolean)
        .join("\n");
}

const CONTEXT_STOPWORDS = new Set(["about", "after", "also", "and", "are", "can", "could", "did", "does", "for", "from", "have", "how", "into", "just", "more", "need", "please", "that", "the", "this", "what", "which", "with", "you", "your"]);

function contextTerms(text) {
    return new Set(String(text || "").toLowerCase().match(/[\p{L}\p{N}₹]+/gu)?.filter((term) => term.length > 2 && !CONTEXT_STOPWORDS.has(term)) || []);
}

/** Keep recent dialogue intact, then add a small number of older turns that
 * share meaningful terms with the current request. Bound prompt history size. */
export function selectConversationContext(history = [], currentMessage = "", { maxRecent = 10, maxRelevant = 2, maxChars = 12000 } = {}) {
    const clean = history.map((item, index) => ({
        index,
        role: item.sender === "user" || item.role === "user" ? "user" : "assistant",
        content: String(item.content || "").trim(),
    })).filter((item) => item.content);
    const current = String(currentMessage || "").trim();
    if (clean.at(-1)?.role === "user" && clean.at(-1).content === current) clean.pop();
    const recent = clean.slice(-maxRecent);
    const recentStart = recent[0]?.index ?? clean.length;
    const terms = contextTerms(current);
    const relevant = clean.slice(0, recentStart).map((item) => {
        const itemTerms = contextTerms(item.content);
        const score = [...terms].reduce((sum, term) => sum + (itemTerms.has(term) ? 1 : 0), 0);
        return { ...item, score };
    }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || b.index - a.index).slice(0, maxRelevant);
    const selected = [...recent, ...relevant].sort((a, b) => a.index - b.index);
    let result = selected;
    let chars = result.reduce((sum, item) => sum + item.content.length, 0);
    while (chars > maxChars && result.length > Math.min(4, recent.length)) {
        const removable = result.findIndex((item) => item.index < recentStart);
        const removed = result.splice(removable >= 0 ? removable : 0, 1)[0];
        chars -= removed.content.length;
    }
    return result.map(({ role, content }) => ({ role, content: content.length > 3500 ? `${content.slice(0, 3500)}…` : content }));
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
    executeTool = executeToolCall,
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

    const historyForPrompt = selectConversationContext(history, message);
    const messages = [
        { role: "system", content: buildSystemPrompt(updatedState) },
        ...historyForPrompt,
        { role: "user", content: String(message || "") },
    ];

    const MAX_ROUNDS = 8;
    const MAX_TOOL_CALLS = 16;
    let executedToolCalls = 0;
    const seenReadCalls = new Set();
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
                if (executedToolCalls >= MAX_TOOL_CALLS) {
                    messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ error: "Tool-call limit reached. Summarize the verified results already available." }) });
                    continue;
                }
                const fnName = tc.function?.name;
                let fnArgs = {};
                try {
                    fnArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
                    if (!fnArgs || typeof fnArgs !== "object" || Array.isArray(fnArgs)) throw new Error("Tool arguments must be an object.");
                } catch (err) {
                    messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ error: `Invalid tool arguments: ${err.message}` }) });
                    continue;
                }

                onStatus(`Checking live store information...`);
                let toolResult;
                try {
                    const signature = `${fnName}:${JSON.stringify(fnArgs)}`;
                    const readOnlyTools = new Set(["listCategories", "searchProducts", "searchProductsByCategory", "getProductDetails", "compareProducts", "checkStock", "findDiscounts", "calculateDiscount", "processShoppingList", "getCart", "calculateCartTotal", "optimiseShoppingBudget", "suggestAlternatives", "getCustomerPreferences", "getPurchaseHistory", "getOrderStatus"]);
                    if (readOnlyTools.has(fnName) && seenReadCalls.has(signature)) {
                        toolResult = { error: "This exact read-only lookup already ran in this turn. Use its result instead of repeating it." };
                    } else {
                        if (readOnlyTools.has(fnName)) seenReadCalls.add(signature);
                        executedToolCalls += 1;
                        toolResult = await executeTool(fnName, fnArgs, toolContext);
                    }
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
