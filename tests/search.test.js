const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup(options = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          value: "", textContent: "", listeners: {},
          addEventListener(event, callback) { this.listeners[event] = callback; }
        });
      }
      return elements.get(id);
    }
  };
  const requests = [];
  const supabaseClient = {
    from(table) {
      const request = { table, filters: [] };
      requests.push(request);
      return {
        select() { return this; },
        eq(key, value) { request.filters.push([key, value]); return this; },
        limit() { return this; },
        maybeSingle: async () => ({ data: options.existing || null, error: options.lookupError || null }),
        insert(row) {
          request.row = row;
          if (table === "food_logs") return Promise.resolve({ error: options.logError || null });
          return {
            select() { return this; },
            single: async () => ({ data: options.insertError ? null : { id: 42 }, error: options.insertError || null })
          };
        }
      };
    }
  };
  const context = vm.createContext({
    document, supabaseClient, renderAuthState() {}, getCurrentSession: async () => ({ user: { id: "user-1" } }),
    localDateKey: () => "2026-12-03", location: { search: "" }, URLSearchParams, console,
    setTimeout() {}, clearTimeout() {}
  });
  const html = fs.readFileSync(path.join(__dirname, "..", "search.html"), "utf8");
  vm.runInContext(html.match(/<script>\s*([\s\S]*?)<\/script>/)[1], context);
  document.getElementById("servings").value = "2";
  document.getElementById("dialogMealType").value = "Breakfast";
  return { context, elements, requests };
}

async function submit(app, food) {
  app.context.food = food;
  vm.runInContext("selectedFood = food", app.context);
  await app.elements.get("addFoodForm").listeners.submit({ preventDefault() {} });
}

const onlineFood = {
  source: "Online", provider: "Open Food Facts", item_name: "Eggs", category: "Eggs",
  calories: 100, protein_g: 10, carbs_g: 1, fat_g: 7, fiber_g: 0,
  sodium_mg: 100, serving_measure: "100 g", weight_g: 100
};

test("saves a new online food before logging it and reuses an existing food", async () => {
  const fresh = setup();
  await submit(fresh, onlineFood);
  assert.equal(fresh.requests[1].row.source, "Open Food Facts");
  assert.equal(fresh.requests[2].row.canada_food_id, 42);
  assert.equal(fresh.requests[2].row.user_id, "user-1");
  assert.match(fresh.elements.get("dialogStatus").textContent, /Added 2 serving/);

  const existing = setup({ existing: { id: 7 } });
  await submit(existing, onlineFood);
  assert.equal(existing.requests.length, 2);
  assert.equal(existing.requests[1].row.canada_food_id, 7);
});

test("reports catalog lookup and insert errors without logging the food", async () => {
  for (const options of [
    { lookupError: { message: "lookup denied" } },
    { insertError: { message: "insert denied", code: "42501" } }
  ]) {
    const app = setup(options);
    await submit(app, onlineFood);
    assert.match(app.elements.get("dialogStatus").textContent, /Could not add food: .* denied/);
    assert.equal(app.requests.some(request => request.table === "food_logs"), false);
    assert.equal(app.elements.get("confirmAdd").disabled, false);
  }
});

test("logs an existing Canadian food without inserting into the catalog", async () => {
  const app = setup();
  await submit(app, { source: "Canada", id: 9, item_name: "Eggs" });
  assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0].table, "food_logs");
  assert.equal(app.requests[0].row.canada_food_id, 9);
});
