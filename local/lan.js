// Isolated LAN test server. No production accounts or WeChat credentials.
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const QR = require("qrcode");
const memory = require("./pair-memory");
const identity = require("../cloudfunctions/api/identity");
const { validate } = require("../cloudfunctions/api/domain");
const read = async (ref) => (await ref.get()).data;
const token = () => crypto.randomBytes(32).toString("hex");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const cookie = "fanfan_device";
function lanAddress() {
  const interfaces = os.networkInterfaces();
  const eligible = Object.entries(interfaces).filter(([name]) =>
    /^en\d+$|^eth\d+$|^wl\w+$/.test(name),
  );
  const candidates = eligible
    .flatMap(([, list]) => list)
    .filter(
      (i) =>
        i.family === "IPv4" &&
        !i.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
    );
  const ip =
    candidates.find((i) => i.address === process.env.FAN_LAN_IP) ||
    candidates[0];
  if (!ip) throw Error("未找到局域网 IPv4，请先连接家庭 Wi-Fi");
  return ip.address;
}
function createLan({ ip, port = 3187, file = ":memory:" }) {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY, v TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT k,v FROM records");
  const put = db.prepare("INSERT OR REPLACE INTO records VALUES (?,?)");
  const remove = db.prepare("DELETE FROM records WHERE k=?");
  const local = "127.0.0.1:" + port,
    remote = ip + ":" + port;
  const address = "http://" + remote + "/";
  const app = express();
  app.use((req, res, next) => {
    const host = req.headers.host;
    req.owner =
      host === local &&
      req.socket.remoteAddress === "127.0.0.1" &&
      req.socket.localAddress === "127.0.0.1";
    if (!req.owner && host !== remote) return res.sendStatus(403);
    if (
      req.method === "POST" &&
      (!req.is("application/json") || req.headers.origin !== "http://" + host)
    )
      return res.sendStatus(403);
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
    });
    next();
  });
  app.use(express.json({ limit: "80kb" }));
  app.get("/", (_, res) => res.sendFile(path.join(__dirname, "lan.html")));
  app.get("/lan.js", (_, res) =>
    res.sendFile(path.join(__dirname, "lan-client.js")),
  );
  app.use(express.static(path.join(__dirname, "duo"), { index: false }));
  app.use(
    "/leaflet",
    express.static(path.resolve(__dirname, "../node_modules/leaflet/dist")),
  );
  app.use(
    "/assets",
    express.static(path.resolve(__dirname, "../miniprogram/assets")),
  );
  app.get("/districts", (_, res) =>
    res.sendFile(path.resolve(__dirname, "public/data/shenzhen.json")),
  );
  let queue = Promise.resolve();
  async function handle(req, res) {
    const { op, code, profile, ...fields } = req.body;
    const data = memory();
    const prior = new Map();
    for (const { k, v } of get.all()) {
      prior.set(k, v);
      data.rows.set(k, JSON.parse(v));
    }
    const raw = req.headers.cookie?.match(
      /(?:^|; *)fanfan_device=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    const device = raw && data.rows.get("device/" + hash(raw));
    let uid = req.owner ? "owner" : device?.uid;
    let issued;
    const run = (operation, payload = {}) => data.run(uid, operation, payload);
    if (op === "preview") {
      const result = await data.run(uid || "anonymous", "preview", { code });
      return res.json(result);
    }
    if (op === "join") {
      if (req.owner) throw Error("请用另一台设备打开邀请");
      await data.run(uid || "anonymous", "preview", { code });
      if (!uid) {
        uid = crypto.randomUUID();
        issued = token();
        data.rows.set("device/" + hash(issued), { uid });
      }
      await identity.save(data.db, read, uid, profile || {});
      await run("accept", { code });
    } else if (!uid) return res.status(401).json({ needsInvite: true });
    else if (op === "card")
      await identity.save(data.db, read, uid, profile || {});
    else if (op === "add") {
      const record = validate({
        name: fields.name,
        latitude: fields.latitude,
        longitude: fields.longitude,
      });
      await data.store
        .doc(crypto.randomUUID())
        .set({ data: { ...record, _openid: uid } });
    } else if (op === "photo") return res.json(await run(op, fields));
    else if (op === "invite" || op === "cancel") {
      if (!req.owner) throw Error("请由主机发起邀请");
      const invitation = await run(op);
      if (op === "invite") data.rows.set("active-invite", invitation);
      else data.rows.delete("active-invite");
    } else if (["point", "share", "wish", "visit", "leave"].includes(op))
      await run(op, fields);
    else if (op !== "view") throw Error("不支持此操作");
    const state = await run("view");
    state.owner = req.owner;
    state.self = await identity.lookup(data.db, read, uid);
    state.configured = data.rows.has("users/" + hash(uid));
    const invite = data.rows.get("active-invite");
    if (state.bound || invite?.until <= Date.now())
      data.rows.delete("active-invite");
    else if (req.owner && state.pending && invite) {
      state.link = address + "#" + invite.code;
      state.code = invite.code;
      state.until = invite.until;
      state.qr = await QR.toDataURL(state.link, { margin: 2, width: 224 });
    }
    // Serialize requests; publish a browser session only after committing all changes.
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [key, value] of data.rows) {
        const json = JSON.stringify(value);
        if (prior.get(key) !== json) put.run(key, json);
      }
      for (const key of prior.keys()) if (!data.rows.has(key)) remove.run(key);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    if (issued)
      res.cookie(cookie, issued, {
        httpOnly: true,
        sameSite: "strict",
        maxAge: 365 * 86400000,
      });
    res.json(state);
  }
  app.post("/simulate", (req, res) => {
    queue = queue
      .then(() => handle(req, res))
      .catch((e) => res.status(400).json({ error: e.message }));
  });
  return { app, close: () => db.close(), address };
}
if (require.main === module) {
  const ip = lanAddress();
  const port = 3187;
  const dir = path.resolve(__dirname, "../.local/lan");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  process.umask(0o077);
  const { app, address } = createLan({
    ip,
    port,
    file: path.join(dir, "pair.sqlite"),
  });
  for (const host of ["127.0.0.1", ip])
    app.listen(port, host, () =>
      console.log(
        host === ip ? "访客入口 " + address : "主机入口 http://127.0.0.1:3187/",
      ),
    );
}
module.exports = { createLan };
