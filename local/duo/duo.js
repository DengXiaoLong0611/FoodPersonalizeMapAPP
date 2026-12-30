const names = { hero: "小勇者", princess: "小公主" };
const escapeText = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const dist = (m) =>
  m == null ? "—" : m < 1000 ? m + " m" : (m / 1000).toFixed(1) + " km";
const about = (m) => (m == null ? "—" : "约 " + dist(m));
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
    return false;
  }
  await refresh();
  return true;
}
channel.onmessage = refresh;
const meal = document.querySelector("#meal"),
  photo = document.querySelector("#photo");
const form = meal.querySelector("form");
document.querySelector("#back").onclick = () => meal.close();
photo.querySelector("button").onclick = () => photo.close();
photo.onclose = () => photo.querySelector("img").removeAttribute("src");
function mealLine(v, own) {
  if (!v) return "";
  return (
    "<div>" +
    (own ? "我" : "伙伴") +
    " · " +
    escapeText(v.date) +
    "　" +
    escapeText(v.review) +
    (v.hasPhoto ? btn(own ? "myPhoto" : "theirPhoto", "看照片") : "") +
    "</div>"
  );
}
async function showPhoto(user, session, id, own) {
  try {
    const result = await request(user, "photo", { session, id, own });
    photo.querySelector("img").src = "data:image/jpeg;base64," + result.photo;
    photo.showModal();
  } catch (e) {
    notice(e.message);
  }
}
function editMeal(user, session, s) {
  form.reset();
  const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  form.day.max = today;
  form.day.value = s.visit?.date || today;
  form.review.value = s.visit?.review || "";
  const remove = document.querySelector("#remove");
  remove.hidden = !s.visit;
  remove.onclick = async () => {
    if (
      confirm("删除我的用餐记录？") &&
      (await update(user, "visit", { id: s._id, session, remove: true }))
    )
      meal.close();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const fields = {
        session,
        id: s._id,
        date: form.day.value,
        review: form.review.value,
      };
      if (form.clear.checked) fields.photo = "";
      else if (form.picture.files.length) {
        const img = await createImageBitmap(form.picture.files[0]);
        const c = document.createElement("canvas"),
          scale = Math.min(1, 240 / Math.max(img.width, img.height));
        c.width = Math.max(1, img.width * scale);
        c.height = Math.max(1, img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        img.close();
        fields.photo = c.toDataURL("image/jpeg", 0.65).split(",")[1];
      }
      if (await update(user, "visit", fields)) meal.close();
      else alert("保存失败，请检查日期、照片与绑定状态。");
    } catch {
      alert("请选择有效图片");
    }
  };
  meal.showModal();
}
const district = fetch("/districts").then((r) => r.json());
export function panel(user, lan = null) {
  const root = document.createElement("article");
  root.className = user;
  document.querySelector("main").append(root);
  root.innerHTML =
    '<div class="people"></div><div class="banner"></div><section><div class="tabs"></div><div class="spread"><div class="atlas"><div class="map"></div><div class="row tools"></div></div><div class="results"><div class="dinner"></div><div class="list"></div></div></div></section>';
  function people(r) {
    const middle =
      '<div class="apart"><strong>' +
      (r.bound ? about(r.apart) : "♡") +
      "</strong><small>" +
      (r.bound ? "两人直线距离" : "等待绑定") +
      "</small></div>";
    if (lan) return lan.faces(r, middle);
    const avatar = (id) =>
      '<button class="person ' +
      id +
      '" data-op="' +
      id +
      '" aria-pressed="' +
      (user === id) +
      '"><div class="avatar" style="background-image:url(/assets/' +
      id +
      '-moods.jpg)"></div><span>' +
      names[id] +
      "<small>" +
      (id === user ? "当前身份" : "切换身份") +
      "</small></span></button>";
    return avatar("hero") + middle + avatar("princess");
  }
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
  const resize = new ResizeObserver(() => {
    if (state.bound && !mode && !el("section").hidden) {
      lastBounds = "";
      render();
    }
  });
  resize.observe(el(".map"));
  const act = (op, args) =>
    update(user, op, { session: state.session, ...args });
  function render() {
    const r = state;
    el(".people").innerHTML = people(r);
    if (lan) {
      lan.sync(r);
    }
    el("section").hidden = !r.bound;
    if (!r.bound) {
      layer.clearLayers();
      el(".list").innerHTML = "";
      el(".banner").innerHTML = r.incoming
        ? "<strong>收到伙伴的邀请</strong><nav>" +
          btn("accept", "接受邀请") +
          "</nav>"
        : r.pending
          ? "已发出邀请。点另一位的头像，切换身份接受邀请。<nav>" +
            btn("cancel", "撤销邀请") +
            "</nav>"
          : "选一位伙伴，分享想去的餐厅。<nav>" +
            btn("invite", "邀请对方") +
            "</nav>";
      if (lan) el(".banner").hidden = true;
      tab = 0;
      mode = "";
      return;
    }
    el(".banner").hidden = false;
    map.invalidateSize({ pan: false });
    el(".banner").innerHTML =
      "<small>出发点有效 1 小时 · " +
      (r.mine ? "我已设置" : "我未设置") +
      " / " +
      (r.peer ? "伙伴已设置" : "伙伴未设置") +
      "</small><nav>" +
      btn("pick", r.mine ? "更换出发点" : "设置出发点") +
      (r.mine ? btn("stop", "停止分享") : "") +
      btn("leave", "解绑") +
      "</nav>";
    const best = r.shops.find((s) => s._id === r.pick);
    el(".dinner").innerHTML = best
      ? "<b>今晚吃什么　·　" +
        escapeText(best.name) +
        "</b><br>距我 " +
        dist(best.fromMe) +
        "　距伙伴 " +
        about(best.fromPeer) +
        "<br><small>按两人中更远的距离从小到大推荐，同分时选距离差更小的店。</small>"
      : "今晚吃什么？共享店铺并设置两个出发点后即可推荐。";
    el(".tabs").innerHTML = ["共同地图", "我的店", "伙伴的店", "都想吃", "吃过"]
      .map((t, i) => btn("tab" + i, t, tab === i ? "active" : ""))
      .join("");
    el(".map").classList.toggle("picking", !!mode);
    el(".tools").innerHTML = mode
      ? "<b>点击地图选择" +
        (mode === "add" ? "店址" : "出发点") +
        "</b>" +
        btn("cancelPick", "取消")
      : (lan
          ? "<small>蓝色 · 我　粉色 · 伙伴</small>"
          : "<small>蓝色 · 小勇者　粉色 · 小公主</small>") +
        btn("add", "＋ 记一家店");
    const list = r.shops.filter((s) =>
      tab === 0
        ? s.shared
        : tab === 1
          ? s.own
          : tab === 2
            ? !s.own
            : tab === 3
              ? s.together
              : s.visited,
    );
    list.sort((a, b) => a._id.localeCompare(b._id));
    const boundsKey = JSON.stringify(
      list.map((s) => [s.latitude, s.longitude]),
    );
    if (boundsKey !== lastBounds && list.length) {
      map.fitBounds(
        list.map((s) => [s.latitude, s.longitude]),
        { padding: [58, 58], maxZoom: 14, animate: false },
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
            (s.own ? (s.shared ? "我已分享" : "仅自己") : "伙伴分享") +
            "</small></div>距我 " +
            dist(s.fromMe) +
            (s.shared ? "　距伙伴 " + about(s.fromPeer) : "") +
            "<nav>" +
            btn("focus", "看位置") +
            (s.shared
              ? btn("wish", s.wish ? "取消想吃" : "♡ 想吃") +
                btn("visit", s.visit ? "编辑记录" : "一起吃过")
              : "") +
            (s.own
              ? btn("share", s.shared ? "撤回共享" : "分享给伙伴", "primary")
              : "") +
            "</nav>" +
            (s.together
              ? "<b>两个人都想吃</b>"
              : s.peerWish
                ? "伙伴想吃这家"
                : "") +
            mealLine(s.visit, true) +
            mealLine(s.peerVisit, false) +
            "</div>"
          );
        })
        .join("") ||
      (tab === 3
        ? "<p>两人都点过想吃的店会显示在这里。</p>"
        : tab === 4
          ? "<p>还没有用餐记录。</p>"
          : "<p>还没有店铺，去「我的店」挑一家分享吧。</p>");
  }
  map.on("click", ({ latlng }) => {
    if (!mode) return;
    const point = { latitude: latlng.lat, longitude: latlng.lng };
    if (mode === "add") {
      const name = prompt(lan ? "店铺名称" : "给这家示例店起个名字");
      if (!name) return;
      tab = 1;
      act("add", { name, ...point });
    } else if (confirm("分享选定出发点的距离一小时？")) act("point", { point });
    mode = "";
    render();
  });
  root.onclick = (e) => {
    const op = e.target.closest("button")?.dataset.op;
    if (!op) return;
    if (!lan && Object.hasOwn(names, op)) {
      if (user === op) return;
      user = op;
      root.className = user;
      mode = "";
      tab = 0;
      lastBounds = "";
      state = {};
      el("section").hidden = true;
      el(".banner").textContent = "正在切换…";
      meal.close();
      photo.close();
      history.replaceState(null, "", "#" + user);
      refresh();
      return;
    }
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
    else if (op === "wish") act(op, { id: s._id, enabled: !s.wish });
    else if (op === "visit") editMeal(user, state.session, s);
    else if (op === "myPhoto" || op === "theirPhoto")
      showPhoto(user, state.session, s._id, op === "myPhoto");
    else if (op === "share") {
      if (
        !s.shared ||
        confirm("将清除此店双方心愿、记录和共享缩略图，确认撤回？")
      )
        act(op, { id: s._id, enabled: !s.shared });
    } else if (op === "stop") act("point", { point: null });
    else if (op === "accept") act(op, { code: state.incoming });
    else if (
      op !== "leave" ||
      confirm("解绑会清除双方心愿、用餐记录和共享缩略图，确认解绑？")
    )
      act(op);
  };
  return {
    async load() {
      const n = ++generation;
      try {
        const next = await request(user, "view");
        if (n !== generation) return;
        if (lan && state.session !== next.session) {
          tab = 0;
          mode = "";
          photo.close();
          meal.close();
        }
        state = next;
        render();
      } catch (e) {
        if (n !== generation) return;
        if (lan) lan.offline();
        notice(e.message);
        el("section").hidden = true;
        el(".banner").textContent = "服务未连接";
      }
    },
  };
}
export async function startLan(adapter) {
  panels.push(panel("hero", adapter));
  await refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 5000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
}
export { request, refresh };
if (document.getElementById("sample")) {
  panels.push(panel(Object.hasOwn(names, role) ? role : "hero"));
  for (const id of ["sample", "start"])
    document.getElementById(id).onclick = () => {
      if (confirm("清空本次模拟记录并重新开始？"))
        update("hero", "reset", { ready: id === "sample" });
    };
  await refresh();
  setInterval(refresh, 30000);
}
