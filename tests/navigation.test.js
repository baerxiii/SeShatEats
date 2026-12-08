const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const pages = [
  "index.html", "search.html", "diary.html", "recipes.html", "account.html",
  "admin-foods.html", "admin/importer.html", "admin/bulk-importer.html",
  "admin/menu-importer.html"
];
const destinations = [
  "index.html", "search.html", "diary.html", "recipes.html", "account.html",
  "admin/menu-importer.html"
];

test("every page links to the same main destinations, including the menu importer", () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    const nav = html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/);
    assert.ok(nav, `${page} has a navigation`);
    const links = [...nav[0].matchAll(/<a\s+href="([^"]+)"([^>]*)>/g)];
    const resolved = links.map(([, href]) =>
      path.relative(root, path.resolve(root, path.dirname(page), href)).replaceAll(path.sep, "/")
    );
    assert.deepEqual(resolved, destinations, `${page} has the expected navigation links`);
    for (const [index, [, , attributes]] of links.entries()) {
      assert.equal(attributes.includes('aria-current="page"'), resolved[index] === page, page);
    }
  }
});
