const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("../local/pair-memory");
const { distance } = require("../cloudfunctions/api/domain");

test("邀请禁止自绑、重放、重复绑定，支持换码、撤销及超时", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10000 });
  const { run } = fixture();
  const first = await run("A", "invite");
  await assert.rejects(run("A", "accept", first));
  const second = await run("A", "invite");
  await assert.rejects(run("B", "accept", first));
  await run("A", "cancel");
  await assert.rejects(run("B", "accept", second));
  const old = await run("A", "invite");
  t.mock.timers.tick(3600000);
  await assert.rejects(run("B", "accept", old));
  const valid = await run("A", "invite");
  await run("B", "accept", valid);
  await assert.rejects(run("C", "accept", valid));
  await assert.rejects(run("B", "invite"));
  await assert.rejects(run("A", "accept", await run("C", "invite")));
});
test("逐店授权、三种直线距离、隐私字段、停止分享、超时、解绑及换绑隔离", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 12345 });
  const { run, bind, store, rows } = fixture();
  const shop = { latitude: 22.54, longitude: 114.03 };
  const a = { latitude: 22.53, longitude: 114.01 },
    b = { latitude: 22.56, longitude: 114.02 };
  for (const id of ["a1", "a2", "b1"]) {
    await store.doc(id).set({
      data: {
        _openid: id[0],
        name: id,
        ...shop,
        note: "私密",
        photos: ["私密"],
      },
    });
  }
  const session = await bind("a", "b");
  const view = (user) => run(user, "view");
  const share = (user, id, enabled = true) =>
    run(user, "share", { session, id, enabled });
  const point = (user, p) => run(user, "point", { session, point: p });
  assert.equal((await view("b")).shops.length, 1);
  await assert.rejects(share("b", "a1"));
  await assert.rejects(share("c", "a1"));
  await assert.rejects(point("a", { latitude: 99, longitude: 100 }));
  await share("a", "a1");
  await share("b", "b1");
  await point("a", a);
  assert.equal((await view("b")).apart, null);
  await point("b", b);
  const v = await view("b");
  assert.equal(v.apart, 3500);
  assert.equal(v.shops.length, 2);
  assert.deepEqual(
    v.shops.map((s) => s._id),
    ["b1", "a1"],
  );
  assert.equal(v.shops[1].fromMe, distance(b, shop));
  assert.equal(v.shops[1].fromPeer, 2500);
  assert.equal(
    (await view("a")).shops.find((s) => s._id === "a2").fromPeer,
    null,
  );
  assert.doesNotMatch(JSON.stringify(v), /私密|_openid|22\.53|114\.01/);
  await point("a", null);
  assert.equal((await view("b")).peer, null);
  await point("a", a);
  t.mock.timers.tick(3600000);
  assert.equal((await view("b")).apart, null);
  assert.ok([...rows.values()].every((r) => !r.point));
  await share("a", "a1", false);
  assert.equal((await view("b")).shops.length, 1);
  await share("a", "a1");
  await run("a", "leave", { session });
  assert.equal((await view("b")).bound, false);
  await bind("a", "c");
  await assert.rejects(share("a", "a1"));
  assert.equal((await view("c")).shops.length, 0);
  assert.equal((await view("a")).shops.length, 2);
});

test("伙伴在同一片区内移动时，对方看到的任何结果都不变", async () => {
  const { run, bind, store } = fixture();
  const session = await bind("a", "b");
  // b 用很多假店围住 a，尝试反推位置。
  for (let i = 0; i < 40; i++) {
    const id = "b" + i;
    await store.doc(id).set({
      data: {
        _openid: "b",
        name: id,
        latitude: 22.53 + (i % 7) * 0.0013,
        longitude: 114.01 + (i % 11) * 0.0017,
      },
    });
    await run("b", "share", { session, id, enabled: true });
  }
  await run("b", "point", {
    session,
    point: { latitude: 22.5391, longitude: 114.0287 },
  });
  const seen = async (latitude, longitude) => {
    await run("a", "point", { session, point: { latitude, longitude } });
    const { shops, apart, pick } = await run("b", "view");
    return { shops, apart, pick };
  };
  const first = await seen(22.5331, 114.0181);
  assert.deepEqual(await seen(22.5369, 114.0219), first);
  assert.ok(first.shops.every((s) => s.fromPeer % 500 === 0));
  assert.notDeepEqual(await seen(22.5531, 114.0481), first);
  assert.equal((await run("a", "view")).pick, (await run("b", "view")).pick);
});

