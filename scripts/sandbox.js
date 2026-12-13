const express = require("express");
const app = express();
app.use(express.static("public"));
app.use(require("../api/index"));
app.listen(3187, "127.0.0.1");
