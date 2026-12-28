const $ = (id) => document.getElementById(id);
const zh = (localStorage.language || navigator.language).startsWith("zh");
const t = (en, cn) => (zh ? cn : en);
document.documentElement.lang = zh ? "zh-CN" : "en";
const cities = [
  ["New York", "纽约", 40.742, -73.989],
  ["Los Angeles", "洛杉矶", 34.05, -118.25],
  ["San Francisco", "旧金山", 37.776, -122.42],
  ["Chicago", "芝加哥", 41.88, -87.63],
  ["Seattle", "西雅图", 47.61, -122.34],
  ["Austin", "奥斯汀", 30.266, -97.74],
  ["Shenzhen", "深圳", 22.543, 114.058],
  ["London", "伦敦", 51.507, -0.128],
  ["Tokyo", "东京", 35.68, 139.76],
];
cities.forEach(([en, cn], i) => $("city").add(new Option(t(en, cn), i)));
$("city").value = localStorage.city || String(zh ? 6 : 0);
const center = () => cities[$("city").value].slice(2);
const map = L.map("map").setView(center(), 15);
const markers = L.layerGroup().addTo(map);
const hint = t(
  "Tap the map to pin a restaurant. No login needed.",
  "点地图记一家店，无需登录。",
);
$("hint").textContent = hint;
window.fanfanBaseMap(map, {
  zh,
  change(mode) {
    if (!$("editor").hidden) return;
    if (mode === "offline")
      $("hint").textContent = t(
        "Map offline. Your list is still available.",
        "底图暂不可用，仍可查看收藏。",
      );
    else if (mode === "hd" || mode === "street") $("hint").textContent = hint;
  },
});
let rows = JSON.parse(localStorage.fanfanPlaces || "[]"),
  origin,
  selection,
  pin,
  here;
for (const [id, en, cn] of [
  ["lang", "中文", "English"],
  ["title", "What’s good nearby?", "附近有什么好吃的？"],
  ["locate", "◎ Locate", "◎ 定位"],
  ["save", "Save", "保存"],
  ["cancel", "Cancel", "取消"],
  ["add", "+ Pin", "+ 记一口"],
  [
    "privacy",
    "Saved on this device only. Clearing app data removes your list. Map tiles use OpenFreeMap and OpenStreetMap. Distances are straight-line estimates.",
    "仅存本机，清除应用数据会丢失收藏。底图来自 OpenFreeMap 和 OpenStreetMap，距离为直线估算。",
  ],
])
  $(id).textContent = t(en, cn);
