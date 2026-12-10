// Supabase Edge Function: searches Nutritionix and returns foods in the shape search.html expects.
// Secrets required: NUTRITIONIX_APP_ID and NUTRITIONIX_APP_KEY (see README).
const API = "https://trackapi.nutritionix.com/v2";
const BRANDED_LIMIT = 5;
const COMMON_LIMIT = 3;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const headers = () => ({
  "x-app-id": Deno.env.get("NUTRITIONIX_APP_ID") ?? "",
  "x-app-key": Deno.env.get("NUTRITIONIX_APP_KEY") ?? "",
  "Content-Type": "application/json",
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const num = (value: unknown) => (value == null || value === "" || Number.isNaN(Number(value)) ? null : Number(value));
const round1 = (value: unknown) => Number((num(value) ?? 0).toFixed(1));

function titleCase(value: string) {
  return String(value ?? "").replace(/\b\w/g, (c) => c.toUpperCase());
}

// deno-lint-ignore no-explicit-any
function toFood(f: any, id: string) {
  const brand = f.brand_name || "";
  const weight = num(f.serving_weight_grams);
  const sugar = num(f.nf_sugars);
  const name = titleCase(f.food_name);
  return {
    id,
    source: "Online",
    provider: "Nutritionix",
    category: brand || "Nutritionix",
    item_name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name,
    calories: Math.round(num(f.nf_calories) ?? 0),
    protein_g: round1(f.nf_protein),
    carbs_g: round1(f.nf_total_carbohydrate),
    fat_g: round1(f.nf_total_fat),
    sugar_g: sugar === null ? null : Number(sugar.toFixed(1)),
    fiber_g: round1(f.nf_dietary_fiber),
    sodium_mg: Math.round(num(f.nf_sodium) ?? 0),
    serving_measure: `${f.serving_qty ?? 1} ${f.serving_unit ?? "serving"}`,
    weight_g: weight && weight > 0 ? weight : null,
    image_url: f.photo?.thumb ?? "",
    source_url: "https://www.nutritionix.com/",
  };
}

async function brandedDetail(item: { nix_item_id: string }) {
  const res = await fetch(`${API}/search/item?nix_item_id=${encodeURIComponent(item.nix_item_id)}`, { headers: headers() });
  if (!res.ok) return null;
  const food = (await res.json()).foods?.[0];
  return food ? toFood(food, `nix-${item.nix_item_id}`) : null;
}

async function commonDetail(item: { food_name: string }) {
  const res = await fetch(`${API}/natural/nutrients`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ query: `1 ${item.food_name}` }),
  });
  if (!res.ok) return null;
  const food = (await res.json()).foods?.[0];
  return food ? toFood(food, `nix-common-${item.food_name.toLowerCase().replace(/\W+/g, "-")}`) : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!Deno.env.get("NUTRITIONIX_APP_ID") || !Deno.env.get("NUTRITIONIX_APP_KEY")) {
    return json({ error: "Nutritionix credentials are not configured" }, 500);
  }

  let query = "";
  try {
    query = String((await req.json()).query ?? "").trim().slice(0, 100);
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  if (query.length < 2) return json({ foods: [] });

  const instant = await fetch(`${API}/search/instant?query=${encodeURIComponent(query)}&branded=true&common=true`, {
    headers: headers(),
  });
  if (!instant.ok) return json({ error: `Nutritionix HTTP ${instant.status}` }, 502);
  const { branded = [], common = [] } = await instant.json();

  const lookups = [
    ...branded.slice(0, BRANDED_LIMIT).map(brandedDetail),
    ...common.slice(0, COMMON_LIMIT).map(commonDetail),
  ];
  const results = await Promise.all(lookups.map((p) => p.catch(() => null)));
  return json({ foods: results.filter(Boolean) });
});
