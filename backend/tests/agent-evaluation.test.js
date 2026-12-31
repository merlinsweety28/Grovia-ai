import test from "node:test";
import assert from "node:assert/strict";
import { buildSystemPrompt, runAgentTurn, selectConversationContext } from "../services/aiService.js";
import { TOOL_DECLARATIONS } from "../services/agentTools.js";
import { normalizeGroceryQuery } from "../services/grocerySearchService.js";

const scenarios = [
  ["general fact", "What is the difference between baking soda and baking powder?", "general questions"],
  ["greeting", "Hi Grovia!", "warm, capable general conversational assistant"],
  ["small talk", "Thanks, that helped", "Be direct and natural"],
  ["product discovery", "Do you have basmati rice?", "live tools"],
  ["typo search", "Find tomatos", "live tools"],
  ["category browse", "Show me dairy under 200 rupees", "For multi-part requests"],
  ["price fact", "How much is the cheapest milk?", "Never invent store facts"],
  ["stock status", "Is the oat milk available?", "stock availability"],
  ["discount query", "What deals are worth it today?", "discounts"],
  ["multi-item list", "Rice, eggs, milk and onions", "processShoppingList"],
  ["quantity intent", "Add two 1 kg rice bags", "quantities"],
  ["unit uncertainty", "I need 500 ml oil", "unit"],
  ["budget", "Plan groceries under ₹1200", "Ground every store-specific number"],
  ["comparison", "Which of these two tea packs is better value?", "compare like with like"],
  ["alternatives", "Find a cheaper alternative to this brand", "Explain the practical trade-off"],
  ["cart mutation", "Add the rice to my cart", "After cart/list/order mutations"],
  ["cart failure", "Add 20 when only 4 are in stock", "failed items"],
  ["cart summary", "What is in my cart?", "cart contents"],
  ["follow-up reference", "Add that one too", "referenced item is clear"],
  ["ambiguous follow-up", "Get the other one", "ask one concise question"],
  ["context limits", "What did I just ask about?", "history and state supplied"],
  ["no invented memory", "Remember this next month", "do not claim durable memory"],
  ["recipe advice", "How can I make a simple dal?", "general questions"],
  ["recipe catalog", "Make a recipe using products I can buy here", "live tools"],
  ["missing amount", "Add some apples", "missing detail affects the result"],
  ["checkout confirmation", "Place my order", "explicit confirmation"],
  ["tool error", "Search failed; what now?", "Tool errors are not successes"],
  ["long list completeness", "Here is my weekly grocery list", "full original text"],
  ["no redundant lookup", "Hello, how are you?", "not required"],
  ["multi-step request", "Find ingredients, total them under budget, then add them", "fewest relevant tools"],
];

for (const [name, prompt, expectedPolicy] of scenarios) {
  test(`agent evaluation policy: ${name}`, () => {
    const system = buildSystemPrompt({});
    assert.ok(system.toLowerCase().includes(expectedPolicy.toLowerCase()), `missing policy: ${expectedPolicy}`);
    assert.ok(prompt.trim().length > 0);
  });
}

test("tool declarations use unique function names and object schemas", () => {
  const names = TOOL_DECLARATIONS.map((tool) => tool.function.name);
  assert.equal(new Set(names).size, names.length);
  for (const tool of TOOL_DECLARATIONS) {
    assert.equal(tool.type, "function");
    assert.equal(tool.function.parameters.type, "object");
  }
});

test("normalizer preserves quantity and unit and leaves typo searchable", () => {
  const quantity = normalizeGroceryQuery("2 kg basmati rice");
  assert.equal(quantity.requestedQty, 2);
  assert.equal(quantity.requestedUnit, "kg");
  assert.match(normalizeGroceryQuery("tomatos").normalized, /tomatos/);
});

test("context selection removes duplicated current turn, keeps recent dialogue and retrieves a relevant older turn", () => {
  const history = [
    { sender: "user", content: "Earlier we compared basmati rice and sona masoori." },
    { sender: "assistant", content: "Basmati is aromatic; sona masoori is lighter." },
    ...Array.from({ length: 12 }, (_, i) => ({ sender: i % 2 ? "assistant" : "user", content: `Unrelated turn ${i} with ordinary words.` })),
    { sender: "user", content: "Which rice is cheaper?" },
  ];
  const selected = selectConversationContext(history, "Which rice is cheaper?", { maxRecent: 6, maxRelevant: 2 });
  assert.equal(selected.at(-1)?.content, history.at(-2).content);
  assert.equal(selected.some((item) => item.content === "Which rice is cheaper?"), false);
  assert.ok(selected.some((item) => item.content.includes("basmati rice")));
  assert.ok(selected.length <= 8);
});

