const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const photo = Buffer.from("ffd8ff" + "00".repeat(9) + "ffd9", "hex").toString(
  "base64",
);
// 用真实云函数入口加内存数据库，只模拟微信的检查接口。
function setup() {
  const rows = new Map();
  const collection = (name) => ({
    doc(id) {
      const key = name + "/" + id;
      return {
        get: async () => {
          if (!rows.has(key)) throw Error("missing");
          return { data: structuredClone(rows.get(key)) };
        },
        set: async ({ data }) =>
          rows.set(key, { ...structuredClone(data), _id: id }),
        remove: async () => rows.delete(key),
      };
    },
    where(filter) {
      const ids = filter._id;
      let list = [...rows]
        .filter(([key]) => key.startsWith(name + "/"))
        .map(([, row]) => structuredClone(row))
        .filter(
          (row) =>
            (!filter._openid || row._openid === filter._openid) &&
            (!filter.trace || row.trace === filter.trace) &&
            (!ids || ids.includes(row._id)),
        );
      const query = {
        field: () => query,
        orderBy: () => query,
        skip: (n) => ((list = list.slice(n)), query),
        limit: (n) => ({ get: async () => ({ data: list.slice(0, n) }) }),
      };
      return query;
    },
  });
  const state = { user: "a", texts: [], media: [], deleted: [], verdict: "pass" };
  const cloud = {
    init() {},
    database: () => ({
      collection,
      command: { in: (ids) => ids },
      runTransaction: (fn) => fn({ collection }),
    }),
    getWXContext: () => ({ OPENID: state.user }),
    uploadFile: async () => ({ fileID: "cloud://x/" + state.media.length }),
    getTempFileURL: async () => ({
      fileList: [{ tempFileURL: "https://example.test/a.jpg" }],
    }),
    deleteFile: async ({ fileList }) => state.deleted.push(...fileList),
    openapi: {
      security: {
        msgSecCheck: async (request) => {
          state.texts.push(request.content);
          if (state.verdict === "down") throw Error("offline");
          return { result: { suggest: state.verdict } };
        },
        mediaCheckAsync: async (request) => {
          state.media.push(request);
          return { traceId: "trace-" + state.media.length };
        },
      },
    },
  };
  const original = Module._load;
  Module._load = function (name, ...args) {
    return name === "wx-server-sdk" ? cloud : original.call(this, name, ...args);
  };
  const file = require.resolve("../cloudfunctions/api");
  delete require.cache[file];
  const { main } = require(file);
  Module._load = original;
  const call = async (user, action, fields = {}) => {
    state.user = user;
    return main({ action, ...fields });
  };
  const ok = async (...args) => {
    const result = await call(...args);
    assert.equal(result.ok, true, result.error);
    return result.data;
  };
  const push = (trace_id, suggest, errcode = 0) =>
    main({
      MsgType: "event",
      Event: "wxa_media_check",
      trace_id,
      errcode,
      result: { suggest },
    });
  const bind = async () => {
    const { code } = await ok("a", "pair", { op: "invite" });
    await ok("b", "pair", { op: "accept", code });
    return (await ok("a", "pair", { op: "view" })).session;
  };
  let n = 0;
  const save = (user, record, extra = {}) =>
    call(user, "save", {
      requestId: "request-" + ++n,
      record: { latitude: 22.5, longitude: 114, ...record },
      ...extra,
    });
  return { state, call, ok, push, bind, save, rows };
}
const avatar = "data:image/jpeg;base64," + photo;
const card = { character: "link", nickname: "阿龙", avatar };

