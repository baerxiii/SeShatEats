const test = require("node:test");
const assert = require("node:assert/strict");
const { parseCsvRows, parseMenuCsv, toCsv } = require("../js/menu-importer.js");

test("parses quoted commas, escaped quotes, and embedded newlines", () => {
  assert.deepEqual(parseCsvRows('item_name,category\n"Soup, ""special""","Lunch\nMenu"'), [
    ["item_name", "category"],
    ['Soup, "special"', "Lunch\nMenu"]
  ]);
});

test("normalizes menu rows and applies restaurant and active defaults", () => {
  const result = parseMenuCsv(
    "Name,Kcal,Protein,Carbohydrates,Fat,Serving\nGarden bowl,420,18,52,14,1 bowl",
    { restaurant: "Green Garden", active: true }
  );
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.rows[0], {
    restaurant: "Green Garden",
    category: "",
    item_name: "Garden bowl",
    calories: 420,
    protein_g: 18,
    carbs_g: 52,
    fat_g: 14,
    serving_size: "1 bowl",
    source_url: "",
    active: true
  });
});

test("rejects incomplete, negative, and duplicate rows", () => {
  const result = parseMenuCsv(
    "item_name,calories,protein_g,carbs_g,fat_g\nBowl,420,18,52,14\nBowl,-2,18,52,14",
    { restaurant: "Green Garden" }
  );
  assert.equal(result.rows.length, 1);
  assert.match(result.errors.join(" "), /calories must be a non-negative number/);
  assert.match(result.errors.join(" "), /duplicate restaurant\/item_name/);
});

test("exports escaped cells using the restaurant_foods column names", () => {
  const { rows } = parseMenuCsv(
    'item_name,calories,protein_g,carbs_g,fat_g,category\n"Soup, special",200,8,24,6,"Lunch, soups"',
    { restaurant: "Green Garden" }
  );
  const csv = toCsv(rows);
  assert.match(csv, /^restaurant,category,item_name,calories,protein_g,carbs_g,fat_g,serving_size,source_url,active\r\n/);
  assert.match(csv, /"Lunch, soups","Soup, special",200/);
});
