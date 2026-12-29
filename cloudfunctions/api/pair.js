const crypto = require("crypto");
const { distance } = require("./domain");
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const token = () => crypto.randomBytes(16).toString("hex");
const hour = 3600000;
function requireValid(ok, message = "绑定已变化，请刷新") {
  if (!ok) throw Object.assign(new Error(message), { definitive: true });
}

// A member owns exactly one document. Both ends change together in a transaction.
module.exports = async function pair(db, read, uid, event) {
  const me = hash(uid);
  const op = event.op;
  const state = await db.runTransaction(async (tx) => {
    const doc = (key) => tx.collection("pair_state").doc(key);
    const member = doc(me);
    const mine = (await read(member)) || {};
    const now = Date.now();
    if (op === "invite" || op === "cancel") {
      requireValid(!mine.peer, "你已有饭搭子");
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
    if (op === "accept") {
      requireValid(!mine.peer, "你已有饭搭子");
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
    if (op === "share") {
      requireValid(
        typeof event.id === "string" &&
          !!event.id &&
          typeof event.enabled === "boolean",
        "请选择店铺",
      );
      const record = await read(tx.collection("restaurants").doc(event.id));
      requireValid(record && record._openid === uid, "只能分享自己的店铺");
      mine.shared = mine.shared.filter((id) => id !== event.id);
      if (event.enabled) mine.shared.push(event.id);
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
    } else requireValid(op === "view", "未知饭搭子操作");
    for (const [row, ref] of [
      [mine, member],
      [peer, other],
    ]) {
      const expired = row.point && row.point.until <= now;
      if (expired) row.point = null;
      if (expired || (row === mine && op !== "view")) {
        row.revision = token();
        const { _id, ...data } = row;
        await ref.set({ data });
      }
    }
    return { bound: true, mine, peer };
  });
  if (op !== "view" || !state.bound)
    return op === "view" || op === "invite" ? state : {};
  const { mine, peer } = state;
  async function shops(owner, ids, own) {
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
        result.push({
          ...shop,
          fromMe: distance(mine.point, shop),
          fromPeer: shop.shared ? distance(peer.point, shop) : null,
        });
      }
      if (own && data.length < 100) break;
    }
    return result;
  }
  const [own, theirs] = await Promise.all([
    shops(uid, mine.shared, true),
    shops(mine.peer, peer.shared, false),
  ]);
  // Restaurant queries run outside the transaction. Discard a snapshot if
  // either member withdrew consent while those queries were in flight.
  await db.runTransaction(async (tx) => {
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
  });
  const stamp = (p) => (p ? { at: p.at, until: p.until } : null);
  return {
    bound: true,
    session: mine.session,
    now: Date.now(),
    mine: stamp(mine.point),
    peer: stamp(peer.point),
    apart: distance(mine.point, peer.point),
    shops: own.concat(theirs),
  };
};
