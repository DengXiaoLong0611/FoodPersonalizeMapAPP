// Integration fixture against the local test app and its real Supabase RPC.
// Never post simulated events to the public webhook or a live merchant.
import assert from "node:assert/strict";
import { createHmac, randomUUID, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { once } from "node:events";
const require = createRequire(import.meta.url);
const { CREEM_API_KEY, CREEM_PRODUCT, CREEM_SECRET, FOOD_SECRET, FOOD_KEY } =
  process.env;
assert.ok(
  CREEM_API_KEY?.startsWith("creem_test_") && CREEM_PRODUCT && CREEM_SECRET,
);
assert.notEqual(process.env.VERCEL_ENV, "production");
const server = require("../api/index").listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/api/";
let cookie = "",
  account = "";
async function request(
  path,
  status,
  body,
  method = body ? "POST" : "GET",
  headers = {},
) {
  const r = await fetch(url + path, {
    method,
    headers: {
      "X-Food-Map": "local",
      "X-Book": account,
      cookie,
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  assert.equal(r.status, status, path);
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  return r;
}
let record;
try {
  account = (await (await request("session", 200, {})).json()).account;
  const who =
    "test:" + createHash("sha256").update(cookie.slice(5)).digest("hex");
  record = (
    await (
      await request("records", 201, {
        profile: "link",
        requestId: randomUUID(),
        record: {
          name: "美食手册验收",
          latitude: 22.54,
          longitude: 114.06,
          likeLevel: 3,
          dishes: [{ name: "牛肉粉", price: "28 元" }],
        },
      })
    ).json()
  ).record;
  const exports = async (status) => {
    for (const format of ["csv", "geojson", "guide"]) {
      const r = await request("export/" + format, status);
      if (status === 200) assert.ok((await r.text()).includes("牛肉粉"));
    }
  };
  await exports(403);
  async function rpc(op, arg) {
    const r = await fetch(
      "https://lpqrnajipgwxfmwxxhtl.supabase.co/rest/v1/rpc/food_call",
      {
        method: "POST",
        headers: { apikey: FOOD_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ secret: FOOD_SECRET, who, op, arg }),
      },
    );
    assert.equal(r.status, 200);
    return r.json();
  }
  const register = async () => {
    const id = "ch_" + randomUUID().replaceAll("-", "");
    assert.equal(await rpc("register", { id }), true);
    return id;
  };
  const intents = [randomUUID(), randomUUID()].map((nonce) => ({
    nonce,
    product: CREEM_PRODUCT,
  }));
  const locks = await Promise.all(intents.map((arg) => rpc("reserve", arg)));
  assert.equal(locks.filter((r) => r.reserved).length, 1);
  const winner = locks.findIndex((r) => r.reserved);
  const first = "ch_" + randomUUID().replaceAll("-", "");
  const finish = { id: first, url: "https://example.invalid/checkout" };
  assert.equal(
    (await rpc("finish", { ...intents[1 - winner], ...finish })).error,
    "busy",
  );
  assert.equal(
    (await rpc("finish", { ...intents[winner], ...finish })).saved,
    true,
  );
  assert.equal((await rpc("reserve", intents[1 - winner])).url, finish.url);
  const event = (id, tx) => ({
    eventType: "checkout.completed",
    object: {
      id,
      mode: "test",
      metadata: { book: who },
      product: CREEM_PRODUCT,
      units: 1,
      status: "completed",
      order: {
        amount: 399,
        amount_paid: 399,
        status: "paid",
        currency: "USD",
        transaction: tx,
      },
    },
  });
  const send = async (body, status = 204) =>
    request("webhook", status, body, "POST", {
      "creem-signature": createHmac("sha256", CREEM_SECRET)
        .update(JSON.stringify(body))
        .digest("hex"),
    });
  const refund = (tx) => ({
    eventType: "refund.created",
    object: {
      mode: "test",
      transaction: tx,
      refund_amount: 399,
      status: "succeeded",
    },
  });
  const id = first,
    second = await register();
  const tx = "tran_" + randomUUID().replaceAll("-", ""),
    other = tx + "2";
  await send(event("ch_wrong", tx), 409);
  await send(refund(other));
  await send(event(second, other));
  await exports(403);
  await send(event(id, tx));
  await send(event(id, tx));
  await exports(200);
  await send(refund(tx));
  await send(refund(tx));
  await send(event(id, tx));
  await exports(403);
  console.log(
    "模拟签名事件通过：订单归属、延迟到账、重复通知、退款乱序及三种导出权限",
  );
} finally {
  try {
    if (record)
      await request(
        "records/" + record.id,
        200,
        { version: 1, profile: "link" },
        "DELETE",
      );
  } finally {
    server.close();
  }
}
