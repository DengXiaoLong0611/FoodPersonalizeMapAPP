import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const site = process.env.MAP_URL || "https://fanfan-food-map.vercel.app";
function client() {
  let cookie = "",
    account = "";
  return async (path, status = 200, body, method = body ? "POST" : "GET") => {
    const form = body instanceof FormData;
    const r = await fetch(site + path, {
      method,
      headers: {
        cookie,
        "X-Book": account,
        "X-Food-Map": "local",
        ...(form ? {} : { "Content-Type": "application/json" }),
      },
      body: form ? body : JSON.stringify(body),
    });
    console.log(
      method,
      path.startsWith("/media/")
        ? "/media/:id"
        : path.split("/").slice(0, 3).join("/"),
      r.status,
    );
    assert.equal(r.status, status);
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    if (r.headers.get("content-type")?.includes("jpeg")) return r.arrayBuffer();
    const result = await r.json();
    if (result.account) account = result.account;
    return result;
  };
}
const a = client(),
  b = client();
await a("/api/status", 401);
await Promise.all([a("/api/session", 200, {}), b("/api/session", 200, {})]);
const initial = await a("/api/status");
assert.equal(initial.pro, false);
if (!initial.checkout) await a("/api/checkout", 403, {});
for (const format of ["csv", "geojson", "guide"])
  await a("/api/export/" + format, 403);
for (const hook of ["/api/webhook", "/api/webhook/live"])
  await a(hook, 400, {});
const { code } = await a("/api/code", 200, {});
const form = new FormData();
form.append(
  "photo",
  new Blob(
    [await (await fetch(site + "/assets/hero-moods.jpg")).arrayBuffer()],
    { type: "image/jpeg" },
  ),
  "x.jpg",
);
const { url } = await a("/api/uploads?profile=link", 201, form);
await b(url, 404);
assert.ok((await a(url)).byteLength > 1000);
const body = {
  profile: "link",
  requestId: randomUUID(),
  record: {
    name: "云端验收",
    latitude: 22.54,
    longitude: 114.06,
    likeLevel: 3,
    photos: [url],
  },
};
await b("/api/records", 400, body);
const { record } = await a("/api/records", 201, body);
const path = "/api/records/" + record.id;
assert.equal((await a("/api/records", 200, body)).record.id, record.id);
for (const [client, p] of [
  [b, "link"],
  [a, "zelda"],
])
  assert.equal((await client("/api/records?profile=" + p)).records.length, 0);
await a(path, 409, { ...body, version: 0, requestId: randomUUID() }, "PUT");
await a(path, 200, { ...body, version: 1, requestId: randomUUID() }, "PUT");
await b("/api/session", 200, { code });
assert.equal((await b("/api/records?profile=link")).records[0].version, 2);
await b(path, 200, { profile: "link", version: 2 }, "DELETE");
await a(url, 404);
assert.equal((await a("/api/records?profile=link")).records.length, 0);
