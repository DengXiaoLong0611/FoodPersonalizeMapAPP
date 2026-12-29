const test = require("node:test");
const assert = require("node:assert/strict");
const pair = require("../cloudfunctions/api/pair");
const { distance } = require("../cloudfunctions/api/domain");

function fixture() {
  const rows = new Map();
  function collection(name) {
    return {
      doc(id) {
        const key = name + "/" + id;
        return {
          get: async () => ({ data: structuredClone(rows.get(key)) }),
          set: async ({ data }) =>
            rows.set(key, { ...structuredClone(data), _id: id }),
          remove: async () => rows.delete(key),
        };
      },
      where(filter) {
        const list = [...rows.values()].filter(
          (r) =>
            r._openid === filter._openid &&
            (!filter._id || filter._id.includes(r._id)),
        );
        return {
          field() {
            return this;
          },
          orderBy() {
            return this;
          },
          skip(n) {
            list.splice(0, n);
            return this;
          },
          limit(n) {
            return { get: async () => ({ data: list.slice(0, n) }) };
          },
        };
      },
    };
  }
  const db = {
    collection,
    command: { in: (ids) => ids },
    runTransaction: (fn) => fn({ collection }),
  };
  const run = (user, op, fields = {}) =>
    pair(db, async (ref) => (await ref.get()).data, user, { op, ...fields });
  const bind = async (a, b) => {
    const { code } = await run(a, "invite");
    await run(b, "accept", { code });
    return (await run(a, "view")).session;
  };
  return { db, run, bind, rows, store: collection("restaurants") };
}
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
  assert.equal(v.apart, distance(a, b));
  assert.equal(v.shops.length, 2);
  assert.deepEqual(
    v.shops.map((s) => s._id),
    ["b1", "a1"],
  );
  assert.equal(v.shops[1].fromMe, distance(b, shop));
  assert.equal(v.shops[1].fromPeer, distance(a, shop));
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
    assert.equal(two.data.visible[0].b, "0 m");
    assert.equal(two.data.apart, "1.1 km");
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
    await store
      .doc("shop")
      .set({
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
