const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup(options = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        value: "", textContent: "", innerHTML: "", options: [{}, {}], listeners: {},
        addEventListener(event, callback) { this.listeners[event] = callback; },
        replaceChildren() { this.innerHTML = ""; },
        insertAdjacentHTML(position, html) { this.innerHTML += html; },
        showModal() {}, focus() {}
      });
      return elements.get(id);
    }
  };
  const requests = [];
  const context = vm.createContext({
    document, renderAuthState() {}, getCurrentSession: async () => ({ user: { id: "user-1" } }),
    localDateKey: () => "2026-12-03", location: { search: "" }, URLSearchParams, console,
    setTimeout() {}, clearTimeout() {}, AbortController,
    fetch: options.fetch,
    supabaseClient: {
      from(table) {
        const request = { table };
        requests.push(request);
        return {
          select() { return this; }, eq() { return this; }, ilike() { return this; }, limit() { return this; },
          then(callback) { return Promise.resolve({ data: options.searchRows || [], error: null }).then(callback); },
          maybeSingle: async () => ({ data: options.existing || null, error: options.lookupError || null }),
          insert(row) {
            request.row = row;
            if (table === "food_logs") return Promise.resolve({ error: null });
            return { select() { return this; }, single: async () => ({ data: { id: 42 }, error: null }) };
          }
        };
      }
    }
  });
  const html = fs.readFileSync(path.join(__dirname, "..", "search.html"), "utf8");
  vm.runInContext(html.match(/<script>\s*([\s\S]*?)<\/script>/)[1], context);
  return { context, document, requests };
}

async function openFood(app, food) {
  app.context.food = food;
  await vm.runInContext("currentFoodsMap.set('food', food); openAddDialog('food')", app.context);
}

async function submit(app, amount, unit) {
  app.document.getElementById("servings").value = String(amount);
  app.document.getElementById("amountUnit").value = unit;
  await app.document.getElementById("addFoodForm").listeners.submit({ preventDefault() {} });
}

const toast = { source: "Canada", id: 1, item_name: "Toast", weight_g: 100, calories: 250 };

test("logs 60 grams and arbitrary fractional servings", async () => {
  const app = setup();
  await openFood(app, toast);
  assert.match(app.document.getElementById("amountHelp").textContent, /1 serving = 100 g/);
  await submit(app, 60, "grams");
  assert.equal(app.requests[0].row.servings, 0.6);
  assert.match(app.document.getElementById("dialogStatus").textContent, /60 g/);
  await submit(app, 0.13, "servings");
  assert.equal(app.requests[1].row.servings, 0.13);
});

test("converts grams using the selected food's actual serving weight", async () => {
  const app = setup();
  await openFood(app, { ...toast, weight_g: 30 });
  await submit(app, 60, "grams");
  assert.equal(app.requests[0].row.servings, 2);
});

test("disables grams for restaurants and foods with unknown serving weights", async () => {
  for (const food of [{ ...toast, weight_g: null }, { ...toast, source: "Restaurant", weight_g: 100 }]) {
    const app = setup();
    await openFood(app, food);
    assert.equal(app.document.getElementById("amountUnit").options[1].disabled, true);
    await submit(app, 60, "grams");
    assert.equal(app.requests.length, 0);
    assert.match(app.document.getElementById("dialogStatus").textContent, /no known serving weight/);
  }
});

test("checks the saved online food's weight before converting grams", async () => {
  const food = { ...toast, source: "Online", provider: "USDA" };
  const fresh = setup();
  await openFood(fresh, food);
  await submit(fresh, 60.5, "grams");
  assert.equal(fresh.requests[1].row.weight_g, 100);
  assert.equal(fresh.requests[2].row.canada_food_id, 42);
  assert.equal(fresh.requests[2].row.servings, 0.605);

  const matching = setup({ existing: { id: 7, weight_g: 100 } });
  await openFood(matching, food);
  await submit(matching, 60, "grams");
  assert.equal(matching.requests[1].row.canada_food_id, 7);
  assert.equal(matching.requests[1].row.servings, 0.6);

  const different = setup({ existing: { id: 7, weight_g: 30 } });
  await openFood(different, food);
  await submit(different, 60, "grams");
  assert.equal(different.requests.length, 1);
  assert.match(different.document.getElementById("dialogStatus").textContent, /different or unknown serving weight/);
});

test("rejects zero and negative amounts without writing", async () => {
  const app = setup();
  await openFood(app, toast);
  for (const amount of [0, -0.5]) {
    await submit(app, amount, "servings");
    assert.match(app.document.getElementById("dialogStatus").textContent, /greater than zero/);
  }
  assert.equal(app.requests.length, 0);
});

test("reads sugar from online sources without inventing missing values", async () => {
  const app = setup({
    fetch: async url => ({
      ok: true,
      json: async () => url.includes("nal.usda.gov")
        ? { foods: [
          { fdcId: 1, description: "Coffee", foodNutrients: [{ nutrientId: 2000, value: 16 }] },
          { fdcId: 2, description: "Tea", foodNutrients: [] }
        ] }
        : { hits: [
          { code: "1", product_name: "Coffee", nutriments: { "energy-kcal_serving": 100, sugars_serving: 0 } },
          { code: "2", product_name: "Tea", nutriments: { "energy-kcal_100g": 10 } }
        ] }
    })
  });
  const usda = await vm.runInContext("searchUSDA('coffee')", app.context);
  const off = await vm.runInContext("searchOpenFoodFactsV2('coffee')", app.context);
  assert.equal(usda[0].sugar_g, 16);
  assert.equal(usda[1].sugar_g, null);
  assert.equal(off[0].sugar_g, 0);
  assert.equal(off[1].sugar_g, null);
});

test("distinguishes unavailable sugar from zero", () => {
  const app = setup();
  for (const [value, expected] of [[null, null], ["", null], [undefined, null], [-1, null], [0, 0], ["16.4", 16.4]]) {
    app.context.value = value;
    assert.equal(vm.runInContext("optionalNutrient(value)", app.context), expected);
  }
});

test("shows sugar or unavailable on local food results", async () => {
  const app = setup({ searchRows: [
    { id: 1, item_name: "Double Double", restaurant: "Tim Hortons", sugar_g: 16 },
    { id: 2, item_name: "Unsweetened", restaurant: "Tim Hortons", sugar_g: 0 },
    { id: 3, item_name: "Unknown", restaurant: "Tim Hortons", sugar_g: null }
  ] });
  app.document.getElementById("search").value = "coffee";
  app.document.getElementById("sourceFilter").value = "restaurant";
  await vm.runInContext("searchFoods(false)", app.context);
  const results = app.document.getElementById("results").innerHTML;
  assert.match(results, /Sugar<strong>16g<\/strong>/);
  assert.match(results, /Sugar<strong>0g<\/strong>/);
  assert.match(results, /Sugar<strong>Unavailable<\/strong>/);
});
