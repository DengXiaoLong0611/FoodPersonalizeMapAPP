const fs = require("node:fs");
require("../scripts/map-assets").install("www/vendor/gl", fs.existsSync("node_modules/maplibre-gl") ? __dirname : undefined);
fs.copyFileSync("../local/public/base-map.js", "www/base-map.js");
fs.cpSync("src", "www", { recursive: true });
fs.cpSync(
  fs.existsSync("node_modules/leaflet/dist")
    ? "node_modules/leaflet/dist"
    : "../node_modules/leaflet/dist",
  "www/lib",
  { recursive: true },
);
fs.copyFileSync("../miniprogram/assets/pin.png", "www/pin.png");
fs.writeFileSync(
  "www/domain.js",
  "const module={exports:{}};\n" +
    fs.readFileSync("../miniprogram/utils/domain.js", "utf8") +
    "\nwindow.food=module.exports;",
);