test("昵称违规或检查服务不可用时都不保存", async () => {
  const { state, call, ok } = setup();
  for (const verdict of ["risky", "review", "down"]) {
    state.verdict = verdict;
    const result = await call("a", "profile", card);
    assert.equal(result.ok, false);
    assert.equal(result.definitive, verdict !== "down");
  }
  assert.equal((await ok("a", "login")).profile, null);
  // 只换角色没有新内容，不送检。
  state.texts.length = 0;
  await ok("a", "profile", { character: "zelda" });
  assert.equal(state.texts.length, 0);
});
test("头像通过审核前只有本人看得到，未知任务编号无效", async () => {
  const { state, ok, push, bind } = setup();
  assert.equal((await ok("a", "profile", card)).avatarStatus, "pending");
  await bind();
  const seen = async () =>
    (await ok("b", "pair", { op: "view" })).partner.avatar;
  assert.equal(await seen(), "");
  assert.equal((await ok("a", "login")).profile.avatar, avatar);
  await push("trace-guess", "pass");
  await push({ $ne: "" }, "pass");
  assert.equal(await seen(), "");
  assert.equal(state.media[0].mediaType, 2);
  await push("trace-1", "pass");
  assert.equal(await seen(), avatar);
  assert.deepEqual(state.deleted, ["cloud://x/0"]);
  // 结果确定后不能被后来的推送改写，同一张图不重复送检。
  await push("trace-1", "risky");
  assert.equal(await seen(), avatar);
  await ok("a", "profile", card);
  assert.equal(state.media.length, 1);
});
test("未通过的头像不能再次提交，检测失败的可以重新送检", async () => {
  const { state, call, ok, push } = setup();
  await ok("a", "profile", card);
  await push("trace-1", "", -1008);
  assert.equal((await ok("a", "login")).profile.avatarStatus, "failed");
  await ok("a", "profile", card);
  assert.equal(state.media.length, 2);
  await push("trace-2", "risky");
  assert.equal((await call("a", "profile", card)).ok, false);
});
test("私人店铺不送检，共享及之后改名都要通过检查", async () => {
  const { state, call, ok, bind, save } = setup();
  const session = await bind();
  state.verdict = "risky";
  const { data: shop } = await save("a", { name: "小馆", note: "私人备注" });
  assert.equal(state.texts.length, 0);
  const share = { op: "share", session, id: shop.id, enabled: true };
  assert.equal((await call("a", "pair", share)).ok, false);
  state.verdict = "pass";
  await ok("a", "pair", share);
  assert.ok(state.texts.every((text) => !text.includes("私人备注")));
  const edit = { id: shop.id, version: 1 };
  state.verdict = "risky";
  assert.equal((await save("a", { name: "坏名字" }, edit)).definitive, true);
  state.verdict = "down";
  assert.equal((await save("a", { name: "新名字" }, edit)).definitive, false);
  const names = async () =>
    (await ok("b", "pair", { op: "view" })).shops.map((s) => s.name);
  assert.deepEqual(await names(), ["小馆"]);
  state.verdict = "pass";
  assert.equal((await save("a", { name: "新名字" }, edit)).ok, true);
  assert.deepEqual(await names(), ["新名字"]);
  state.verdict = "down";
  await ok("a", "pair", { ...share, enabled: false });
});
test("已确认的保存重试时不再送检，避免误删照片", async () => {
  const { state, call, ok, bind, save } = setup();
  const session = await bind();
  const { data: shop } = await save("a", { name: "小馆" });
  await ok("a", "pair", { op: "share", session, id: shop.id, enabled: true });
  const request = {
    id: shop.id,
    version: 1,
    requestId: "request-retry",
    record: { name: "新名字", latitude: 22.5, longitude: 114 },
  };
  await ok("a", "save", request);
  state.verdict = "down";
  assert.equal((await call("a", "save", request)).ok, true);
});
test("用餐照片通过后伙伴才能看到，违规评价不保存", async () => {
  const { state, call, ok, push, bind, save } = setup();
  const session = await bind();
  const { data: shop } = await save("a", { name: "小馆" });
  const id = shop.id;
  await ok("a", "pair", { op: "share", session, id, enabled: true });
  const visit = {
    op: "visit",
    session,
    id,
    date: "2026-01-01",
    review: "好吃",
    photo,
  };
  state.verdict = "risky";
  assert.equal((await call("a", "pair", visit)).ok, false);
  assert.equal(state.media.length, 0);
  state.verdict = "pass";
  await ok("a", "pair", visit);
  const view = async (user) =>
    (await ok(user, "pair", { op: "view" })).shops.find((s) => s._id === id);
  assert.equal((await view("a")).visit.photoStatus, "pending");
  assert.equal((await view("b")).peerVisit.hasPhoto, false);
  const open = { op: "photo", session, id };
  assert.equal((await call("b", "pair", { ...open, own: false })).ok, false);
  await ok("a", "pair", { ...open, own: true });
  await push("trace-1", "pass");
  assert.equal((await view("a")).visit.photoStatus, undefined);
  assert.equal((await view("b")).peerVisit.hasPhoto, true);
  assert.equal((await ok("b", "pair", { ...open, own: false })).photo, photo);
});
