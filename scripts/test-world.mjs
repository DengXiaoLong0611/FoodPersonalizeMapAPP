import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser = await chromium.connectOverCDP(
  process.env.LIGHTPANDA_URL || "http://127.0.0.1:9313",
  { timeout: 8000 },
);
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    process.env.WORLD_URL || "https://fanfan-food-map.vercel.app/world/",
    { waitUntil: "domcontentloaded", timeout: 20000 },
  );
  const result = await page.evaluate(() => {
    const el = (id) => document.getElementById(id);
    const city = el("city");
    city.value = "2";
    city.dispatchEvent(new Event("change"));
    el("add").click();
    el("name").value = "Fanfan QA";
    el("dish").value = "Soup";
    el("save").click();
    const first = JSON.parse(localStorage.fanfanPlaces)[0];
    const saved = el("list").textContent.includes("Fanfan QA");
    el("search").value = "NOMATCH";
    el("search").dispatchEvent(new Event("input"));
    const filtered = !el("list").textContent.includes("Fanfan QA");
    el("search").value = "";
    el("search").dispatchEvent(new Event("input"));
    el("list").querySelectorAll("button")[1].click();
    el("name").value = "New name";
    el("save").click();
    const updated = JSON.parse(localStorage.fanfanPlaces);
    return [
      city.options.length,
      first.longitude,
      first.latitude,
      saved,
      filtered,
      updated.length,
      updated[0].name,
    ];
  });
  assert.deepEqual(errors, []);
  assert.equal(result[0], 9);
  assert.ok(
    Math.abs(result[1] + 122.42) < 0.01 && Math.abs(result[2] - 37.776) < 0.01,
  );
  assert.deepEqual(result.slice(3), [true, true, 1, "New name"]);
  console.log("Lightpanda: city, western longitude, create, search, edit OK");
} finally {
  await browser.close();
}
