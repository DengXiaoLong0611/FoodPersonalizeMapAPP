const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { createLan } = require("../local/lan");
test("局域网主客隔离、扫码一次绑定、重启恢复、逐店共享和解绑", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "food-lan-"));
  const opts = { file: path.join(dir, "pair.sqlite"), ip: "192.168.1.9" };
  let service, server, cookie;
  async function start() {
    service = createLan(opts);
    server = service.app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
  }
  async function stop() {
    await new Promise((r) => server.close(r));
    service.close();
  }
  await start();
  t.after(async () => {
    await stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  function call(who, op, fields = {}, expected = 200, origin) {
    const host = (who === "host" ? "127.0.0.1" : opts.ip) + ":3187";
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path: "/simulate",
          method: "POST",
          headers: {
            host,
            origin: origin || "http://" + host,
            "content-type": "application/json",
            cookie: who === "guest" ? cookie || "" : "",
          },
        },
        (res) => {
          let out = "";
          res.on("data", (b) => (out += b));
          res.on("end", () => {
            try {
              assert.equal(res.statusCode, expected, out.slice(0, 80));
              if (res.headers["set-cookie"])
                cookie = res.headers["set-cookie"][0].split(";")[0];
              resolve(expected === 403 ? null : JSON.parse(out));
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify({ op, ...fields }));
    });
  }
  await call("host", "view", {}, 403, "http://example.org");
  await call("other", "view", { user: "owner" }, 401);
  const profile = { nickname: "甲", character: "link", avatar: "" };
  await call("host", "card", { profile });
  const old = await call("host", "invite");
  const invite = await call("host", "invite");
  assert.ok(invite.qr.startsWith("data:image/png;base64,"));
  assert.equal(new URL(invite.link).hash, "#" + invite.code);
  await call("guest", "preview", { code: old.code }, 400);
  const { code } = invite;
  assert.deepEqual((await call("guest", "preview", { code })).inviter, profile);
  const guest = await call("guest", "join", {
    code,
    profile: { ...profile, nickname: "乙" },
  });
  await call("other", "join", { code, profile }, 400);
  await call("other", "view", { session: guest.session }, 401);
  const { session } = guest;
  const point = { latitude: 22.53, longitude: 114.02 };
  const shop = await call("host", "add", { name: "测试店", ...point });
  const id = shop.shops[0]._id;
  assert.equal((await call("guest", "view")).shops.length, 0);
  await call("guest", "share", { id, session, enabled: true }, 400);
  await call("host", "share", { id, session, enabled: true });
  await call("host", "point", { session, point });
  await call("guest", "point", {
    session,
    point: { ...point, latitude: 22.54 },
  });
  await stop();
  await start();
  const view = await call("guest", "view");
  assert.equal(view.partner.nickname, "甲");
  assert.equal(view.self.nickname, "乙");
  assert.equal(view.shops[0].name, "测试店");
  assert.equal(view.apart, 1000);
  assert.equal(view.shops[0].fromPeer, 500);
  assert.equal(view.shops[0].fromMe, 1112);
  await call("guest", "leave", { session });
  assert.equal((await call("host", "view")).bound, false);
  await call("guest", "point", { session, point }, 400);
});
