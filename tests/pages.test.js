const test = require("node:test");
const assert = require("node:assert/strict");
function page(name) {
  let definition;
  global.Page = (value) => {
    definition = value;
  };
  const file = require.resolve("../miniprogram/pages/" + name + "/" + name);
  delete require.cache[file];
  require(file);
  const instance = { ...definition, data: structuredClone(definition.data) };
  instance.setData = (patch) => {
    for (const [path, value] of Object.entries(patch)) {
      const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".");
      let parent = instance.data;
      for (const key of parts.slice(0, -1)) parent = parent[key];
      parent[parts.at(-1)] = value;
    }
  };
  return instance;
}
test("结束语音不改变原先店名字段", () => {
  global.wx = {};
  const p = page("edit");
  p.data.recording = true;
  p.voiceField = "name";
  p.manager = { stop() {} };
  p.voice({ currentTarget: { dataset: {} } });
  assert.equal(p.voiceField, "name");
});
test("删除本地照片释放文件存储", () => {
  let removed;
  global.wx = {
    removeSavedFile: (o) => {
      removed = o.filePath;
    },
    setStorageSync() {},
  };
  const p = page("edit");
  p.data.form.photos = ["wxfile://saved"];
  p.removePhoto({ currentTarget: { dataset: { target: "photos", photo: 0 } } });
  assert.equal(removed, "wxfile://saved");
});
test("地图列表再多店也不查询路线，出发点留给详情页", async () => {
  const actions = [];
  const app = { globalData: {} };
  global.getApp = () => app;
  const records = Array.from({ length: 30 }, (_, i) => ({
    _id: String(i),
    name: "店" + i,
    latitude: 22.54,
    longitude: 114.06,
  }));
  global.wx = {
    setStorageSync() {},
    getStorageSync: () => "link",
    cloud: {
      callFunction: async ({ data }) => {
        actions.push(data.action);
        return {
          result: { ok: true, data: data.action === "list" ? records : {} },
        };
      },
    },
  };
  const p = page("map");
  p.active = true;
  await p.load();
  p.useOrigin({ latitude: 22.55, longitude: 114.05, accuracy: 5 });
  p.useOrigin({ latitude: 22.56, longitude: 114.05, accuracy: 5 });
  await p.load();
  assert.equal(p.data.visible.length, 30);
  assert.ok(!actions.includes("route"));
  assert.deepEqual(app.globalData.origin, {
    latitude: 22.56,
    longitude: 114.05,
  });
});
test("详情沿用地图出发点只查一次路线，店址变化后重查", async () => {
  const origin = { latitude: 22.55, longitude: 114.05 };
  global.getApp = () => ({ globalData: { origin } });
  let shop = { _id: "one", latitude: 22.54, longitude: 114.06 };
  const routes = [];
  global.wx = {
    getStorageSync: () => "link",
    cloud: {
      callFunction: async ({ data }) => {
        if (data.action === "route") routes.push(data.from);
        return {
          result: {
            ok: true,
            data:
              data.action === "route"
                ? { distance: 3200, duration: 1800, steps: [] }
                : { ...shop },
          },
        };
      },
    },
  };
  const p = page("detail");
  p.id = "one";
  p.active = true;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await p.load();
  await settle();
  assert.deepEqual(routes, [origin]);
  assert.equal(p.data.route.distanceLabel, "3.2 km");
  assert.equal(p.data.route.minutes, 30);
  await p.load();
  await settle();
  assert.equal(routes.length, 1);
  shop = { ...shop, latitude: 22.6 };
  await p.load();
  await settle();
  assert.equal(routes.length, 2);
});
test("编辑入口指向存在的普通页面，不是标签页", () => {
  const app = require("../miniprogram/app.json");
  let url;
  global.wx = { navigateTo: (o) => (url = o.url) };
  const p = page("detail");
  p.id = "a b";
  p.edit();
  const [path, query] = url.slice(1).split("?");
  assert.ok(app.pages.includes(path));
  assert.ok(!app.tabBar.list.some((t) => t.pagePath === path));
  assert.equal(query, "id=a%20b");
});
function formEnvironment(call) {
  const storage = {};
  const removed = [];
  const env = { storage, removed, back: 0, toasts: [] };
  global.getCurrentPages = () => [1, 2];
  global.wx = {
    getStorageSync: (k) => storage[k] ?? "",
    setStorageSync: (k, v) => (storage[k] = structuredClone(v)),
    removeStorageSync: (k) => delete storage[k],
    removeSavedFile: (o) => removed.push(o.filePath),
    showToast: (o) => env.toasts.push(o.title),
    showModal: async () => ({ confirm: false }),
    navigateBack: () => env.back++,
    navigateTo: (o) => (env.url = o.url),
    showActionSheet: (o) => o.success({ tapIndex: env.tap }),
    cloud: {
      callFunction: async ({ data }) => ({ result: await call(data) }),
      uploadFile: async () => ({ fileID: "cloud://p/one.jpg" }),
      deleteFile: async () => assert.fail("可能已保存，不应删除云端照片"),
    },
  };
  return env;
}
const shopForm = {
  name: "旧店",
  address: "路 1 号",
  latitude: 22.54,
  longitude: 114.06,
  category: "火锅",
  tags: [],
  likeLevel: 2,
  note: "",
  photos: [],
  menuPhotos: [],
  dishes: [],
};
test("编辑页载入已有店铺，带版本保存后返回详情", async () => {
  let saved;
  const env = formEnvironment(async (data) => {
    if (data.action === "save") saved = data;
    return {
      ok: true,
      data: data.action === "get" ? { ...shopForm, version: 4 } : { id: "x" },
    };
  });
  const p = page("revise");
  p.onLoad({ id: "x" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(p.data.form.name, "旧店");
  p.field({
    currentTarget: { dataset: { field: "name" } },
    detail: { value: "新名字" },
  });
  await p.save();
  assert.deepEqual([saved.id, saved.version, saved.record.name], [
    "x",
    4,
    "新名字",
  ]);
  assert.equal(env.back, 1);
  assert.equal(env.storage["food-draft"], undefined);
});
for (const [title, tap] of [
  ["保留内容继续修改", 0],
  ["清空后记另一家", 1],
])
  test("保存一直未确认时可以放下：" + title, async () => {
    const requests = [];
    let broken = true;
    const env = formEnvironment(async (data) => {
      if (data.action !== "save")
        return { ok: true, data: { storagePrefix: "u/" } };
      requests.push(data.requestId);
      return broken
        ? { ok: false, error: "timeout", definitive: false }
        : { ok: true, data: { id: "new" } };
    });
    env.tap = tap;
    const p = page("edit");
    p.onLoad({});
    p.setData({ form: { ...shopForm, photos: ["wxfile://one"] } });
    await p.save();
    assert.equal(p.data.pending, true);
    assert.equal(p.locked(), true);
    p.abandon();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(p.data.pending, false);
    assert.equal(p.locked(), false);
    assert.equal(env.storage["food-pending-"], undefined);
    assert.equal(p.data.form.name, tap === 0 ? "旧店" : "");
    assert.deepEqual(env.removed, tap === 0 ? [] : ["wxfile://one"]);
    p.setData({ form: { ...shopForm, name: "另一家" } });
    broken = false;
    await p.save();
    assert.equal(env.url, "/pages/detail/detail?id=new");
    assert.equal(new Set(requests).size, 2);
  });
test("双人页头部不使用全局缩略图样式名", () => {
  const fs = require("node:fs");
  const read = (f) =>
    fs.readFileSync(__dirname + "/../miniprogram/" + f, "utf8");
  assert.match(read("app.wxss"), /\.cover \{/);
  assert.doesNotMatch(read("pages/pair/pair.wxml"), /class="cover"/);
});
test("个人页可通过正常入口统计菜品与全部照片", async () => {
  const record = {
    name: "小店",
    photos: ["a"],
    menuPhotos: ["b"],
    dishes: [{ photos: ["c"] }],
  };
  global.wx = {
    setStorageSync() {},
    getStorageSync() {
      return "link";
    },
    cloud: {
      callFunction: async (o) => ({
        result: { ok: true, data: o.data.action === "login" ? {} : [record] },
      }),
    },
  };
  const p = page("profile");
  await p.load();
  assert.equal(p.data.dishCount, 1);
  assert.equal(p.data.photoCount, 3);
});
test("双人地图只在我的店展示私有记录，隐藏及断网时清空共享信息", async () => {
  const p = page("pair");
  const now = Date.now();
  const shops = [
    { own: true, shared: false },
    { own: true, shared: true },
    { own: false, shared: true },
  ].map((s, i) => ({
    ...s,
    _id: String(i),
    name: "店" + i,
    latitude: 22.55,
    longitude: 114.03,
    fromMe: 400,
    fromPeer: s.shared ? 1300 : null,
  }));
  global.wx = {
    cloud: {
      callFunction: async () => ({
        result: {
          ok: true,
          data: {
            bound: true,
            now,
            session: "test",
            shops,
            apart: 2000,
            mine: null,
            peer: null,
          },
        },
      }),
    },
  };
  p.active = true;
  await p.refresh();
  try {
    assert.equal(p.data.apart, "约 2.0 km");
    assert.equal(p.data.markers.length, 2);
    assert.equal(p.data.visible[0].b, "约 1.3 km");
    p.tab({ currentTarget: { dataset: { index: 1 } } });
    assert.deepEqual(
      p.data.visible.map((s) => s._id),
      ["0", "1"],
    );
    p.tab({ currentTarget: { dataset: { index: 2 } } });
    assert.deepEqual(
      p.data.visible.map((s) => s._id),
      ["2"],
    );
    global.wx.cloud.callFunction = async () => {
      throw Error("offline");
    };
    await p.refresh();
    assert.equal(p.data.shops.length, 0);
    assert.equal(p.data.error, "offline");
  } finally {
    p.onHide();
  }
  assert.equal(p.data.session, "");
});
