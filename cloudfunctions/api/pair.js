const identity = require("./identity");
const { local } = require("./safety");
const crypto = require("crypto");
const { distance } = require("./domain");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const token = () => crypto.randomBytes(16).toString("hex");
const hour = 3600000;
// 先把出发点归到约 500 米的格子再算距离。只对结果取整不够：
// 伙伴可以放很多店、反复移动自己，从取整的分界处反推出精确位置。
const CELL = 0.005;
const snap = (p) =>
  p && {
    latitude: Math.round(p.latitude / CELL) * CELL,
    longitude: Math.round(p.longitude / CELL) * CELL,
  };
const coarse = (m) =>
  m === null ? null : Math.max(500, Math.round(m / 500) * 500);
function requireValid(ok, message = "绑定已变化，请刷新") {
  if (!ok) throw Object.assign(new Error(message), { definitive: true });
}

function clearShop(row, id) {
  row.wishes = (row.wishes || []).filter((value) => value !== id);
  if (row.visits) delete row.visits[hash(id)];
}
const shopText = (shop) =>
  [shop.name, shop.address, shop.category].filter(Boolean).join("\n");
function validateVisit({ date, review, photo = "" }, now) {
  const today = new Date(now + 8 * hour).toISOString().slice(0, 10);
  requireValid(
    typeof date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date) &&
      date <= today,
    "请选择有效的用餐日期",
  );
  requireValid(
    typeof review === "string" && review.length <= 100,
    "评价限 100 字",
  );
  requireValid(
    typeof photo === "string" &&
      photo.length <= 48000 &&
      (!photo ||
        (/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(photo) &&
          Buffer.from(photo, "base64").subarray(-2).toString("hex") ===
            "ffd9")),
    "请使用较小的 JPEG 照片",
  );
}
// 网络检查放在事务外，事务里再确认绑定和内容没有变化。
async function screen(db, read, uid, event, safety) {
  const { op, id } = event;
  const adding = op === "visit" && event.remove !== true;
  const sharing = op === "share" && event.enabled === true;
  if (!adding && !sharing) return "";
  const member = await read(db.collection("pair_state").doc(hash(uid)));
  requireValid(member?.peer && event.session === member.session);
  if (adding) {
    validateVisit(event, Date.now());
    await safety.text(uid, 2, event.review);
    await safety.image(uid, 2, event.photo || "");
    return "";
  }
  requireValid(typeof id === "string" && !!id, "请选择店铺");
  const record = await read(db.collection("restaurants").doc(id));
  requireValid(record && record._openid === uid, "只能分享自己的店铺");
  const text = shopText(record);
  await safety.text(uid, 4, text);
  return text;
}
// A member owns exactly one document. Both ends change together in a transaction.
module.exports = async function pair(
  db,
  read,
  uid,
  event,
  safety = local,
) {
  const screened = await screen(db, read, uid, event, safety);
  const me = hash(uid);
  const op = event.op;
  const state = await db.runTransaction(async (tx) => {
    const doc = (key) => tx.collection("pair_state").doc(key);
    const member = doc(me);
    const mine = (await read(member)) || {};
    const now = Date.now();
    if (op === "invite" || op === "cancel") {
      requireValid(!mine.peer, "你已有伙伴");
      if (mine.pending) await doc(mine.pending).remove();
      if (op === "cancel") {
        await member.set({ data: { pending: null } });
        return {};
      }
      const code = token();
      const pending = "i" + hash(code);
      await doc(pending).set({ data: { owner: uid, until: now + hour } });
      await member.set({ data: { pending, until: now + hour } });
      return { code, until: now + hour };
    }
    if (op === "accept" || op === "preview") {
      requireValid(!mine.peer, "你已有伙伴");
      requireValid(
        typeof event.code === "string" && /^[a-f0-9]{32}$/.test(event.code),
        "邀请码格式不正确",
      );
      const key = "i" + hash(event.code);
      const invite = await read(doc(key));
      requireValid(invite && invite.until > now, "邀请已失效，请重新邀请");
      requireValid(invite.owner !== uid, "不能接受自己的邀请");
      const other = doc(hash(invite.owner));
      const owner = await read(other);
      requireValid(owner && !owner.peer && owner.pending === key);
      if (op === "preview")
        return { inviter: await identity.lookup(tx, read, invite.owner, safety) };
      const session = token();
      if (mine.pending) await doc(mine.pending).remove();
      await doc(key).remove();
      await member.set({ data: { peer: invite.owner, session, shared: [] } });
      await other.set({ data: { peer: uid, session, shared: [] } });
      return {};
    }
    if (!mine.peer && op === "view")
      return { bound: false, pending: !!mine.pending && mine.until > now };
    requireValid(
      mine.peer && (op === "view" || event.session === mine.session),
    );
    const other = doc(hash(mine.peer));
    const peer = await read(other);
    requireValid(peer && peer.peer === uid && peer.session === mine.session);
    if (op === "leave") {
      await member.remove();
      await other.remove();
      return {};
    }
    let peerChanged = false;
    if (["wish", "visit", "photo"].includes(op)) {
      requireValid(
        typeof event.id === "string" && event.id.length > 0,
        "请选择店铺",
      );
      const record = await read(tx.collection("restaurants").doc(event.id));
      requireValid(
        record &&
          ((record._openid === uid && mine.shared.includes(event.id)) ||
            (record._openid === mine.peer && peer.shared.includes(event.id))),
        "该店未共享",
      );
      const key = hash(event.id);
      if (op === "wish") {
        requireValid(typeof event.enabled === "boolean", "请选择心愿状态");
        mine.wishes = (mine.wishes || []).filter((id) => id !== event.id);
        if (event.enabled) mine.wishes.push(event.id);
      } else if (op === "photo") {
        const owner = event.own ? mine : peer;
        const photo = owner.visits?.[key]?.photo;
        requireValid(photo, "照片已撤回");
        requireValid(
          event.own || (await safety.status(photo)) === "pass",
          "照片还在审核，暂时看不了",
        );
        return { photo };
      } else {
        mine.visits = mine.visits || {};
        if (event.remove === true) delete mine.visits[key];
        else {
          const { date, review } = event;
          const photo =
            event.photo === undefined
              ? mine.visits[key]?.photo || ""
              : event.photo;
          mine.visits[key] = { date, review: review.trim(), photo };
          requireValid(
            Buffer.byteLength(JSON.stringify(mine.visits)) < 600000,
            "照片空间已满，请先移除旧照片",
          );
        }
      }
    } else if (op === "share") {
      requireValid(
        typeof event.id === "string" &&
          !!event.id &&
          typeof event.enabled === "boolean",
        "请选择店铺",
      );
      const record = await read(tx.collection("restaurants").doc(event.id));
      requireValid(record && record._openid === uid, "只能分享自己的店铺");
      requireValid(
        !event.enabled || shopText(record) === screened,
        "店铺刚刚有改动，请再分享一次",
      );
      mine.shared = mine.shared.filter((id) => id !== event.id);
      if (event.enabled) mine.shared.push(event.id);
      else {
        for (const row of [mine, peer]) {
          clearShop(row, event.id);
        }
        peerChanged = true;
      }
    } else if (op === "point") {
      const p = event.point;
      requireValid(
        p === null ||
          (p &&
            Number.isFinite(p.latitude) &&
            Number.isFinite(p.longitude) &&
            p.latitude >= 18 &&
            p.latitude <= 54 &&
            p.longitude >= 73 &&
            p.longitude <= 136),
        "请选择有效出发点",
      );
      mine.point = p && {
        latitude: p.latitude,
        longitude: p.longitude,
        at: now,
        until: now + hour,
      };
    } else requireValid(op === "view", "未知伙伴操作");
    for (const [row, ref] of [
      [mine, member],
      [peer, other],
    ]) {
      const expired = row.point && row.point.until <= now;
      if (expired) row.point = null;
      if (expired || peerChanged || (row === mine && op !== "view")) {
        row.revision = token();
        const { _id, ...data } = row;
        await ref.set({ data });
      }
    }
    return { bound: true, mine, peer };
  });
  if (op !== "view" || !state.bound)
    return op === "preview" ||
      op === "view" ||
      op === "photo" ||
      op === "invite"
      ? state
      : {};
  const { mine, peer } = state;
  const myArea = snap(mine.point);
  const peerArea = snap(peer.point);
  const verdicts = new Map();
  await Promise.all(
    [mine, peer]
      .flatMap((row) => Object.values(row.visits || {}))
      .filter((visit) => visit.photo)
      .map(async ({ photo }) =>
        verdicts.set(photo, await safety.status(photo)),
      ),
  );
  async function loadShops(owner, ids, own) {
    const result = [];
    // Fetch only the fields shown on this map. Private notes and files stay private.
    const fields = {
      name: true,
      address: true,
      category: true,
      latitude: true,
      longitude: true,
      _id: true,
    };
    const shared = new Set(ids);
    for (let offset = 0; ; offset += 100) {
      const query = { _openid: owner };
      if (!own) {
        const batch = ids.slice(offset, offset + 100);
        if (!batch.length) break;
        query._id = db.command.in(batch);
      }
      let q = db
        .collection("restaurants")
        .where(query)
        .field(fields)
        .orderBy("_id", "asc");
      if (own) q = q.skip(offset);
      const { data } = await q.limit(100).get();
      for (const {
        _id,
        name,
        address,
        category,
        latitude,
        longitude,
      } of data) {
        if (!own && !shared.has(_id)) continue;
        const shop = {
          _id,
          name,
          address,
          category,
          latitude,
          longitude,
          own,
          shared: shared.has(_id),
        };
        const visit = (row) => {
          const v = row.visits?.[hash(_id)];
          if (!v) return null;
          const passed = verdicts.get(v.photo) === "pass";
          return {
            date: v.date,
            review: v.review,
            hasPhoto: !!v.photo && (row === mine || passed),
            ...(row === mine && v.photo && !passed
              ? { photoStatus: verdicts.get(v.photo) }
              : {}),
          };
        };
        if (shop.shared) {
          shop.wish = !!mine.wishes?.includes(_id);
          shop.peerWish = !!peer.wishes?.includes(_id);
          shop.together = shop.wish && shop.peerWish;
          shop.visit = visit(mine);
          shop.peerVisit = visit(peer);
          shop.visited = !!(shop.visit || shop.peerVisit);
        }
        result.push({
          ...shop,
          fromMe: distance(mine.point, shop),
          fromPeer: shop.shared ? coarse(distance(peerArea, shop)) : null,
        });
      }
      if (own && data.length < 100) break;
    }
    return result;
  }
  const [own, theirs] = await Promise.all([
    loadShops(uid, mine.shared, true),
    loadShops(mine.peer, peer.shared, false),
  ]);
  // Restaurant queries run outside the transaction. Discard a snapshot if
  // either member withdrew consent while those queries were in flight.
  const profiles = await db.runTransaction(async (tx) => {
    const members = tx.collection("pair_state");
    for (const [id, snapshot] of [
      [me, mine],
      [hash(mine.peer), peer],
    ]) {
      const current = await read(members.doc(id));
      requireValid(
        current &&
          current.session === snapshot.session &&
          current.revision === snapshot.revision &&
          (!current.point || current.point.until > Date.now()),
        "共享内容已更新，请刷新",
      );
    }
    return {
      self: await await identity.own(
        await read(tx.collection("users").doc(me)),
        safety,
      ),
      partner: await identity.lookup(tx, read, mine.peer, safety),
    };
  });
  const shops = own.concat(theirs);
  // Same answer for both accounts, even when their lists arrive in opposite order.
  // Ranked by area too, so the order cannot reveal an exact point.
  const ranked = shops
    .filter((s) => s.shared && myArea && peerArea)
    .map((s) => {
      const ends = [distance(myArea, s), distance(peerArea, s)];
      return {
        _id: s._id,
        far: Math.max(...ends),
        gap: Math.abs(ends[0] - ends[1]),
      };
    })
    .sort(
      (a, b) => a.far - b.far || a.gap - b.gap || a._id.localeCompare(b._id),
    );
  const stamp = (p) => (p ? { at: p.at, until: p.until } : null);
  return {
    bound: true,
    ...profiles,
    session: mine.session,
    now: Date.now(),
    mine: stamp(mine.point),
    peer: stamp(peer.point),
    apart: coarse(distance(myArea, peerArea)),
    shops,
    pick: ranked[0]?._id || null,
  };
};

module.exports.shopText = shopText;
module.exports.isShared = async function (source, read, uid, id) {
  const mine = await read(source.collection("pair_state").doc(hash(uid)));
  return !!mine?.shared?.includes(id);
};

// Called by the owner-only restaurant delete transaction before deleting the record.
module.exports.removeShop = async function (tx, read, uid, id) {
  const members = tx.collection("pair_state");
  const ref = members.doc(hash(uid));
  const mine = await read(ref);
  if (!mine?.shared?.includes(id)) return;
  const other = members.doc(hash(mine.peer));
  const peer = await read(other);
  requireValid(peer && peer.peer === uid && mine.session === peer.session);
  mine.shared = mine.shared.filter((value) => value !== id);
  for (const [row, doc] of [
    [mine, ref],
    [peer, other],
  ]) {
    clearShop(row, id);
    const { _id, ...data } = row;
    await doc.set({ data: { ...data, revision: token() } });
  }
};
