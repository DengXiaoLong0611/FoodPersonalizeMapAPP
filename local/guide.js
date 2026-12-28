// Self-contained print view. No scripts, private photos, recovery codes or
// third-party requests, even when saved as a PDF.
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function guide(records, sample = false) {
  const sections = ["link", "zelda"]
    .map((profile) => {
      const rows = records.filter((row) => row.profile === profile);
      if (!rows.length) return "";
      return `<section><h2>${profile === "link" ? "小勇者" : "小公主"} · ${rows.length} 家</h2>
      ${rows
        .map(
          (
            r,
            i,
          ) => `<article><small>${String(i + 1).padStart(2, "0")}　${escape(r.category)}　${"♥".repeat(r.likeLevel)}</small>
      <h3>${escape(r.name)}</h3>
      <div>${escape(r.address || "未填写地址")} · ${r.latitude.toFixed(5)}, ${r.longitude.toFixed(5)}</div>
      <ul>${r.dishes.map((d) => `<li><strong>${escape(d.name)}</strong>　${escape(d.price)} ${escape(d.note)}</li>`).join("")}</ul>
      <p>${escape(r.note)}</p></article>`,
        )
        .join("")}</section>`;
    })
    .join("");
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>我的美食手册 · 饭饭小地图</title>
  <style>body{max-width:42rem;margin:auto;padding:2rem 6%;font:16px/1.6 system-ui;color:#392929;background:#fffaf1;overflow-wrap:anywhere}
  h1,h2,h3,p{margin:.4em 0}h2{margin-top:1.6em;font-size:1.2rem;break-after:avoid}h3{font-size:1.4rem}
  article{break-inside:avoid;background:white;padding:1.1rem 1.4rem;border:1px solid #ecdcc6;border-radius:18px;margin:1em 0}
  small,a{color:#9a3c53;font-weight:bold}div{font-size:.88rem;color:#745948}p{white-space:pre-wrap}ul{padding-left:1.2em}
  @media print{nav{display:none}body{padding:0;background:white}article{border-radius:0}}</style>
  <nav><a href="/">← 返回地图</a>　用浏览器的「打印」保存为 PDF，分享前请检查地址和备注。</nav>
  <h1>${sample ? "示例 · " : ""}我的美食手册</h1><div>饭饭小地图　/　${records.length} 家收藏　/　WGS-84</div>
  ${sections || "<p>还没有收藏的店铺。</p>"}</html>`;
}
module.exports = { guide };