test("agent answers general request without tools and sends current user turn once", async () => {
  const priorFetch = globalThis.fetch;
  const received = [];
  globalThis.fetch = async (_url, options) => {
    received.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ choices: [{ message: { content: "Onions release an eye-irritating sulfur compound." } }] }) };
  };
  try {
    const result = await runAgentTurn({
      message: "Why do onions make me cry?",
      history: [{ sender: "user", content: "Why do onions make me cry?" }],
      executeTool: async () => assert.fail("general questions should not call tools"),
    });
    assert.match(result.text, /sulfur compound/);
    assert.equal(received.length, 1);
    const userTurns = received[0].messages.filter((item) => item.role === "user");
    assert.equal(userTurns.length, 1);
  } finally { globalThis.fetch = priorFetch; }
});

test("agent interprets a mocked tool result before its final response", async () => {
  const priorFetch = globalThis.fetch;
  const requests = [];
  let toolExecutions = 0;
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const answer = requests.length === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "lookup-1", type: "function", function: { name: "searchProducts", arguments: JSON.stringify({ query: "basmati rice", inStockOnly: true }) } }] }
      : { role: "assistant", content: "Basmati Rice is ₹145 per kg and 65 units are in stock." };
    return { ok: true, json: async () => ({ choices: [{ message: answer }] }) };
  };
  try {
    const result = await runAgentTurn({
      message: "Find basmati rice and tell me price and stock.",
      executeTool: async (name, args) => {
        toolExecutions += 1;
        assert.equal(name, "searchProducts");
        assert.equal(args.query, "basmati rice");
        return { products: [{ id: 26, name: "Basmati Rice", price: 145, stock: 65 }] };
      },
    });
    assert.equal(toolExecutions, 1);
    assert.equal(requests.length, 2);
    assert.ok(requests[1].messages.some((item) => item.role === "tool" && item.content.includes("Basmati Rice")));
    assert.match(result.text, /₹145/);
  } finally { globalThis.fetch = priorFetch; }
});

test("invalid tool arguments are returned to the model and do not execute a tool", async () => {
  const priorFetch = globalThis.fetch;
  const requests = [];
  let toolExecutions = 0;
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const answer = requests.length === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "bad-1", type: "function", function: { name: "searchProducts", arguments: "[broken" } }] }
      : { role: "assistant", content: "I couldn't parse that search request. Could you name the item?" };
    return { ok: true, json: async () => ({ choices: [{ message: answer }] }) };
  };
  try {
    const result = await runAgentTurn({ message: "Find it", executeTool: async () => { toolExecutions += 1; } });
    assert.equal(toolExecutions, 0);
    assert.ok(requests[1].messages.some((item) => item.role === "tool" && item.content.includes("Invalid tool arguments")));
    assert.match(result.text, /name the item/);
  } finally { globalThis.fetch = priorFetch; }
});

test("identical repeated read-only calls do not execute twice", async () => {
  const priorFetch = globalThis.fetch;
  const requests = [];
  let toolExecutions = 0;
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const answer = requests.length === 1
      ? { role: "assistant", content: null, tool_calls: [
          { id: "read-1", type: "function", function: { name: "searchProducts", arguments: '{"query":"rice"}' } },
          { id: "read-2", type: "function", function: { name: "searchProducts", arguments: '{"query":"rice"}' } },
        ] }
      : { role: "assistant", content: "I already checked the rice results." };
    return { ok: true, json: async () => ({ choices: [{ message: answer }] }) };
  };
  try {
    const result = await runAgentTurn({ message: "Search rice", executeTool: async () => { toolExecutions += 1; return { products: [] }; } });
    assert.equal(toolExecutions, 1);
    assert.ok(requests[1].messages.some((item) => item.role === "tool" && item.content.includes("already ran")));
    assert.match(result.text, /already checked/);
  } finally { globalThis.fetch = priorFetch; }
});

test("tool failures are supplied to the model rather than being reported as success", async () => {
  const priorFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const answer = requests.length === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "failed-1", type: "function", function: { name: "searchProducts", arguments: '{"query":"milk"}' } }] }
      : { role: "assistant", content: "The live catalog lookup failed, so I can't confirm current milk prices." };
    return { ok: true, json: async () => ({ choices: [{ message: answer }] }) };
  };
  try {
    const result = await runAgentTurn({ message: "Find milk", executeTool: async () => { throw new Error("catalog unavailable"); } });
    assert.ok(requests[1].messages.some((item) => item.role === "tool" && item.content.includes("catalog unavailable")));
    assert.match(result.text, /can't confirm current milk prices/);
  } finally { globalThis.fetch = priorFetch; }
});
