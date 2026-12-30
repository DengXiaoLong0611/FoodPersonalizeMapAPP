// 只检查会给别人看的内容：昵称、头像、已共享店铺的名称地址、用餐评价和照片。
// 私人备注、菜单和收藏照片只有本人能看，不送检。
const crypto = require("crypto");
const RETRY = 35 * 60000; // 微信最晚 30 分钟推送图片结果
const digest = (image) =>
  crypto.createHash("sha256").update(image).digest("hex");
function refuse(message, definitive) {
  return Object.assign(new Error(message), { definitive });
}
function create(cloud, db, read) {
  const checks = db.collection("media_checks");
  const drop = (fileID) =>
    fileID
      ? cloud.deleteFile({ fileList: [fileID] }).catch(() => {})
      : undefined;
  async function status(image) {
    if (!image) return "";
    const row = await read(checks.doc(digest(image)));
    return row ? row.status : "none";
  }
  return {
    status,
    // scene: 1 资料，2 评论，4 社交日志
    async text(openid, scene, content) {
      if (!content.trim()) return;
      let suggest;
      try {
        const reply = await cloud.openapi.security.msgSecCheck({
          openid,
          scene,
          version: 2,
          content,
        });
        suggest = reply?.result?.suggest;
      } catch (error) {
        console.error("文字检查失败", error.errCode, error.errMsg);
      }
      if (suggest === "pass") return;
      if (suggest === "risky" || suggest === "review")
        throw refuse("这段文字没有通过内容安全检查，请换个说法", true);
      // 没拿到结论时不放行，也不当作已拒绝，用户可以重试。
      throw refuse("内容安全检查暂时不可用，请稍后重试", false);
    },
    // 图片结果由微信稍后推送。通过之前只有本人能看到。
    async image(openid, scene, image) {
      if (!image) return;
      const id = digest(image);
      const row = await read(checks.doc(id));
      if (row?.status === "pass") return;
      if (row?.status === "reject")
        throw refuse("这张图片没有通过内容安全检查，请换一张", true);
      if (row?.status === "pending" && Date.now() - row.at < RETRY) return;
      let fileID = "";
      try {
        ({ fileID } = await cloud.uploadFile({
          cloudPath:
            "moderation/" + crypto.randomBytes(16).toString("hex") + ".jpg",
          fileContent: Buffer.from(image, "base64"),
        }));
        const { fileList } = await cloud.getTempFileURL({ fileList: [fileID] });
        const reply = await cloud.openapi.security.mediaCheckAsync({
          openid,
          scene,
          version: 2,
          mediaType: 2,
          mediaUrl: fileList[0].tempFileURL,
        });
        const trace = reply.traceId || reply.trace_id;
        if (typeof trace !== "string" || !trace) throw Error("缺少任务编号");
        await checks.doc(id).set({
          data: { status: "pending", trace, fileID, at: Date.now() },
        });
      } catch (error) {
        console.error("图片送检失败", error.errCode, error.errMsg);
        await drop(fileID);
        throw refuse("图片安全检查暂时不可用，请稍后重试", false);
      }
      await drop(row?.fileID);
    },
    // 微信推送的结果。小程序端也能调用云函数，所以只认从不外传的任务编号。
    async receive(event) {
      const trace = event.trace_id;
      if (typeof trace !== "string" || !trace) return;
      const { data } = await checks.where({ trace }).limit(1).get();
      const row = data[0];
      if (!row || row.status !== "pending") return;
      const suggest = event.errcode === 0 ? event.result?.suggest : "";
      const verdict =
        suggest === "pass"
          ? "pass"
          : suggest === "risky" || suggest === "review"
            ? "reject"
            : "failed";
      await checks.doc(row._id).set({ data: { status: verdict, at: Date.now() } });
      await drop(row.fileID);
    },
  };
}
// 本机双人演示和局域网版不经过微信，不送检。
const local = {
  status: async (image) => (image ? "pass" : ""),
  text: async () => {},
  image: async () => {},
};
module.exports = { create, local };