test("两个页面通过 api 云函数完成分享卡片绑定、出发点和解绑", async () => {
  const { db, store } = fixture();
  let uid = "one";
  const Module = require("node:module");
  const original = Module._load;
  let main;
  try {
    Module._load = function (name, ...args) {
      if (name === "wx-server-sdk")
        return {
          init() {},
          database: () => db,
          getWXContext: () => ({ OPENID: uid }),
          openapi: {
            security: {
              msgSecCheck: async () => ({ result: { suggest: "pass" } }),
            },
          },
        };
      return original.call(this, name, ...args);
    };
    ({ main } = require("../cloudfunctions/api"));
  } finally {
    Module._load = original;
  }
  let definition;
  global.Page = (d) => {
    definition = d;
  };
  require("../miniprogram/pages/pair/pair");
  global.wx = {
    cloud: { callFunction: async ({ data }) => ({ result: await main(data) }) },
    showToast: ({ title }) => assert.fail(title),
  };
  function page() {
    return {
      ...definition,
      active: true,
      data: structuredClone(definition.data),
      setData(patch) {
        Object.assign(this.data, patch);
      },
    };
  }
  const one = page(),
    two = page();
  try {
    await store.doc("shop").set({
      data: {
        _openid: "one",
        name: "小馆",
        latitude: 22.53,
        longitude: 114.05,
      },
    });
    await one.act("invite");
    assert.ok(!one.onShareAppMessage({ from: "menu" }).path.includes("code="));
    const code = one
      .onShareAppMessage({ from: "button" })
      .path.split("code=")[1];
    uid = "two";
    two.onLoad({ code });
    await two.act("accept", { code: two.data.code });
    assert.equal(two.data.bound, true);
    uid = "one";
    await one.refresh();
    await one.act("share", { id: "shop", enabled: true });
    await one.act("point", { point: { latitude: 22.53, longitude: 114.05 } });
    uid = "two";
    await two.act("point", { point: { latitude: 22.54, longitude: 114.05 } });
    assert.equal(two.data.visible[0].b, "约 500 m");
    assert.equal(two.data.apart, "约 1.0 km");
    await two.act("leave");
    uid = "one";
    await one.refresh();
    assert.equal(one.data.bound, false);
    assert.equal(one.data.markers.length, 0);
  } finally {
    one.onHide();
    two.onHide();
  }
});

test("读取途中撤回餐厅、停止位置或解绑，不返回旧快照", async () => {
  for (const op of ["share", "point", "leave"]) {
    const { run, bind, store, db } = fixture();
    const session = await bind("a", "b");
    await store.doc("shop").set({
      data: { _openid: "a", name: "小馆", latitude: 22.51, longitude: 114 },
    });
    await run("a", "share", { session, id: "shop", enabled: true });
    await run("a", "point", {
      session,
      point: { latitude: 22.5, longitude: 114 },
    });
    const transaction = db.runTransaction;
    db.runTransaction = async (fn) => {
      db.runTransaction = transaction;
      const result = await transaction(fn);
      await run("a", op, { session, id: "shop", enabled: false, point: null });
      return result;
    };
    await assert.rejects(run("b", "view"), /共享内容已更新/);
  }
});

