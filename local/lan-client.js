import { request, startLan, refresh } from "./duo.js";
const byId = (id) => document.getElementById(id);
const join = byId("join"),
  card = byId("card"),
  ticket = byId("ticket"),
  info = byId("invite-card"),
  settings = byId("settings");
const codeFrom = (text) => text.trim().split("#").pop();
let code = codeFrom(location.hash),
  state = {},
  running = false;
if (code) history.replaceState(null, "", "/");
document.body.classList.add("lan");
function face(person) {
  const box = document.createElement("div");
  box.className = "identity";
  const img = document.createElement("div");
  img.className = "avatar";
  const role = person.character === "zelda" ? "princess" : "hero";
  img.style.backgroundImage =
    "url(" + (person.avatar || "/assets/" + role + "-moods.jpg") + ")";
  if (person.avatar) img.style.backgroundSize = "cover";
  const label = document.createElement("b");
  label.textContent = person.nickname;
  box.append(img, label);
  return box.outerHTML;
}
function faces(r, middle) {
  return face(r.self) + (r.partner ? middle + face(r.partner) : "");
}
function edit(profile, joining) {
  card.reset();
  card.hidden = false;
  card.nickname.value = profile?.nickname || "";
  card.character.value = profile?.character || (joining ? "zelda" : "link");
  byId("save").textContent = joining ? "保存并确认绑定" : "保存名片";
  byId("backCard").hidden = !joining && !state.configured;
}
async function action(op, args = {}) {
  try {
    await request(null, op, args);
    await refresh();
  } catch (e) {
    alert(e.message);
  }
}
function sync(r) {
  state = r;
  settings.hidden = !r.configured;
  if (!r.configured && card.hidden) edit(null, false);
  if (r.bound) {
    ticket.replaceChildren();
    return;
  }
  if (!r.owner) {
    ticket.innerHTML = "<p>已解绑，可重新打开主机发来的新邀请链接。</p>";
    return;
  }
  if (!r.configured) return;
  const stamp = r.code || "none";
  if (ticket.dataset.stamp === stamp && ticket.childElementCount) return;
  ticket.dataset.stamp = stamp;
  ticket.innerHTML = r.code
    ? '<h2>请伙伴用手机浏览器扫码</h2><img alt="一次性邀请二维码"><p></p><input readonly aria-label="邀请链接"><input readonly aria-label="邀请码"><button id="cancel">撤销邀请</button>'
    : "<h2>邀请你的伙伴</h2><p>让对方连接同一个 Wi-Fi，再扫码或粘贴邀请链接。请私下发送，仅限一人使用。</p>";
  if (r.code) {
    ticket.querySelector("img").src = r.qr;
    ticket.querySelector("p").textContent =
      "一次有效，" +
      new Date(r.until).toLocaleTimeString() +
      " 到期。请勿发到群聊。";
    const [link, raw] = ticket.querySelectorAll("input");
    link.value = r.link;
    raw.value = r.code;
    for (const input of [link, raw]) input.onclick = () => input.select();
    byId("cancel").onclick = () => action("cancel");
  }
  const generate = document.createElement("button");
  generate.className = "primary";
  generate.textContent = r.code ? "换一个邀请码" : "生成邀请二维码";
  generate.onclick = () => action("invite");
  ticket.append(generate);
}
async function start() {
  if (!running) {
    running = true;
    await startLan({
      faces,
      sync,
      offline: () => {
        ticket.replaceChildren();
        document.querySelector("article .people").replaceChildren();
      },
    });
  } else await refresh();
}
settings.onclick = () => edit(state.self, false);
byId("backCard").onclick = () => {
  card.hidden = true;
  info.replaceChildren();
  if (code) {
    code = "";
    join.hidden = false;
  }
};
async function preview() {
  try {
    const { inviter } = await request(null, "preview", { code });
    info.innerHTML =
      "<h2>邀请你成为伙伴</h2>" +
      face(inviter) +
      "<p>请先确认这是你认识的人。</p>";
    join.hidden = true;
    edit(state.self, true);
  } catch (e) {
    alert(e.message);
    join.hidden = false;
    code = "";
  }
}
join.onsubmit = (e) => {
  e.preventDefault();
  code = codeFrom(join.code.value);
  preview();
};
async function avatar(file) {
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const side = Math.min(img.width, img.height);
  c.getContext("2d").drawImage(
    img,
    (img.width - side) / 2,
    (img.height - side) / 2,
    side,
    side,
    0,
    0,
    128,
    128,
  );
  img.close();
  return c.toDataURL("image/jpeg", 0.72);
}
card.onsubmit = async (e) => {
  e.preventDefault();
  byId("save").disabled = true;
  try {
    const profile = {
      nickname: card.nickname.value.trim(),
      character: card.character.value,
      avatar: card.clear.checked
        ? ""
        : card.portrait.files.length
          ? await avatar(card.portrait.files[0])
          : state.self?.avatar || "",
    };
    await request(null, code ? "join" : "card", { profile, code });
    code = "";
    card.hidden = true;
    info.replaceChildren();
    join.hidden = true;
    await start();
  } catch (err) {
    alert(err.message);
  } finally {
    byId("save").disabled = false;
  }
};
try {
  const res = await fetch("/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"op":"view"}',
  });
  const initial = await res.json();
  if (initial.error) throw Error(initial.error);
  if (!initial.needsInvite) state = initial;
  if (code && !initial.owner && !initial.bound) await preview();
  else if (initial.needsInvite) join.hidden = false;
  else {
    code = "";
    await start();
  }
} catch (e) {
  info.textContent = "无法连接主机，请检查 Wi-Fi 后刷新。";
}
