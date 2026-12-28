const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

// Unit-test the layer adapter contract, including Leaflet's chainable
// disableClickPropagation return value. No tile requests or GPU required.
function setup(gl = true) {
  const container = { dataset: {} };
  const button = { style: {} };
  let unload, layer, vector;
  const map = {
    getContainer: () => container,
    setMinZoom() {},
    setMaxZoom() {},
    once(event, cb) {
      unload = cb;
    },
  };
  function control() {
    return {
      addTo() {
        assert.strictEqual(this.onAdd(), button);
      },
    };
  }
  control.scale = () => ({ addTo() {} });
  const L = {
    control,
    DomEvent: {
      disableClickPropagation() {
        return this;
      },
    },
    tileLayer() {
      const events = {};
      layer = {
        events,
        on(name, cb) {
          events[name] = cb;
          return this;
        },
        addTo() {
          events.loading();
          return this;
        },
        remove() {},
      };
      return layer;
    },
    maplibreGL(options) {
      const events = {};
      vector = {
        options,
        events,
        on(name, cb) {
          events[name] = cb;
        },
        once(name, cb) {
          events[name] = cb;
        },
      };
      return { addTo() {}, getMaplibreMap: () => vector, remove() {} };
    },
  };
  const window = { WebGL2RenderingContext: gl, devicePixelRatio: 3 };
  const document = {
    currentScript: { src: "https://example.org/world/base-map.js" },
    head: {
      append(el) {
        el.onload?.();
      },
    },
    createElement(type) {
      return type === "button"
        ? button
        : { getContext: () => ({ getExtension: () => null }) };
    },
  };
  const fetch = async () => ({
    ok: true,
    json: async () => ({
      layers: [{ id: "poi_r20", layout: { "text-field": ["get", "name"] } }],
    }),
  });
  vm.runInNewContext(fs.readFileSync("local/public/base-map.js", "utf8"), {
    document,
    window,
    L,
    URL,
    fetch,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  window.fanfanBaseMap(map);
  return {
    container,
    button,
    close: () => unload(),
    street: () => layer,
    vector: () => vector,
  };
}
test("无 WebGL 自动切街道，瓦片连续失败降级，恢复后清除错误", () => {
  const a = setup(false);
  try {
    const events = a.street().events;
    assert.equal(a.container.dataset.basemap, "street");
    for (let i = 0; i < 3; i++) events.tileerror();
    assert.equal(a.container.dataset.basemap, "offline");
    events.tileload();
    assert.equal(a.container.dataset.basemap, "street");
  } finally {
    a.close();
  }
});
test("高清图层保留中文注记，切换后忽略过期事件", async () => {
  const a = setup();
  try {
    await new Promise((resolve) => setImmediate(resolve));
    const { options, events } = a.vector();
    assert.equal(options.pixelRatio, 2);
    assert.equal(options.style.layers[0].layout["text-field"][1][1], "name:zh");
    events.load();
    assert.equal(a.container.dataset.basemap, "hd");
    a.button.onclick();
    assert.equal(a.container.dataset.basemap, "street");
    const old = a.street();
    events.webglcontextlost();
    assert.equal(a.street(), old);
    a.button.onclick();
    await new Promise((resolve) => setImmediate(resolve));
    a.vector().events.webglcontextlost();
    assert.equal(a.container.dataset.basemap, "street");
  } finally {
    a.close();
  }
});
