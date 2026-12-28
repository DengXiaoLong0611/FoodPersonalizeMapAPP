// Shared by the diary, its pin editor and the global map. Leaflet owns all
// coordinates and interactions, even when a WebGL layer renders the streets.
(() => {
  const base = new URL("vendor/gl/", document.currentScript.src);
  let libraries;
  function script(file) {
    return new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = new URL(file, base);
      el.onload = resolve;
      el.onerror = reject;
      document.head.append(el);
    });
  }
  function load() {
    if (!libraries) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL("maplibre-gl.css", base);
      document.head.append(link);
      libraries = script("maplibre-gl.js")
        .then(() => script("leaflet-gl.js"))
        .catch((err) => {
          libraries = null;
          throw err;
        });
    }
    return libraries;
  }
  async function style(zh, signal) {
    const res = await fetch("https://tiles.openfreemap.org/styles/bright", {
      signal,
    });
    if (!res.ok) throw Error("Style unavailable");
    const data = await res.json();
    for (const layer of data.layers) {
      const layout = layer.layout;
      if (!JSON.stringify(layout?.["text-field"] || "").includes('"name'))
        continue;
      // Avoid duplicate transliterations on small screens. Keep local names
      // when a translation is missing, including names of small restaurants.
      layout["text-field"] = [
        "coalesce",
        ["get", zh ? "name:zh" : "name:en"],
        ["get", "name"],
        ["get", "name:latin"],
      ];
      if (/^(poi_|highway-name)/.test(layer.id)) {
        layout["text-size"] = [
          "interpolate",
          ["linear"],
          ["zoom"],
          13,
          13,
          17,
          16,
        ];
        layer.paint = {
          ...layer.paint,
          "text-color": "#352f39",
          "text-halo-color": "#fff",
          "text-halo-width": 1.6,
        };
      }
    }
    // Leaflet zoom 15 maps to GL zoom 14. Bright hides every ranked POI
    // at that scale. Keep each rank filter and stop at its native threshold.
    const food = [
      "restaurant",
      "fast_food",
      "cafe",
      "bakery",
      "bar",
      "ice_cream",
      "food_court",
    ];
    data.layers = data.layers.flatMap((layer) => {
      if (
        !/^poi_r\d+$/.test(layer.id) ||
        !(layer.minzoom > 14) ||
        !layer.filter ||
        !layer.layout?.["text-field"]
      )
        return [layer];
      return [
        {
          ...layer,
          id: "fanfan-" + layer.id,
          minzoom: 14,
          maxzoom: layer.minzoom,
          filter: [
            "all",
            layer.filter,
            ["match", ["get", "class"], food, true, false],
            [
              "any",
              ["has", "name"],
              ["has", "name:zh"],
              ["has", "name:en"],
              ["has", "name:latin"],
            ],
          ],
          layout: {
            ...layer.layout,
            "text-allow-overlap": false,
            "icon-allow-overlap": false,
            "text-font": ["Noto Sans Regular"],
            "text-padding": 4,
          },
          paint: { ...layer.paint, "text-color": "#823447" },
        },
        layer,
      ];
    });
    return data;
  }
  window.fanfanBaseMap = function (map, { zh = true, change } = {}) {
    let active,
      timer,
      controller,
      generation = 0;
    const t = (cn, en) => (zh ? cn : en);
    const container = map.getContainer();
    const control = L.control({ position: "topright" });
    const button = document.createElement("button");
    button.type = "button";
    button.style.cssText =
      "background:white;color:#382f27;font:600 13px system-ui;min-height:36px;padding:6px 11px;border-radius:10px;border:1px solid #0002;box-shadow:0 2px 6px #0002;cursor:pointer";
    control.onAdd = () => {
      L.DomEvent.disableClickPropagation(button);
      return button;
    };
    control.addTo(map);
    map.setMinZoom(2);
    map.setMaxZoom(19);
    L.control.scale({ imperial: false, maxWidth: 85 }).addTo(map);
    function state(mode) {
      container.dataset.basemap = mode;
      button.textContent = {
        loading: t("高清加载中…", "Loading HD…"),
        hd: t("高清 ▾", "HD ▾"),
        street: t("街道 ▾", "Street ▾"),
        offline: t("重试底图", "Retry map"),
      }[mode];
      button.title =
        mode === "hd" || mode === "loading"
          ? t("切换到普通街道图", "Switch to street map")
          : t("切换到高清地图", "Switch to HD");
      change?.(mode);
    }
    function clear() {
      generation++;
      clearTimeout(timer);
      controller?.abort();
      if (active) active.remove();
      active = null;
    }
    function streets() {
      clear();
      const id = generation;
      let loaded = 0,
        failed = 0;
      state("street");
      active = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 19,
      })
        .on("loading", () => {
          loaded = failed = 0;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (generation === id && !loaded) state("offline");
          }, 6500);
        })
        .on("tileerror", () => {
          if (generation === id && ++failed >= 3 && !loaded) state("offline");
        })
        .on("tileload", () => {
          if (generation === id && !loaded++) {
            clearTimeout(timer);
            state("street");
          }
        })
        .addTo(map);
    }
    async function hd() {
      clear();
      const id = generation;
      const fallback = () => {
        if (id === generation) streets();
      };
      state("loading");
      controller = new AbortController();
      timer = setTimeout(fallback, 18000);
      try {
        if (!window.WebGL2RenderingContext) return fallback();
        const [spec] = await Promise.all([
          style(zh, controller.signal),
          load(),
        ]);
        if (generation !== id) return;
        const layer = L.maplibreGL({
          style: spec,
          interactive: false,
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          localIdeographFontFamily:
            '"PingFang SC","Microsoft YaHei",sans-serif',
          attributionControl: {
            customAttribution:
              '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
          },
        });
        // Check WebGL before Leaflet registers a layer which could fail onAdd.
        const probe = document.createElement("canvas").getContext("webgl2");
        if (!probe) return fallback();
        probe.getExtension("WEBGL_lose_context")?.loseContext();
        layer.addTo(map);
        active = layer;
        const gl = layer.getMaplibreMap();
        // Leaflet resizes its pane separately from MapLibre. Synchronize the
        // backing viewport after layout and when an off-screen map appears.
        const repaint = () => {
          if (generation !== id) return;
          gl.resize?.();
          gl.triggerRepaint?.();
        };
        let observer;
        if (window.IntersectionObserver) {
          observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) repaint();
          });
          observer.observe(container);
        }
        const afterLayout = () => requestAnimationFrame(repaint);
        map.on?.("resize zoomend", afterLayout);
        gl.once("remove", () => {
          observer?.disconnect();
          map.off?.("resize zoomend", afterLayout);
        });
        gl.on("webglcontextlost", fallback);
        gl.on("error", (e) => {
          if (e.sourceId === "openmaptiles" || e.error?.status >= 500)
            fallback();
        });
        gl.once("load", () => {
          if (id !== generation) return;
          clearTimeout(timer);
          repaint();
          state("hd");
        });
      } catch {
        fallback();
      }
    }
    button.onclick = () =>
      ["hd", "loading"].includes(container.dataset.basemap) ? streets() : hd();
    map.once("unload", () => {
      generation++;
      clearTimeout(timer);
      controller?.abort();
    });
    hd();
  };
})();