for (const [id, en, cn] of [
  ["name", "Restaurant", "店名"],
  ["dish", "What to order & price", "招牌菜与价格"],
  ["note", "Your notes", "备注"],
  ["search", "Search your places", "搜索我的收藏"],
]) {
  $(id).placeholder = t(en, cn);
  $(id).setAttribute("aria-label", t(en, cn));
}
$("lang").onclick = () => {
  localStorage.language = zh ? "en" : "zh";
  location.reload();
};
$("city").onchange = () => {
  localStorage.city = $("city").value;
  map.setView(center(), 15);
  cancel();
};
function cancel() {
  selection = null;
  $("editor").hidden = true;
  pin?.remove();
  $("hint").textContent = hint;
}
function edit(p) {
  selection = p;
  pin?.remove();
  pin = L.marker([p.latitude, p.longitude], { draggable: true }).addTo(map);
  for (const key of ["name", "dish", "note"]) $(key).value = p[key] || "";
  $("editor").hidden = false;
  $("hint").textContent = t(
    "Drag the blue pin to adjust.",
    "拖动蓝色图钉微调店址。",
  );
  $("editor").scrollIntoView({ block: "nearest" });
}
map.on("click", (e) => {
  if (selection) pin.setLatLng(e.latlng);
  else edit({ latitude: e.latlng.lat, longitude: e.latlng.lng });
});
$("add").onclick = () => {
  if (!selection)
    edit({ latitude: map.getCenter().lat, longitude: map.getCenter().lng });
};
$("cancel").onclick = cancel;
function commit(next) {
  try {
    localStorage.fanfanPlaces = JSON.stringify(next);
  } catch {
    $("hint").textContent = t("Device storage full", "本机存储不足");
    return;
  }
  rows = next;
  cancel();
  $("search").value = "";
  render();
}
$("editor").onsubmit = (e) => {
  e.preventDefault();
  if (!$("name").value.trim()) return;
  const { lat, lng } = pin.getLatLng();
  const r = {
    id: selection.id || crypto.randomUUID(),
    latitude: lat,
    longitude: ((((lng + 540) % 360) + 360) % 360) - 180,
    coordinateSystem: "wgs84",
    name: $("name").value.trim(),
    dish: $("dish").value,
    note: $("note").value,
  };
  commit([r, ...rows.filter((x) => x.id !== r.id)]);
};
function render() {
  markers.clearLayers();
  $("list").replaceChildren();
  const items = rows.filter((r) =>
    [r.name, r.dish, r.note]
      .join(" ")
      .toLowerCase()
      .includes($("search").value.trim().toLowerCase()),
  );
  if (origin)
    items.sort((a, b) => food.distance(origin, a) - food.distance(origin, b));
  for (const r of items) {
    const pos = [r.latitude, r.longitude],
      card = document.createElement("article");
    const focus = () => {
      map.setView(pos, 17);
      $("map").scrollIntoView({ block: "center" });
    };
    L.circleMarker(pos, {
      radius: 10,
      color: "#fff",
      fillColor: "#b02e48",
      fillOpacity: 1,
    })
      .addTo(markers)
      .bindTooltip(
        Object.assign(document.createElement("b"), { textContent: r.name }),
      )
      .on("click", () => card.scrollIntoView({ block: "center" }));
    const m = food.distance(origin, r);
    card.append(
      Object.assign(document.createElement("h3"), { textContent: r.name }),
      Object.assign(document.createElement("p"), {
        textContent: [
          r.dish,
          r.note,
          m === null
            ? ""
            : zh
              ? food.formatDistance(m)
              : (m / 1609.344).toFixed(1) + " mi",
        ]
          .filter(Boolean)
          .join(" · "),
      }),
    );
    const bar = document.createElement("div");
    bar.className = "row";
    for (const [label, onclick] of [
      [t("Map", "看地图"), focus],
      [
        t("Edit", "编辑"),
        () => {
          focus();
          edit(r);
        },
      ],
      [
        t("Delete", "删除"),
        () => {
          if (confirm(t("Delete ", "删除 ") + r.name + "?"))
            commit(rows.filter((x) => x.id !== r.id));
        },
      ],
    ]) {
      bar.append(
        Object.assign(document.createElement("button"), {
          textContent: label,
          onclick,
        }),
      );
    }
    card.append(bar);
    $("list").append(card);
  }
  if (!items.length)
    $("list").textContent = t("No matching places yet.", "暂无匹配的收藏。");
}
$("search").oninput = render;
$("locate").onclick = async () => {
  $("locate").disabled = true;
  try {
    const options = { timeout: 10000 };
    const geo = window.Capacitor?.Plugins?.Geolocation;
    const p = geo
      ? await geo.getCurrentPosition(options)
      : await new Promise((yes, no) =>
          navigator.geolocation.getCurrentPosition(yes, no, options),
        );
    origin = p.coords;
    const pos = [origin.latitude, origin.longitude];
    here?.remove();
    here = L.circleMarker(pos, { radius: 7, color: "#186cca" }).addTo(map);
    map.setView(pos, 16);
    render();
  } catch {
    $("hint").textContent = t(
      "Location unavailable. Choose a city or pan the map.",
      "定位不可用，可选城市或拖动地图。",
    );
  } finally {
    $("locate").disabled = false;
  }
};
render();
if ("serviceWorker" in navigator && !window.Capacitor?.isNativePlatform())
  navigator.serviceWorker.register("./sw.js");
