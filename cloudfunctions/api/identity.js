const crypto = require("crypto");
const { local } = require("./safety");
const body = (avatar) => (avatar || "").split(",")[1] || "";
const key = (uid) => crypto.createHash("sha256").update(uid).digest("hex");
function card(row) {
  const character = row?.character === "zelda" ? "zelda" : "link";
  return {
    nickname: row?.nickname || (character === "link" ? "小勇者" : "小公主"),
    avatar: row?.avatar || "",
    character,
  };
}
// 本人看到自己的头像和审核状态，别人只看到通过审核的头像。
async function own(row, safety = local) {
  const result = card(row);
  return { ...result, avatarStatus: await safety.status(body(result.avatar)) };
}
async function lookup(tx, read, uid, safety = local) {
  const result = card(await read(tx.collection("users").doc(key(uid))));
  if ((await safety.status(body(result.avatar))) !== "pass") result.avatar = "";
  return result;
}
async function save(db, read, uid, fields, safety = local) {
  const { character, nickname, avatar } = fields;
  if (!["link", "zelda"].includes(character)) throw Error("请选择有效角色");
  const edit = nickname !== undefined || avatar !== undefined;
  if (edit) {
    if (
      typeof nickname !== "string" ||
      !nickname.trim() ||
      nickname.length > 30 ||
      /[\x00-\x1f]/.test(nickname)
    )
      throw Error("请填写 1 至 30 字昵称");
    if (
      typeof avatar !== "string" ||
      avatar.length > 32000 ||
      (avatar &&
        (!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(avatar) ||
          Buffer.from(avatar.split(",")[1], "base64")
            .subarray(-2)
            .toString("hex") !== "ffd9"))
    )
      throw Error("请选择较小的 JPEG 头像");
    await safety.text(uid, 1, nickname);
    await safety.image(uid, 1, body(avatar));
  }
  const saved = await db.runTransaction(async (tx) => {
    const ref = tx.collection("users").doc(key(uid));
    const { _id, ...data } = (await read(ref)) || {};
    if (edit) Object.assign(data, { nickname: nickname.trim(), avatar });
    Object.assign(data, { _openid: uid, updatedAt: Date.now(), character });
    await ref.set({ data });
    return data;
  });
  return own(saved, safety);
}
module.exports = { card, own, lookup, save };
