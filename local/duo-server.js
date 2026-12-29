const express = require("express");
const memory = require("./pair-memory");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { validate } = require("../cloudfunctions/api/domain");
const port = Number(process.env.DUO_PORT || 3186);
const app = express();
const host = "127.0.0.1:" + port;
app.use((req, res, next) => {
  if (
    req.headers.host !== host ||
    (req.method === "POST" &&
      (!req.is("application/json") ||
        (req.headers.origin && req.headers.origin !== "http://" + host)))
  )
    return res.sendStatus(403);
  res.set("Cache-Control", "no-store");
  next();
});
app.use(express.json(), express.static(path.join(__dirname, "duo")));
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
const sample = [
  ["hero", "巷口牛肉锅", "车公庙", 22.536, 114.026],
  ["princess", "海边糖水铺", "深圳湾公园", 22.524, 113.993],
  ["hero", "一碗云吞面", "南头古城", 22.546, 113.92],
  ["princess", "春日小馆", "莲花山", 22.554, 114.059],
];
let data,
  invitation,
  version = 0;
async function reset(ready) {
  data = memory();
  invitation = null;
  for (const [
    i,
    [_openid, name, address, latitude, longitude],
  ] of sample.entries())
    await data.store
      .doc(String(i))
      .set({ data: { _openid, name, address, latitude, longitude } });
  if (!ready) return;
  const session = await data.bind("hero", "princess");
  for (const id of ["0", "1"])
    await data.run(sample[id][0], "share", { id, session, enabled: true });
  for (const [user, longitude] of [
    ["hero", 113.976],
    ["princess", 114.063],
  ])
    await data.run(user, "point", {
      session,
      point: { latitude: 22.54, longitude },
    });
}
let queue = reset(true);
app.post("/simulate", (req, res) => {
  queue = queue
    .then(async () => {
      const { user, op, ...args } = req.body;
      if (!["hero", "princess"].includes(user)) return res.sendStatus(400);
      if (op === "reset") await reset(args.ready);
      else if (op === "add") {
        const record = validate({
          name: args.name,
          latitude: args.latitude,
          longitude: args.longitude,
        });
        await data.store
          .doc(randomUUID())
          .set({ data: { ...record, _openid: user } });
      } else if (op !== "view") {
        const result = await data.run(user, op, args);
        if (op === "photo") return res.json(result);
        if (op === "invite") invitation = { ...result, user };
        if (["cancel", "accept"].includes(op)) invitation = null;
      }
      if (op !== "view") version++;
      const state = await data.run(user, "view");
      res.json({
        ...state,
        version,
        incoming:
          invitation &&
          invitation.user !== user &&
          invitation.until > Date.now()
            ? invitation.code
            : null,
      });
    })
    .catch((e) => res.status(400).json({ error: e.message }));
});
if (require.main === module)
  app.listen(port, "127.0.0.1", () => console.log("http://" + host));
module.exports = app;
