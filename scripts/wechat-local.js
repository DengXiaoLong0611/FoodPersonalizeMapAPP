// Same offline diary on WeChat without a cloud environment or voice plug-in.
const fs = require("node:fs");
const dest = ".local/wechat";
fs.mkdirSync(dest + "/pages/home", { recursive: true });
for (const path of [
  "app.js",
  "app.json",
  "app.ttss",
  "domain.js",
  "pages/home/home.js",
  "pages/home/home.json",
  "pages/home/home.ttml",
]) {
  let src = fs
    .readFileSync("douyin/" + path, "utf8")
    .replace(/\btt\./g, "wx.")
    .replaceAll("tt:", "wx:");
  if (path === "app.json")
    src = JSON.stringify(
      {
        ...JSON.parse(src),
        permission: {
          "scope.userLocation": { desc: "选择店址和计算收藏距离" },
        },
        requiredPrivateInfos: ["chooseLocation", "getLocation"],
      },
      null,
      2,
    );
  fs.writeFileSync(
    dest + "/" + path.replace(".ttml", ".wxml").replace(".ttss", ".wxss"),
    src,
  );
}
fs.copyFileSync("douyin/pin.png", dest + "/pin.png");
fs.writeFileSync(
  dest + "/project.config.json",
  JSON.stringify(
    {
      appid: "touristappid",
      projectname: "fanfan-local",
      compileType: "miniprogram",
      setting: { es6: true },
    },
    null,
    2,
  ),
);
