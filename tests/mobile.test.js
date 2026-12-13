const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const root = path.resolve(__dirname, "..");
const domain = require("../miniprogram/utils/domain");
test("纽约与旧金山跨州距离，支持负经度", () => {
  const meters = domain.distance(
    { latitude: 40.742, longitude: -73.989 },
    { latitude: 37.776, longitude: -122.42 },
  );
  assert.ok(meters > 4100000 && meters < 4200000);
});
test("抖音共享距离算法", () =>
  assert.equal(
    fs.readFileSync(root + "/douyin/domain.js", "utf8"),
    fs.readFileSync(root + "/miniprogram/utils/domain.js", "utf8"),
  ));
for (const channel of ["tt", "wx"])
  test(channel + " 选店、存储、最近排序、筛选、导航与删除", () => {
    let saved = [],
      opened,
      page;
    const sdk = {
      canIUse: () => true,
      getStorageSync: () => saved,
      setStorageSync: (_, r) => (saved = r),
      chooseLocation: ({ success }) =>
        success({ latitude: 22.54, longitude: 114.06, name: "面馆" }),
      getLocation: ({ success, type }) => {
        assert.equal(type, "gcj02");
        success({ latitude: 22.54, longitude: 114.06 });
      },
      openLocation: (r) => (opened = r),
      showModal: ({ success }) => success({ confirm: true }),
    };
    const file = channel === "tt" ? "/douyin" : "/.local/wechat";
    if (channel === "wx") require("../scripts/wechat-local");
    vm.runInNewContext(
      fs.readFileSync(root + file + "/pages/home/home.js", "utf8"),
      { [channel]: sdk, Page: (x) => (page = x), require: () => domain },
    );
    page.setData = function (data) {
      Object.assign(this.data, data);
    };
    page.onLoad();
    page.choose();
    page.save();
    assert.equal(saved.length, 1);
    page.locate();
    assert.equal(page.data.shown[0].meters, 0);
    page.marker({ detail: { markerId: 1 } });
    assert.equal(opened.name, "面馆");
    page.search({ detail: { value: "咖啡" } });
    assert.equal(page.data.markers.length, 0);
    page.edit({ currentTarget: { dataset: { id: saved[0].id } } });
    page.remove();
    assert.equal(saved.length, 0);
  });
