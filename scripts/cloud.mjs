import { request, toast } from "./shared.mjs";
const post = (path, data = {}) =>
  request("/api/" + path, { method: "POST", body: JSON.stringify(data) });
window.compress = async (file) => {
  const img = await createImageBitmap(file),
    canvas = document.createElement("canvas");
  try {
    for (const size of [1440, 1080, 800]) {
      const ratio = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, img.width * ratio);
      canvas.height = Math.max(1, img.height * ratio);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.8),
      );
      if (blob && blob.size <= 512000) return blob;
    }
    throw Error("图片太大，请裁剪再试");
  } finally {
    img.close();
  }
};
try {
  window.bookKey = (await post("session")).account;
  const paid = new URLSearchParams(location.search).has("paid");
  if (paid) history.replaceState(null, "", "/");
  const app = import("./app.mjs");
  document.querySelector("#copy").onclick = async () => {
    try {
      prompt("请私密保存，不要发送给他人", (await post("code")).code);
    } catch (e) {
      toast(e.message);
    }
  };
  document.querySelector("#restore").onclick = async () => {
    const code = prompt("切换前请备份当前恢复码。粘贴要恢复的手帐码");
    if (!code?.trim()) return;
    try {
      await post("session", { code: code.trim() });
      location.reload();
    } catch (e) {
      toast(e.message);
    }
  };
  const { statusReady } = await app;
  let status = await statusReady;
  if (!status) throw Error("导出权限暂不可用，请刷新重试。");
  if (paid) {
    document.querySelector("details.book").open = true;
    for (let i = 0; !status.pro && i < 6; i++) {
      document.querySelector("#purchase").textContent =
        "正在确认付款，请勿重复支付…";
      await new Promise((resolve) => setTimeout(resolve, 2000));
      status = await request("/api/status");
    }
    if (!status.pro) {
      document.querySelector("#purchase").textContent =
        "尚未确认到账，请稍后刷新，勿重复付款。";
      status.checkout = false;
    }
  }
  const purchase = document.querySelector("#purchase");
  if (status.pro)
    purchase.innerHTML =
      '<a href="/api/export/csv">下载 CSV</a> · <a href="/api/export/geojson">下载 GeoJSON</a> · <a href="/api/export/guide" target="_blank" rel="noopener">打印手册 / 存为 PDF</a>';
  else if (status.checkout) {
    purchase.innerHTML =
      '<button class="button primary">' +
      (status.sandbox ? "测试结账 · 不扣款" : "解锁手册和导出 · US$3.99") +
      "</button><p>先收藏一家店并保存恢复码。将前往 Creem，付款方式以收银台为准。</p>";
    purchase.firstChild.onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = "正在打开收银台…";
      try {
        location.assign((await post("checkout")).url);
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
        btn.textContent = label;
      }
    };
  } else if (!paid)
    purchase.textContent = "导出暂未开放，当前不收款。记录、搜索和查看免费。";
} catch (e) {
  document.querySelector("#purchase").textContent =
    "暂时无法确认权益，请稍后刷新。";
  if (!window.bookKey)
    document.querySelector("#storage-status").textContent = "连接失败，请刷新";
  toast(e.message);
}

window.addEventListener("pageshow", (e) => {
  if (e.persisted && document.querySelector("#purchase button:disabled"))
    location.reload();
});
