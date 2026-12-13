---
name: food-map-launch
description: 发布和验证饭饭小地图网页版，检查云端存储、地图与 Creem 测试交付。
---

1. Node 24 执行 npm ci、npm test、npm run check、npm run build。根目录 public 是生成物，源文件在 local/public。仅忽略 /public，禁止把 .local、.env*、凭据、用户照片打包。
2. 在新 Supabase 项目运行 supabase/migrations。为服务端随机生成 32 字节十六进制 FOOD_SECRET，用受信管理连接向 private.config 插入其文本 SHA-256 十六进制摘要。FOOD_KEY 为 publishable key。切换项目须更新 api/index.js 中的 Supabase URL。不要给匿名角色开放数据表。生产和沙盒手帐前缀不同，同一项目共享免费配额。按实际使用量观察数据库和流量。
3. Vercel 连接仓库 main。配置 FOOD_SECRET 和 FOOD_KEY。CREEM_PRODUCT、CREEM_SECRET 当前仅用于测试 webhook，CREEM_API_KEY 仅在本机 .env.sandbox。运行 node --env-file=.env.food --env-file=.env.sandbox scripts/sandbox.js 后从 localhost:3187 开始。仅使用 Test Mode 卡。回调指向正式域 /api/webhook，验证原始字节签名、沙盒归属、交易金额、商品、订单、重复投递及退款。核对退款前后 CSV、GeoJSON 的 200 和 403。严禁直接换正式密钥启用收款。真实销售前核对商户、商业托管与地图服务条款、账户恢复、客服、退款政策和独立生产支付环境。
4. 用 MAP_URL 指定网站运行 npm run test:cloud。该脚本创建独立手帐，验证隔离、重试、冲突、恢复、删除，保留空手帐及幂等回执。用 ego-browser 独立空间验证桌面与手机、选点、图片和地图失败降级。OpenStreetMap 公共瓦片只按视野请求，保留署名，禁止批量抓取或预缓存。
5. 核对提交 SHA、CI、生产别名、匿名首页及条款、robots、sitemap 和分享图片。更换域名时同步 scripts/build-cloud.js、回调、项目网址和搜索提交。推广不可公开个人坐标、恢复码、付款记录。

## 移动端

- 抖音项目导入 douyin，定位经用户主动点击后请求 GCJ-02，未授权可填写地址。微信独立轻量版通过 npm run build:wechat 生成到 .local/wechat，微信云开发原版保留。改动共享算法后同步 douyin/domain.js。用开发者后台的正式 AppID、隐私授权和类目配置做真机验收。
- 全球网址 /world/ 和双端应用使用 mobile/src，同一套 WGS-84 模型。仅在设备保存，不与深圳云手帐或小程序互通。根目录 npm run build，移动工程 cd mobile && npm ci && npm run build && npx cap sync。核对 Mobile builds 的调试 APK 和 iOS 模拟器产物。正式商店签名、图标、隐私披露、真机定位和审核单独验收。
- 纯命令行运行 LIGHTPANDA_DISABLE_TELEMETRY=true lightpanda serve --host 127.0.0.1 --port 9313，另一终端 node scripts/test-world.mjs。使用临时浏览器上下文，禁止复用真实用户存储。无界面 DOM 测试不能证明地图像素质量或原生权限成功。
