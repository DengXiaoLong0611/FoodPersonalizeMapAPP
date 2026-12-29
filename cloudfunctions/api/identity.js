const crypto = require("crypto");
const key = (uid) => crypto.createHash("sha256").update(uid).digest("hex");
function card(row) {
  const character = row?.character === "zelda" ? "zelda" : "link";
  return {
    nickname: row?.nickname || (character === "link" ? "小勇者" : "小公主"),
    avatar: row?.avatar || "",
    character,
  };
}
async function lookup(tx, read, uid) {
  return card(await read(tx.collection("users").doc(key(uid))));
}
async function save(db, read, uid, fields) {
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
  }
  return db.runTransaction(async (tx) => {
    const ref = tx.collection("users").doc(key(uid));
    const { _id, ...data } = (await read(ref)) || {};
    if (edit) Object.assign(data, { nickname: nickname.trim(), avatar });
    Object.assign(data, { _openid: uid, updatedAt: Date.now(), character });
    await ref.set({ data });
    return card(data);
  });
}
module.exports = { card, lookup, save };
