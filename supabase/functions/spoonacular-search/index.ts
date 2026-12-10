// Supabase Edge Function: searches Spoonacular grocery products and restaurant menu items and
// returns foods in the shape search.html expects. Secret required: SPOONACULAR_API_KEY (see README).
const API = "https://api.spoonacular.com";
// Each detail lookup costs quota points on the free plan, so keep these small.
const PRODUCT_LIMIT = 3;
const MENU_LIMIT = 3;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const get = (path: string) =>
  fetch(`${API}${path}`, { headers: { "x-api-key": Deno.env.get("SPOONACULAR_API_KEY") ?? "" } });

const num = (value: unknown) => (value == null || value === "" || Number.isNaN(Number(value)) ? null : Number(value));
const round1 = (value: number | null) => Number((value ?? 0).toFixed(1));

// deno-lint-ignore no-explicit-any
function nutrient(nutrition: any, name: string): number | null {
  // deno-lint-ignore no-explicit-any
  const found = (nutrition?.nutrients ?? []).find((n: any) => String(n.name).toLowerCase() === name);
  return found ? num(found.amount) : null;
}

// deno-lint-ignore no-explicit-any
function toFood(item: any, id: string, brand: string, image: string) {
  const n = item.nutrition;
  const size = num(item.servings?.size);
  const unit = String(item.servings?.unit ?? "").trim();
  const sugar = nutrient(n, "sugar");
  const title = String(item.title ?? "");
  return {
    id,
    source: "Online",
    provider: "Spoonacular",
    category: brand || "Spoonacular",
    item_name: brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${title} (${brand})` : title,
    calories: Math.round(nutrient(n, "calories") ?? 0),
    protein_g: round1(nutrient(n, "protein")),
    carbs_g: round1(nutrient(n, "carbohydrates")),
    fat_g: round1(nutrient(n, "fat")),
    sugar_g: sugar === null ? null : Number(sugar.toFixed(1)),
    fiber_g: round1(nutrient(n, "fiber")),
    sodium_mg: Math.round(nutrient(n, "sodium") ?? 0),
    serving_measure: size && unit ? `${size} ${unit}` : "1 serving",
    // Only grams are safe to treat as a weight; other units stay unknown.
    weight_g: size && size > 0 && unit.toLowerCase() === "g" ? size : null,
    image_url: image,
    source_url: "https://spoonacular.com/food-api",
  };
}

async function productDetail(item: { id: number; image?: string }) {
  const res = await get(`/food/products/${item.id}`);
  if (!res.ok) return null;
  const food = await res.json();
  if (!food.nutrition) return null;
  return toFood(food, `spoon-product-${item.id}`, food.brand ?? "", item.image ?? food.image ?? "");
}

async function menuDetail(item: { id: number; restaurantChain?: string; image?: string }) {
  const res = await get(`/food/menuItems/${item.id}`);
  if (!res.ok) return null;
  const food = await res.json();
  if (!food.nutrition) return null;
  return toFood(food, `spoon-menu-${item.id}`, food.restaurantChain ?? item.restaurantChain ?? "", item.image ?? food.image ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!Deno.env.get("SPOONACULAR_API_KEY")) return json({ error: "Spoonacular key is not configured" }, 500);

  let query = "";
  try {
    query = String((await req.json()).query ?? "").trim().slice(0, 100);
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  if (query.length < 2) return json({ foods: [] });

  const q = encodeURIComponent(query);
  const [products, menus] = await Promise.all([
    get(`/food/products/search?query=${q}&number=${PRODUCT_LIMIT}`),
    get(`/food/menuItems/search?query=${q}&number=${MENU_LIMIT}`),
  ]);
  if (!products.ok && !menus.ok) {
    return json({ error: `Spoonacular HTTP ${products.status}${products.status === 402 ? " (daily quota reached)" : ""}` }, 502);
  }
  const productItems = products.ok ? (await products.json()).products ?? [] : [];
  const menuItems = menus.ok ? (await menus.json()).menuItems ?? [] : [];

  const lookups = [
    ...menuItems.slice(0, MENU_LIMIT).map(menuDetail),
    ...productItems.slice(0, PRODUCT_LIMIT).map(productDetail),
  ];
  const results = await Promise.all(lookups.map((p) => p.catch(() => null)));
  return json({ foods: results.filter(Boolean) });
});