test("推荐最小化较远距离，双方一致，不计私有店，停止分享后无推荐", async () => {
  const { run, bind, store } = fixture(),
    session = await bind("a", "b");
  for (const [id, owner, longitude] of [
    ["a1", "a", 114],
    ["b1", "b", 114.06],
    ["p", "a", 114.05],
  ]) {
    await store
      .doc(id)
      .set({ data: { _openid: owner, name: id, latitude: 22.54, longitude } });
    if (id !== "p") await run(owner, "share", { session, id, enabled: true });
  }
  for (const [user, longitude] of [
    ["a", 114],
    ["b", 114.1],
  ])
    await run(user, "point", {
      session,
      point: { latitude: 22.54, longitude },
    });
  for (const user of ["a", "b"])
    assert.equal((await run(user, "view")).pick, "b1");
  await run("a", "point", { session, point: null });
  assert.equal((await run("b", "view")).pick, null);
});
test("双向心愿、各自评价、按需加载照片、撤回重分享和删除清理", async () => {
  const { db, run, bind, store, rows } = fixture(),
    session = await bind("a", "b");
  const id = "shop",
    args = { id, session, enabled: true };
  const visit = { ...args, date: "2026-01-12", review: "我的记录" };
  const photo = require("fs")
    .readFileSync("miniprogram/assets/hero-moods.jpg")
    .toString("base64");
  // Small JPEG fixture for storage transport (the client sends compressed thumbnails).
  const thumbnail = Buffer.concat([
    Buffer.from(photo, "base64").subarray(0, 32),
    Buffer.from([255, 217]),
  ]).toString("base64");
  await store.doc(id).set({ data: { _openid: "a", name: "a" } });
  await assert.rejects(run("b", "visit", visit));
  await run("a", "share", args);
  await run("a", "wish", args);
  assert.equal((await run("b", "view")).shops[0].together, false);
  await run("b", "wish", args);
  await assert.rejects(run("a", "visit", { ...visit, date: "2025-02-30" }));
  await assert.rejects(run("a", "visit", { ...visit, photo: "html" }));
  await run("a", "visit", { ...visit, photo: thumbnail });
  await run("b", "visit", { ...visit, review: "伙伴的记录" });
  const view = (await run("a", "view")).shops[0];
  assert.ok(view.together && view.visited && view.visit.hasPhoto);
  assert.equal(view.peerVisit.review, "伙伴的记录");
  assert.equal(view.visit.review, visit.review);
  assert.equal(view.visit.photo, undefined);
  assert.equal(
    (await run("b", "photo", { ...args, own: false })).photo,
    thumbnail,
  );
  await assert.rejects(run("c", "photo", args));
  await run("a", "share", { ...args, enabled: false });
  await assert.rejects(run("b", "photo", args));
  await run("a", "share", args);
  const after = (await run("b", "view")).shops[0];
  assert.ok(!after.visited && !after.together);
  await run("b", "visit", { ...visit, photo: thumbnail });
  await db.runTransaction((tx) =>
    require("../cloudfunctions/api/pair").removeShop(
      tx,
      async (ref) => (await ref.get()).data,
      "a",
      id,
    ),
  );
  assert.ok(!JSON.stringify([...rows.values()]).includes(thumbnail));
  assert.equal((await run("b", "view")).shops.length, 0);
});

test("有效邀请码仅预览资料，角色更新保留昵称，解绑后不可继续读取", async () => {
  const { db, run } = fixture();
  const identity = require("../cloudfunctions/api/identity");
  const read = async (ref) => (await ref.get()).data;
  await identity.save(db, read, "secret-a", {
    nickname: "小桃",
    character: "link",
    avatar: "",
  });
  await identity.save(db, read, "secret-a", { character: "zelda" });
  const { code } = await run("secret-a", "invite");
  const { inviter } = await run("b", "preview", { code });
  assert.deepEqual(inviter, {
    nickname: "小桃",
    character: "zelda",
    avatar: "",
  });
  await run("b", "accept", { code });
  const view = await run("b", "view");
  assert.deepEqual(view.partner, inviter);
  await assert.rejects(run("c", "preview", { code }));
  await assert.rejects(
    identity.save(db, read, "b", {
      nickname: "a",
      character: "link",
      avatar: "https://example.org",
    }),
  );
  await run("b", "leave", { session: view.session });
  assert.equal((await run("b", "view")).partner, undefined);
});
