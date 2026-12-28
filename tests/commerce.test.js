const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { verify, payment, exportBook } = require("../local/commerce");
const who = "test:" + "f".repeat(64);
function valid() {
  return {
    eventType: "checkout.completed",
    object: {
      id: "ch_1",
      mode: "test",
      metadata: { book: who },
      units: 1,
      product: { id: "prod_map" },
      status: "completed",
      order: {
        amount: 399,
        amount_paid: 399,
        status: "paid",
        currency: "USD",
        transaction: "tran_abc",
      },
    },
  };
}
test("原始字节签名，拒绝篡改、缺失和无效长度", () => {
  const body = Buffer.from('{"test":true}');
  const sig = createHmac("sha256", "secret").update(body).digest("hex");
  assert.ok(verify(body, sig, "secret"));
  assert.ok(!verify(body + " ", sig, "secret"));
  for (const s of ["", undefined, "12"]) assert.ok(!verify(body, s, "secret"));
});
test("仅限指定商品、环境、全额付款及手帐", () => {
  assert.deepEqual(payment(valid(), "prod_map"), {
    who,
    tx: "tran_abc",
    id: "ch_1",
  });
  for (const patch of [
    { mode: "live" },
    { units: 2 },
    { metadata: { book: "live:" + who.slice(5) } },
    { product: "prod_wrong" },
    { status: "pending" },
  ]) {
    const e = valid();
    Object.assign(e.object, patch);
    assert.equal(payment(e, "prod_map"), undefined);
  }
  for (const patch of [
    { currency: "EUR" },
    { status: "pending" },
    { amount_paid: 300 },
    { amount: 400 },
    { discount_amount: 1 },
  ]) {
    const e = valid();
    Object.assign(e.object.order, patch);
    assert.equal(payment(e, "prod_map"), undefined);
  }
});
test("退款仅成功后撤销", () => {
  const e = {
    eventType: "refund.created",
    object: {
      mode: "test",
      transaction: { id: "tran_abc" },
      refund_amount: 399,
      status: "pending",
    },
  };
  assert.equal(payment(e, "prod_map"), undefined);
  e.object.status = "succeeded";
  assert.deepEqual(payment(e, "prod_map"), { reverse: true, tx: "tran_abc" });
});
test("导出防公式注入，地理数据经度在前，排除私有照片", () => {
  const rows = [
    {
      name: "=SUM(1)",
      longitude: 114,
      latitude: 22,
      dishes: [],
      photos: ["/media/secret"],
    },
  ];
  assert.ok(exportBook(rows, "csv").includes("'=SUM"));
  const geo = exportBook(rows, "geojson");
  assert.ok(!geo.includes("secret"));
  assert.deepEqual(JSON.parse(geo).features[0].geometry.coordinates, [114, 22]);
});
const { config, matchesProduct } = require("../local/commerce");
const { guide } = require("../local/guide");
test("生产结账需要独立密钥、回跳和开关，测试密钥不能混用", () => {
  const env = {
    VERCEL_ENV: "production",
    CREEM_API_KEY: "creem_test_demo",
    CREEM_SECRET: "hook",
    CREEM_PRODUCT: "test",
    FOOD_LIVE_API_KEY: "creem_example",
    FOOD_LIVE_PRODUCT: "prod",
    FOOD_LIVE_SECRET: "live-hook",
    FOOD_RETURN_URL: "https://example.com/?paid=1",
    FOOD_LIVE_ENABLED: "true",
  };
  assert.equal(config(env, "test").enabled, false);
  assert.equal(config(env, "live").enabled, true);
  for (const patch of [
    { VERCEL_ENV: "preview" },
    { FOOD_LIVE_API_KEY: "creem_test_demo" },
    { FOOD_RETURN_URL: "" },
    { FOOD_LIVE_ENABLED: "false" },
    { FOOD_LIVE_SECRET: "" },
  ])
    assert.equal(config({ ...env, ...patch }, "live").enabled, false);
});
test("商品核价拒绝订阅、未激活、税外加、错价和跨环境", () => {
  const p = {
    id: "prod_map",
    mode: "test",
    status: "active",
    billing_type: "onetime",
    price: 399,
    currency: "USD",
    tax_mode: "inclusive",
  };
  assert.ok(matchesProduct(p, p.id, "test"));
  for (const patch of [
    { mode: "prod" },
    { price: 400 },
    { currency: "EUR" },
    { status: "draft" },
    { tax_mode: "exclusive" },
    { billing_type: "recurring" },
    { pay_what_you_want: true },
  ])
    assert.ok(!matchesProduct({ ...p, ...patch }, p.id, "test"));
});
test("正式支付和争议隔离，测试回调不发放正式权益", () => {
  const e = valid();
  e.object.mode = "prod";
  e.object.metadata.book = "live:" + who.slice(5);
  assert.equal(payment(e, "prod_map"), undefined);
  assert.equal(payment(e, "prod_map", "live").who, e.object.metadata.book);
  e.object.order.mode = "test";
  assert.equal(payment(e, "prod_map", "live"), undefined);
  const dispute = {
    eventType: "dispute.created",
    object: { mode: "prod", transaction: "tran_xyz" },
  };
  assert.deepEqual(payment(dispute, "prod_map", "live"), {
    tx: "tran_xyz",
    reverse: true,
  });
  assert.equal(payment(dispute, "prod_map"), undefined);
});
test("打印手册转义不可信内容，双档案均收录且不泄露照片", () => {
  const row = {
    name: "<img src=x>",
    address: "&",
    latitude: 22,
    longitude: 114,
    likeLevel: 2,
    photos: ["/media/secret"],
    dishes: [{ name: "汤", price: "12 元", note: "<script>" }],
  };
  const html = guide(["link", "zelda"].map((profile) => ({ ...row, profile })));
  assert.doesNotMatch(html, /<img|<script|media\/secret/);
  for (const value of ["小勇者", "小公主", "&lt;img", "12 元", "@media print"])
    assert.ok(html.includes(value));
});
