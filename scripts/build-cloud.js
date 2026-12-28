const fs = require("node:fs");
const read = (file) => fs.readFileSync(file, "utf8");
const write = (file, value) => fs.writeFileSync("public/" + file, value);
require("./map-assets").install("public/vendor/gl");
fs.cpSync("local/public", "public", { recursive: true });
fs.cpSync("miniprogram/assets", "public/assets", { recursive: true });
fs.cpSync("node_modules/leaflet/dist", "public/vendor/leaflet", {
  recursive: true,
});
write(
  "domain.js",
  "(function(){const module={exports:{}};\n" +
    read("miniprogram/utils/domain.js") +
    "\nwindow.FoodDomain=module.exports;})();",
);
const { guide } = require("../local/guide");
write(
  "sample.html",
  guide(
    [
      {
        profile: "link",
        name: "街角牛肉粉（示例）",
        category: "面馆",
        likeLevel: 3,
        address: "福田区 · 地点仅作示意",
        latitude: 22.5431,
        longitude: 114.0579,
        dishes: [{ name: "招牌牛肉粉", price: "28 元", note: "加一份酸笋" }],
        note: "汤很鲜，下次约朋友来吃。",
      },
      {
        profile: "zelda",
        name: "小巷糖水铺（示例）",
        category: "咖啡甜品",
        likeLevel: 2,
        address: "南山区 · 地点仅作示意",
        latitude: 22.533,
        longitude: 113.93,
        dishes: [{ name: "双皮奶", price: "16 元", note: "少糖" }],
        note: "适合散步后坐一会儿。",
      },
    ],
    true,
  ),
);
const url = "https://fanfan-food-map.vercel.app/";
const title = "饭饭小地图 · 深圳私人美食地图与探店手帐";
const desc =
  "在深圳地图上标出爱吃的小店，收藏菜单照片、推荐菜和价格，按直线距离找附近美食。免注册，免费记录 100 家。";
write(
  "index.html",
  read("local/public/index.html")
    .replace(
      /<title>.*<\/title>/,
      `<title>${title}</title>
<meta name="description" content="${desc}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<meta property="og:type" content="website"><meta property="og:url" content="${url}">
<meta property="og:image" content="${url}assets/hero-moods.jpg"><meta name="twitter:card" content="summary_large_image">`,
    )
    .replace("/app.mjs", "/cloud.mjs")
    .replace("连接本机", "连接云端")
    .replace("本地档案", "手帐档案")
    .replace("照片和记录保存在这台电脑", "云端私藏 · 请备份恢复码")
    .replace(
      "</header>",
      `</header>
<a style="display:block;margin-bottom:10px;color:#774333" href="/world/">English · 全球地图（仅存本机） ↗</a><details class="book"><summary>免费记 100 家 · 恢复码、导出与常见问题</summary>
<p><strong>怎么开始？</strong> 无需注册或绑卡。点「收藏一份美味」，在地图放大选点。定位可跳过，距离按直线估算。</p>
<strong>换手机怎么办？</strong>
<p>保存第一家店后，请把恢复码放进密码管理器。拥有它就能读写整本手帐。清除浏览器数据前请备份，丢失无法找回。</p>
<button class="button subtle" id="copy">查看恢复码</button> <button class="button subtle" id="restore">恢复手帐</button>
<h3>美食手册 · US$3.99 一次买断</h3>
<p>把两个角色的推荐菜、价格和地址排成手册，打印或另存 PDF。也可用 CSV 整理开销，用 GeoJSON 导入地图。仅限本手帐，可反复导出，不含照片，不自动续费。<a href="/sample.html">先看手册示例 ↗</a></p>
<div id="purchase" role="status">正在查询导出权限…</div>
<p><a href="/privacy.html">隐私与数据</a> · <a href="/terms.html">条款与退款</a></p></details>`,
    )
    .replace(
      "记下那家小店，和让你开心到笑的那一口。",
      "免费标记 100 家店，收藏 40 张照片。",
    ),
);
for (const file of ["app.mjs", "editor.mjs", "shared.mjs"]) {
  write(
    file,
    read("local/public/" + file)
      .replaceAll('"food-local-', 'window.bookKey+"food-local-')
      .replace(
        '"X-Food-Map": "local",',
        '"X-Food-Map": "local","X-Book":window.bookKey,',
      )
      .replaceAll("保存在本机", "保存在云端")
      .replace("本机服务", "云端服务")
      .replace("本地服务正在运行", "网络连接正常")
      .replace("已保存到这台电脑", "已上传，请保存手帐")
      .replace(
        'data.append("photo", file);',
        'data.append("photo", await window.compress(file), "photo.jpg");',
      ),
  );
}
fs.copyFileSync("scripts/cloud.mjs", "public/cloud.mjs");
fs.appendFileSync(
  "public/style.css",
  "\n.book{padding:12px 16px;background:#fff5df;border-radius:16px;margin-bottom:16px;font-size:14px;line-height:1.7}.book summary{cursor:pointer;font-weight:700}.book a{color:#853950}.book button{margin:4px}\n",
);
for (const [slug, heading, content] of [
  [
    "privacy",
    "隐私与数据",
    "手帐按随机凭证隔离，两个角色共用同一本手帐。店名、坐标、菜品和压缩照片经 Vercel 发送到新加坡 Supabase。浏览器保存凭证、草稿和定位原点。高清地图由 OpenFreeMap 提供，普通街道图由 OpenStreetMap 提供。两者可能收到 IP 和视野范围。选择结账时，Creem 会收到手帐的匿名标识并处理付款信息，不会收到你的店铺和照片。请勿上传敏感信息。删除店铺将删除记录并清理不再引用的照片。超过 24 小时的未保存照片可能在下次上传时清理。清除本地数据不会删除云端记录。",
  ],
  [
    "terms",
    "使用条款与退款",
    "本工具供个人记录使用，地图仅作参考，请勿用于导航。每本限 100 家店和 40 张照片。请保存恢复码，避免在公共设备使用。导出为一次性 US$3.99，仅限当前手帐，含打印版、CSV 和 GeoJSON，不含照片。以首页开放状态为准。测试结账不扣款。正式购买后凭原手帐恢复访问。重复收费或付款后未交付，请通过项目反馈入口联系，切勿公开订单或恢复码。核实后原路退款，退款后对应导出权益失效。",
  ],
]) {
  write(
    slug + ".html",
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${heading} · 饭饭小地图</title><main style="max-width:38em;margin:8vh auto;line-height:2;padding:1em"><a href="/">← 饭饭小地图</a><h1>${heading}</h1><p>${content}</p><a href="https://github.com/DengXiaoLong0611/FoodPersonalizeMapAPP/issues">项目反馈</a></main></html>`,
  );
}
write(
  "robots.txt",
  "User-agent: *\nDisallow: /api/\nDisallow: /media/\nSitemap: " +
    url +
    "sitemap.xml\n",
);
write(
  "sitemap.xml",
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    ["", "world/", "sample.html", "privacy.html", "terms.html"]
      .map((p) => "<url><loc>" + url + p + "</loc></url>")
      .join("") +
    "</urlset>",
);
write(
  "6fc02724309a49a1a971311094370bbd.txt",
  "6fc02724309a49a1a971311094370bbd",
);
require("node:child_process").execFileSync(process.execPath, ["build.js"], {
  cwd: "mobile",
});
fs.cpSync("mobile/www", "public/world", { recursive: true });
