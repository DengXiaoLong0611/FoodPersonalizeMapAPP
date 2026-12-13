const { createHmac, timingSafeEqual } = require("node:crypto");
function verify(raw, signature, secret) {
  return (
    !!secret &&
    /^[a-f0-9]{64}$/i.test(signature || "") &&
    timingSafeEqual(
      createHmac("sha256", secret).update(raw).digest(),
      Buffer.from(signature, "hex"),
    )
  );
}
function payment(event, product) {
  const o = event.object;
  if (!product || !o || o.mode !== "test") return;
  if (["refund.created", "dispute.created"].includes(event.eventType)) {
    if (
      event.eventType === "refund.created" &&
      !(o.status === "succeeded" && o.refund_amount > 0)
    )
      return;
    const tx = o.transaction?.id || o.transaction;
    if (/^((tran)|(tx))_[\w]+$/.test(tx)) return { tx, reverse: true };
  }
  if (
    event.eventType !== "checkout.completed" ||
    (o.product?.id || o.product) !== product
  )
    return;
  const order = o.order;
  const who = o.metadata?.book;
  if (
    !/^test:[a-f0-9]{64}$/.test(who) ||
    o.status !== "completed" ||
    o.units !== 1 ||
    order?.status !== "paid" ||
    order.amount !== 399 ||
    order.currency !== "USD" ||
    order.amount_paid !== 399 ||
    order.discount_amount > 0 ||
    !/^((tran)|(tx))_[\w]+$/.test(order.transaction)
  )
    return;
  return { tx: order.transaction, who, id: o.id };
}
function exportBook(records, format) {
  if (format === "geojson")
    return JSON.stringify({
      type: "FeatureCollection",
      features: records.map(
        ({
          name,
          latitude,
          longitude,
          address,
          category,
          note,
          likeLevel,
          profile,
          dishes,
        }) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [longitude, latitude] },
          properties: {
            name,
            address,
            category,
            note,
            likeLevel,
            profile,
            dishes: dishes.map(({ name, price, note }) => ({
              name,
              price,
              note,
            })),
          },
        }),
      ),
    });
  const quote = (value) =>
    '"' +
    String(value ?? "")
      .replace(/^(?=\s*[=+@-])/, "'")
      .replaceAll('"', '""') +
    '"';
  return (
    "\ufeff档案,店名,经度,纬度,地址,分类,喜欢,备注,菜品与价格\r\n" +
    records
      .map((r) =>
        [
          r.profile,
          r.name,
          r.longitude,
          r.latitude,
          r.address,
          r.category,
          r.likeLevel,
          r.note,
          r.dishes.map((d) => d.name + " " + d.price).join(" / "),
        ]
          .map(quote)
          .join(","),
      )
      .join("\r\n")
  );
}
module.exports = { verify, payment, exportBook };
