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
