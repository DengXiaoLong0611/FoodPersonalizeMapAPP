const path = require("node:path");
const fs = require("node:fs");
const root = path.join(__dirname, "..");
const files = {
  "maplibre-gl.js": "node_modules/maplibre-gl/dist/maplibre-gl.js",
  "maplibre-gl.css": "node_modules/maplibre-gl/dist/maplibre-gl.css",
  "leaflet-gl.js":
    "node_modules/@maplibre/maplibre-gl-leaflet/leaflet-maplibre-gl.js",
  "maplibre-LICENSE.txt": "node_modules/maplibre-gl/LICENSE.txt",
  "leaflet-gl-LICENSE.txt":
    "node_modules/@maplibre/maplibre-gl-leaflet/LICENSE",
};
function install(target, dependencies = root) {
  fs.mkdirSync(target, { recursive: true });
  for (const [name, source] of Object.entries(files))
    fs.copyFileSync(path.join(dependencies, source), path.join(target, name));
}
module.exports = { files, install };
