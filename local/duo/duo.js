const names = { hero: "小勇者", princess: "小公主" };
const escapeText = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const dist = (m) =>
  m == null ? "—" : m < 1000 ? m + " m" : (m / 1000).toFixed(1) + " km";
const btn = (op, text, cls = "") =>
  '<button class="' + cls + '" data-op="' + op + '">' + text + "</button>";
const role = location.hash.slice(1);
const panels = [];
const channel = new BroadcastChannel("duo");
const statusBox = document.querySelector("#status");
function notice(s) {
  statusBox.textContent = s;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => (statusBox.textContent = ""), 4000);
}
async function request(user, op, args = {}) {
  const res = await fetch("/simulate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user, op, ...args }),
  });
  const state = await res.json();
  if (!res.ok) throw Error(state.error || "操作失败");
  return state;
}
async function refresh() {
  await Promise.all(panels.map((p) => p.load()));
}
async function update(user, op, args) {
  try {
    await request(user, op, args);
    channel.postMessage("changed");
  } catch (e) {
    notice(e.message);
  }
  await refresh();
}
channel.onmessage = refresh;
const district = fetch("/districts").then((r) => r.json());
function panel(user) {
  const root = document.createElement("article");
  root.className = user;
  document.querySelector("main").append(root);
  root.innerHTML =
    '<div class="row"><div class="identity"><div class="avatar" style="background-image:url(/assets/' +
    user +
    '-moods.jpg)"></div><h2>' +
    names[user] +
    '</h2></div><a target="_blank" href="/#' +
    user +
    '">单独打开 ↗</a></div><div class="banner"></div><section><div class="tabs"></div><div class="map"></div><div class="row tools"></div><div class="list"></div></section>';
  const el = (s) => root.querySelector(s);
  const map = L.map(el(".map"), { scrollWheelZoom: false }).setView(
    [22.54, 114.018],
    11,
  );
  const layer = L.layerGroup().addTo(map);
  map.createPane("district").style.zIndex = 150;
  district.then((json) =>
    L.geoJSON(json, {
      interactive: false,
      pane: "district",
      style: {
        weight: 1,
        color: "#b3c8a8",
        fillColor: "#fffaeb",
        fillOpacity: 1,
      },
    })
      .addTo(map)
      .bringToBack(),
  );
  map.attributionControl.addAttribution("区界 DataV GeoAtlas");
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap contributors",
    maxZoom: 18,

    opacity: 0.85,
  }).addTo(map);
  let lastBounds = "",
    tab = 0,
    state = {},
    mode = "",
    generation = 0;
  const act = (op, args) =>
    update(user, op, { session: state.session, ...args });
  function render() {
    const r = state;
    el("section").hidden = !r.bound;
    if (!r.bound) {
      layer.clearLayers();
      el(".list").innerHTML = "";
      el(".banner").innerHTML = r.incoming
        ? "<strong>收到搭子的邀请</strong><nav>" +
          btn("accept", "接受邀请") +
          "</nav>"
        : r.pending
          ? "已发出邀请，等待对方接受。<nav>" +
            btn("cancel", "撤销邀请") +
            "</nav>"
          : "选一位饭搭子，分享想去的餐厅。<nav>" +
            btn("invite", "邀请对方") +
            "</nav>";
      tab = 0;
      mode = "";
      return;
    }
    map.invalidateSize();
    el(".banner").innerHTML =
      '<div class="row"><strong>相距 ' +
      dist(r.apart) +
      "</strong><small>直线距离 · 出发点有效 1 小时</small></div><nav>" +
      btn("pick", r.mine ? "更换出发点" : "设置出发点") +
      (r.mine ? btn("stop", "停止分享") : "") +
      btn("leave", "解绑") +
      "</nav>";
    el(".tabs").innerHTML = ["共同地图", "我的店", "搭子的店"]
      .map((t, i) => btn("tab" + i, t, tab === i ? "active" : ""))
      .join("");
    el(".tools").innerHTML = mode
      ? "<b>点击地图选择" +
        (mode === "add" ? "店址" : "出发点") +
        "</b>" +
        btn("cancelPick", "取消")
      : "<small>蓝色 · 小勇者　粉色 · 小公主</small>" +
        btn("add", "＋ 记一家店");
    const list = r.shops.filter((s) =>
      tab === 0 ? s.shared : tab === 1 ? s.own : !s.own,
    );
    const boundsKey = JSON.stringify(
      list.map((s) => [s.latitude, s.longitude]),
    );
    if (boundsKey !== lastBounds && list.length) {
      map.fitBounds(
        list.map((s) => [s.latitude, s.longitude]),
        { padding: [48, 48], maxZoom: 14, animate: false },
      );
    }
    lastBounds = boundsKey;
    layer.clearLayers();
    el(".list").innerHTML =
      list
        .map((s, i) => {
          const color = s.own === (user === "hero") ? "#abd9fc" : "#ffbbd5";
          const marker = L.marker([s.latitude, s.longitude], {
            icon: L.divIcon({
              className: "",
              iconSize: [30, 30],
              html:
                '<div class="pin" style="background:' +
                color +
                '">' +
                (i + 1) +
                "</div>",
            }),
          }).addTo(layer);
          marker.bindTooltip(escapeText(s.name), {
            permanent: list.length < 4,
            direction: "top",
            offset: [0, -12],
          });
          marker.on("click", () =>
            el('[data-id="' + s._id + '"]').scrollIntoView({
              behavior: "smooth",
              block: "center",
            }),
          );
          return (
            '<div class="shop" data-id="' +
            s._id +
            '"><div class="row"><b>' +
            (i + 1) +
            "　" +
            escapeText(s.name) +
            "</b><small>" +
            escapeText(s.address) +
            " · " +
            (s.own ? (s.shared ? "我已分享" : "仅自己") : "搭子分享") +
            "</small></div>距我 " +
            dist(s.fromMe) +
            (s.shared ? "　距搭子 " + dist(s.fromPeer) : "") +
            "<nav>" +
            btn("focus", "看位置") +
            (s.own
              ? btn("share", s.shared ? "撤回共享" : "分享给搭子", "primary")
              : "") +
            "</nav></div>"
          );
        })
        .join("") || "<p>还没有店铺，去「我的店」挑一家分享吧。</p>";
  }
  map.on("click", ({ latlng }) => {
    if (!mode) return;
    const point = { latitude: latlng.lat, longitude: latlng.lng };
    if (mode === "add") {
      const name = prompt("给这家示例店起个名字");
      if (!name) return;
      tab = 1;
      act("add", { name, ...point });
    } else if (confirm("分享选定出发点的距离一小时？")) act("point", { point });
    mode = "";
    render();
  });
  root.onclick = (e) => {
    const op = e.target.dataset.op;
    if (!op) return;
    const s = state.shops?.find(
      (x) => x._id === e.target.closest(".shop")?.dataset.id,
    );
    if (op.startsWith("tab")) {
      tab = Number(op.slice(3));
      mode = "";
      render();
    } else if (["pick", "add", "cancelPick"].includes(op)) {
      mode = op === "cancelPick" ? "" : op;
      render();
    } else if (op === "focus") map.setView([s.latitude, s.longitude], 14);
    else if (op === "share") act(op, { id: s._id, enabled: !s.shared });
    else if (op === "stop") act("point", { point: null });
    else if (op === "accept") act(op, { code: state.incoming });
    else if (op !== "leave" || confirm("确定解除模拟绑定？")) act(op);
  };
  return {
    async load() {
      const n = ++generation;
      try {
        const next = await request(user, "view");
        if (n !== generation) return;
        state = next;
        render();
      } catch (e) {
        notice(e.message);
        el("section").hidden = true;
        el(".banner").textContent = "服务未连接";
      }
    },
  };
}
for (const user of Object.keys(names))
  if (!Object.hasOwn(names, role) || role === user) panels.push(panel(user));
for (const id of ["sample", "start"])
  document.getElementById(id).onclick = () => {
    if (confirm("清空本次模拟记录并重新开始？"))
      update("hero", "reset", { ready: id === "sample" });
  };
await refresh();
setInterval(refresh, 30000);
