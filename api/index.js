const express = require("express");
const multer = require("multer");
const { randomBytes, randomUUID, createHash } = require("node:crypto");
const domain = require("../miniprogram/utils/domain");
const app = express();
app.set("query parser", "simple");
app.disable("x-powered-by");
const { FOOD_KEY, FOOD_SECRET, VERCEL_ENV } = process.env;
const zone = VERCEL_ENV === "production" ? "live" : "test";
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
async function call(who, op, arg = {}) {
  const response = await fetch(
    "https://lpqrnajipgwxfmwxxhtl.supabase.co/rest/v1/rpc/food_call",
    {
      method: "POST",
      headers: { apikey: FOOD_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ secret: FOOD_SECRET, who, op, arg }),
      signal: AbortSignal.timeout(9000),
    },
  );
  if (!response.ok) fail("数据服务暂不可用", 503);
  return JSON.parse((await response.text()) || "null");
}
const owner = (code) =>
  zone + ":" + createHash("sha256").update(code).digest("hex");
const valid = /^[0-9a-f]{64}$/;
app.use((req, res, next) => {
  res.set({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (
    req.method !== "GET" &&
    req.get("X-Food-Map") !== "local" &&
    req.path !== "/api/webhook" &&
    req.path !== "/api/webhook/live"
  )
    fail("请从地图操作", 403);
  next();
});
app.use(
  express.json({
    limit: "128kb",
    verify(req, res, buf) {
      req.raw = buf;
    },
  }),
);
const {
  verify,
  payment,
  exportBook,
  config,
  matchesProduct,
} = require("../local/commerce");
const { guide } = require("../local/guide");
const store = config(process.env, zone);
const entitled = (who) => call(who, "entitled");
function webhook(mode) {
  const { secret, product } = config(process.env, mode);
  return async (req, res) => {
    if (!req.raw || !verify(req.raw, req.get("creem-signature"), secret))
      fail("签名无效", 400);
    const result = payment(req.body, product, mode);
    if (!result) return res.sendStatus(204);
    if (result.reverse) {
      const key = (mode === "live" ? "refund:live:" : "refund:") + result.tx;
      const book = await call(key, "read");
      if (
        !book.rev &&
        !(await call(key, "write", { rev: 0, data: { reversed: true } }))
      )
        fail("请重试", 409);
    } else if (
      !(await call(result.who, "settle", { id: result.id, tx: result.tx }))
    ) {
      fail("订单不匹配", 409);
    }
    res.sendStatus(204);
  };
}
app.post("/api/webhook", webhook("test"));
app.post("/api/webhook/live", webhook("live"));
function cookie(req) {
  return req.headers.cookie?.match(/(?:^|; *)food=([a-f0-9]{64})(?:;|$)/)?.[1];
}
app.post("/api/session", async (req, res) => {
  const code = req.body?.code || cookie(req) || randomBytes(32).toString("hex");
  if (typeof code !== "string" || !valid.test(code)) fail("恢复码格式不正确");
  if (req.body?.code && !(await call(owner(code), "read")).rev)
    fail("没有找到已保存的手帐");
  res.cookie("food", code, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 31536000000,
  });
  res.json({ account: owner(code).slice(-20) });
});
app.use((req, res, next) => {
  const code = cookie(req);
  if (!code) fail("请刷新后重试", 401);
  req.owner = owner(code);
  if (
    (req.method !== "GET" || req.get("X-Book")) &&
    req.get("X-Book") !== req.owner.slice(-20)
  )
    fail("手帐已切换，请刷新", 409);
  next();
});
function checkoutUrl(value) {
  return (
    typeof value === "string" &&
    /^https:\/\/(test-)?(checkout\.)?(www\.)?creem\.io\//.test(value)
  );
}
app.post("/api/checkout", async (req, res) => {
  if (!store.enabled) fail("暂未开放", 403);
  const product = await fetch(
    store.base + "/v1/products?product_id=" + encodeURIComponent(store.product),
    {
      headers: { "x-api-key": store.key },
      signal: AbortSignal.timeout(7000),
    },
  );
  if (!product.ok || !matchesProduct(await product.json(), store.product, zone))
    fail("商品配置与标价不符，已停止结账", 409);
  const nonce = randomUUID();
  const intent = await call(req.owner, "reserve", {
    nonce,
    product: store.product,
  });
  if (intent.error === "empty") fail("请先收藏一家店并保存恢复码");
  if (intent.error === "paid") fail("手帐已解锁，请刷新", 409);
  if (intent.url && checkoutUrl(intent.url))
    return res.json({ url: intent.url });
  if (!intent.reserved) fail("结账正在处理中，请稍后再试", 409);
  const r = await fetch(store.base + "/v1/checkouts", {
    method: "POST",
    headers: { "x-api-key": store.key, "content-type": "application/json" },
    body: JSON.stringify({
      product_id: store.product,
      units: 1,
      request_id: "map-" + nonce,
      success_url:
        process.env.FOOD_RETURN_URL || "http://localhost:3187/?paid=1",
      metadata: { book: req.owner },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) fail("收银台不可用", 502);
  const result = await r.json();
  if (
    !result.id ||
    result.mode !== (zone === "live" ? "prod" : "test") ||
    (result.product?.id || result.product) !== store.product ||
    !checkoutUrl(result.checkout_url)
  )
    fail("收银台地址无效", 502);
  if (
    !(
      await call(req.owner, "finish", {
        nonce,
        id: result.id,
        url: result.checkout_url,
      })
    ).saved
  )
    fail("请重试", 409);
  res.json({ url: result.checkout_url });
});
app.get("/api/export/:format", async (req, res) => {
  if (!(await entitled(req.owner))) fail("请先解锁导出", 403);
  const format = req.params.format;
  const { data } = await call(req.owner, "read");
  if (format === "guide")
    return res
      .set({
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "X-Robots-Tag": "noindex, nofollow",
      })
      .type("html")
      .send(guide(data.records || []));
  if (!["csv", "geojson"].includes(format)) fail("格式无效");
  res
    .attachment("fanfan." + format)
    .type(format === "csv" ? "text/csv" : "application/geo+json")
    .send(exportBook(data.records || [], format));
});
app.post("/api/code", (req, res) => res.json({ code: cookie(req) }));
function profile(p) {
  if (!["link", "zelda"].includes(p)) fail("档案无效");
  return p;
}
const upload = multer({ limits: { files: 1, fileSize: 512000, fields: 0 } });
app.post("/api/uploads", upload.single("photo"), async (req, res) => {
  const id = randomUUID(),
    buf = req.file?.buffer;
  if (!buf || buf.length < 3 || buf.readUIntBE(0, 3) !== 0xffd8ff)
    fail("请选择 JPEG 照片");
  if (
    !(await call(req.owner, "upload", {
      profile: profile(req.query.profile),
      id,
      body: buf.toString("base64"),
    }))
  )
    fail("已达到 40 张云端照片上限");
  res.status(201).json({ url: "/media/" + id });
});
app.get("/media/:id", async (req, res) => {
  if (!/^[a-f0-9-]{36}$/.test(req.params.id)) fail("照片不存在", 404);
  const body = await call(req.owner, "photo", { id: req.params.id });
  if (!body) fail("照片不存在", 404);
  res.type("jpeg").send(Buffer.from(body, "base64"));
});
function ids(urls) {
  if (
    !Array.isArray(urls) ||
    urls.some(
      (v) => typeof v !== "string" || !/^\/media\/[a-f0-9-]{36}$/.test(v),
    )
  )
    fail("照片地址无效");
  return [...new Set(urls.map((v) => v.slice(7)))];
}
app.post("/api/uploads/release", async (req, res) => {
  await call(req.owner, "release", {
    ids: ids(req.body.urls),
    profile: profile(req.body.profile),
  });
  res.json({ released: req.body.urls });
});
app.get("/api/status", async (req, res) => {
  res.json({
    profiles: [
      { id: "link", nickname: "小勇者" },
      { id: "zelda", nickname: "小公主" },
    ],
    pro: await entitled(req.owner),
    checkout: store.enabled,
    sandbox: zone === "test",
  });
});
app.get("/api/records", async (req, res) => {
  const p = profile(req.query.profile),
    { data } = await call(req.owner, "read");
  res.json({ records: (data.records || []).filter((r) => r.profile === p) });
});
app.all(["/api/records", "/api/records/:id"], async (req, res) => {
  const { id } = req.params,
    { requestId, version, record } = req.body || {},
    p = profile(req.body?.profile);
  if (!(id ? ["PUT", "DELETE"] : ["POST"]).includes(req.method))
    fail("操作无效");
  const book = await call(req.owner, "read"),
    data = book.data;
  const records = (data.records ??= []);
  const old = records.find((r) => r.id === id && r.profile === p);
  const remove = req.method === "DELETE";
  if (!remove) {
    if (typeof requestId !== "string" || !/^[-\w]{8,100}$/.test(requestId))
      fail("保存编号无效");
    const prior = data.receipts?.find((x) => x.key === p + ":" + requestId);
    if (prior)
      return res.json({
        record: records.find((r) => r.id === prior.id) || fail("已删除", 409),
      });
  }
  if (id && !old) fail("没有该记录", 404);
  if (old && version !== old.version) fail("记录已改变，请刷新", 409);
  if (old) records.splice(records.indexOf(old), 1);
  let saved;
  if (!remove) {
    if (records.length >= 100) fail("手帐已满（100 家）");
    let clean;
    try {
      clean = domain.validate(record);
    } catch (e) {
      fail(e.message);
    }
    if (
      !Array.isArray(clean.photos) ||
      !Array.isArray(clean.menuPhotos) ||
      clean.dishes.some((d) => !Array.isArray(d.photos)) ||
      ![1, 2, 3].includes(clean.likeLevel)
    )
      fail("记录格式有误");
    if (JSON.stringify(clean).length > 10000) fail("内容太长");
    const photos = ids(domain.photos(clean));
    if (
      photos.length &&
      (await call(req.owner, "owned", { profile: p, ids: photos })) !==
        photos.length
    )
      fail("请重新上传照片");
    saved = {
      ...clean,
      id: id || randomUUID(),
      profile: p,
      coordinateSystem: "wgs84",
      version: (old?.version || 0) + 1,
      createdAt: old?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    records.unshift(saved);
    data.receipts = [
      { key: p + ":" + requestId, id: saved.id },
      ...(data.receipts || []),
    ].slice(0, 500);
  }
  if (!(await call(req.owner, "write", book))) fail("保存冲突，请重试", 409);
  if (old)
    await call(req.owner, "release", {
      profile: p,
      ids: ids(domain.photos(old)),
    }).catch(() => {});
  res.status(id ? 200 : 201).json(remove ? { ok: true } : { record: saved });
});
app.use((err, req, res, next) => {
  const status = err instanceof multer.MulterError ? 413 : err.status || 500;
  if (status === 413)
    return res.status(413).json({ error: "内容过大，请缩小后再试" });
  res
    .status(status)
    .json({ error: status >= 500 ? "服务暂不可用，请稍后重试" : err.message });
});
module.exports = app;
