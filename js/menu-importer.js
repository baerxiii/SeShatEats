(function (root) {
  "use strict";

  const COLUMNS = [
    "restaurant", "category", "item_name", "calories", "protein_g",
    "carbs_g", "fat_g", "serving_size", "source_url", "active"
  ];

  const HEADER_ALIASES = {
    name: "item_name",
    item: "item_name",
    food: "item_name",
    food_name: "item_name",
    kcal: "calories",
    protein: "protein_g",
    carbs: "carbs_g",
    carbohydrates: "carbs_g",
    fat: "fat_g",
    restaurant_name: "restaurant",
    menu_category: "category",
    serving: "serving_size",
    portion: "serving_size",
    source: "source_url"
  };

  function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"' && field.length === 0) {
        quoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        row.push(field);
        if (row.some(value => value.trim() !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }

    if (quoted) throw new Error("CSV contains an unclosed quoted field.");
    row.push(field);
    if (row.some(value => value.trim() !== "")) rows.push(row);
    return rows;
  }

  function normalizeHeader(header) {
    const normalized = header.trim().toLowerCase().replace(/[\s-]+/g, "_");
    return HEADER_ALIASES[normalized] || normalized;
  }

  function parseBoolean(value, fallback) {
    if (!value || value.trim() === "") return fallback;
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "y", "active"].includes(normalized)) return true;
    if (["false", "0", "no", "n", "inactive"].includes(normalized)) return false;
    return null;
  }

  function parseMenuCsv(text, defaults = {}) {
    const matrix = parseCsvRows(String(text || "").replace(/^\uFEFF/, ""));
    if (matrix.length < 2) throw new Error("Add a header row and at least one menu item.");

    const headers = matrix[0].map(normalizeHeader);
    const required = ["item_name", "calories", "protein_g", "carbs_g", "fat_g"];
    const missing = required.filter(header => !headers.includes(header));
    if (missing.length) {
      throw new Error(`Missing required CSV column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}.`);
    }

    const errors = [];
    const rows = [];
    const seen = new Set();
    matrix.slice(1).forEach((cells, index) => {
      const line = index + 2;
      if (cells.every(value => value.trim() === "")) return;
      if (cells.length > headers.length && cells.slice(headers.length).some(value => value.trim() !== "")) {
        errors.push(`Row ${line}: has more values than the header.`);
        return;
      }

      const record = {};
      headers.forEach((header, column) => {
        if (COLUMNS.includes(header)) record[header] = (cells[column] || "").trim();
      });

      const row = {
        restaurant: record.restaurant || String(defaults.restaurant || "").trim(),
        category: record.category || "",
        item_name: record.item_name || "",
        calories: Number(String(record.calories || "").replace(/,/g, "")),
        protein_g: Number(String(record.protein_g || "").replace(/,/g, "")),
        carbs_g: Number(String(record.carbs_g || "").replace(/,/g, "")),
        fat_g: Number(String(record.fat_g || "").replace(/,/g, "")),
        serving_size: record.serving_size || "",
        source_url: record.source_url || String(defaults.sourceUrl || "").trim(),
        active: parseBoolean(record.active, defaults.active !== false)
      };

      const rowErrors = [];
      if (!row.restaurant) rowErrors.push("restaurant is required");
      if (!row.item_name) rowErrors.push("item_name is required");
      for (const field of ["calories", "protein_g", "carbs_g", "fat_g"]) {
        const raw = String(record[field] || "").trim();
        if (!raw || !Number.isFinite(row[field]) || row[field] < 0) {
          rowErrors.push(`${field} must be a non-negative number`);
        }
      }
      if (row.active === null) rowErrors.push("active must be true/false, yes/no, or 1/0");
      if (row.source_url) {
        try {
          const url = new URL(row.source_url);
          if (!["http:", "https:"].includes(url.protocol)) throw new Error();
        } catch {
          rowErrors.push("source_url must be an http or https URL");
        }
      }

      const key = `${row.restaurant.toLowerCase()}\u0000${row.item_name.toLowerCase()}`;
      if (seen.has(key)) rowErrors.push("duplicate restaurant/item_name in this file");
      seen.add(key);

      if (rowErrors.length) errors.push(`Row ${line}: ${rowErrors.join("; ")}.`);
      else rows.push(row);
    });

    if (!rows.length && !errors.length) errors.push("No menu item rows found.");
    return { rows, errors };
  }

  function toCsv(rows) {
    const quote = value => {
      const text = String(value ?? "");
      return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    return [
      COLUMNS.join(","),
      ...rows.map(row => COLUMNS.map(column => quote(row[column])).join(","))
    ].join("\r\n");
  }

  const api = { parseCsvRows, parseMenuCsv, toCsv };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.menuImporter = api;
})(typeof window !== "undefined" ? window : null);
