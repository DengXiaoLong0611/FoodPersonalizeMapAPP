const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

// Unit-test the layer adapter contract, including Leaflet's chainable
// disableClickPropagation return value. No tile requests or GPU required.
function setup(gl = true, zh = true) {
  const container = { dataset: {} };
  const button = { style: {} };
  let unload, layer, vector;
  const listeners = new Map();
  const paint = { resize: 0, repaint: 0 };
  let visibility,
    disconnected = false;
  class IntersectionObserver {
    constructor(callback) {
      visibility = callback;
    }
    observe(el) {
      assert.equal(el, container);
    }
    disconnect() {
      disconnected = true;
    }
  }
  const map = {
    getContainer: () => container,
    on(event, callback) {
      listeners.set(event, callback);
    },
    off(event, callback) {
      assert.equal(listeners.get(event), callback);
      listeners.delete(event);
    },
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
        resize() {
          paint.resize++;
        },
        triggerRepaint() {
          paint.repaint++;
        },
        on(name, cb) {
          events[name] = cb;
        },
        once(name, cb) {
          events[name] = cb;
        },
      };
      return {
        addTo() {},
        getMaplibreMap: () => vector,
        remove() {
          events.remove?.();
        },
      };
    },
  };
  const window = {
    WebGL2RenderingContext: gl,
    devicePixelRatio: 3,
    IntersectionObserver,
  };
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
      layers: [1, 7, 20].map((rank, index) => ({
        id: "poi_r" + rank,
        minzoom: 15 + index,
        filter: [">=", ["get", "rank"], rank],
        layout: { "text-field": ["get", "name"] },
      })),
    }),
  });
  vm.runInNewContext(fs.readFileSync("local/public/base-map.js", "utf8"), {
    document,
    window,
    L,
    URL,
    fetch,
    AbortController,
    IntersectionObserver,
    requestAnimationFrame: (callback) => callback(),
    setTimeout,
    clearTimeout,
  });
  window.fanfanBaseMap(map, { zh });
  return {
    container,
    button,
    close: () => unload(),
    street: () => layer,
    vector: () => vector,
    paint,
    listeners,
    visible: (value) => visibility([{ isIntersecting: value }]),
    disconnected: () => disconnected,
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

test("默认缩放显示餐饮店名，普通兴趣点开始显示时取消补充标注", async () => {
  const a = setup(true, false);
  try {
    await new Promise((resolve) => setImmediate(resolve));
    const { layers } = a.vector().options.style;
    const early = layers.filter((l) => l.id.startsWith("fanfan-"));
    assert.equal(early.length, 3);
    for (const label of early) {
      const source = layers.find((l) => l.id === label.id.slice(7));
      assert.equal(label.minzoom, 14);
      assert.equal(label.maxzoom, source.minzoom);
      assert.deepEqual(label.filter[1], source.filter);
      assert.ok(label.filter[2][2].includes("restaurant"));
      assert.ok(!label.filter[2][2].includes("bank"));
      assert.equal(label.layout["text-field"][1][1], "name:en");
      assert.equal(label.layout["text-allow-overlap"], false);
    }
  } finally {
    a.close();
  }
});

test("画布在载入、滚动可见和缩放后同步尺寸，切换底图后不再重绘", async () => {
  const a = setup();
  try {
    await new Promise((resolve) => setImmediate(resolve));
    a.vector().events.load();
    a.visible(false);
    assert.deepEqual(a.paint, { resize: 1, repaint: 1 });
    a.visible(true);
    const queued = a.listeners.get("resize zoomend");
    queued();
    assert.deepEqual(a.paint, { resize: 3, repaint: 3 });
    a.button.onclick();
    assert.ok(a.disconnected());
    assert.equal(a.listeners.size, 0);
    queued();
    assert.deepEqual(a.paint, { resize: 3, repaint: 3 });
  } finally {
    a.close();
  }
});
