---
name: food-map-launch
description: 发布和验证饭饭小地图网页版，检查云端存储、地图与 Creem 测试交付。
---

1. Node 24 执行 npm ci、npm test、npm run check、npm run build。根目录 public 是生成物，源文件在 local/public。仅忽略 /public，禁止把 .local、.env*、凭据、用户照片打包。
2. 在新 Supabase 项目运行 supabase/migrations。为服务端随机生成 32 字节十六进制 FOOD_SECRET，用受信管理连接向 private.config 插入其文本 SHA-256 十六进制摘要。FOOD_KEY 为 publishable key。切换项目须更新 api/index.js 和 scripts/test-delivery.mjs 中的 Supabase URL。私有表由 food_internal 中的函数读写，公开入口为 security invoker。不要把 food_internal 加入 Data API 暴露列表。免费项目闲置可能暂停，发布前确认 ACTIVE_HEALTHY 和一次真实读写。不要给匿名角色开放数据表。生产和沙盒手帐前缀不同，同一项目共享免费配额。按实际使用量观察数据库和流量。
3. Vercel 连接仓库 main。配置 FOOD_SECRET 和 FOOD_KEY。CREEM_PRODUCT、CREEM_SECRET 当前仅用于测试 webhook，CREEM_API_KEY 仅在本机 .env.sandbox。运行 node --env-file=.env.food --env-file=.env.sandbox scripts/sandbox.js 后从 localhost:3187 开始。仅使用 Test Mode 卡。回调指向正式域 /api/webhook，验证原始字节签名、沙盒归属、交易金额、商品、订单、重复投递及退款。核对退款前后 CSV、GeoJSON、guide 的 200 和 403。严禁直接换正式密钥启用收款。真实销售前核对商户、商业托管与地图服务条款、账户恢复、客服、退款政策和独立生产支付环境。
4. 用 MAP_URL 指定网站运行 npm run test:cloud。该脚本创建独立手帐，验证隔离、重试、冲突、恢复、删除，保留空手帐及幂等回执。先通过内置浏览器和仓库回归脚本验证桌面与手机、选点、图片和地图失败降级。OpenStreetMap 公共瓦片只按视野请求，保留署名，禁止批量抓取或预缓存。
5. 核对提交 SHA、CI、生产别名、匿名首页及条款、robots、sitemap 和分享图片。更换域名时同步 scripts/build-cloud.js、回调、项目网址和搜索提交。推广不可公开个人坐标、恢复码、付款记录。

## 支付与地图回归

- 跑 `node --env-file=.env.food --env-file=.env.sandbox scripts/test-delivery.mjs`。脚本在本机启动临时 API，向测试手帐发送模拟签名，不访问 Creem 收银台。核对晚到、退款先到、重复事件和三类导出，删除测试店铺，保留订单回执。真实沙盒交易及退款另验。并发发起结账时只允许一次创建，创建中返回 409，成功后 20 分钟内复用未付链接。
- 商用前确认托管计划允许收款，Creem 商店通过审核，商品为固定含税 US$3.99 一次性付费，客服与恢复流程可用。在 Production 单独配置 FOOD_LIVE_PRODUCT、FOOD_LIVE_API_KEY、FOOD_LIVE_SECRET 与 FOOD_RETURN_URL（正式 HTTPS 首页加 ?paid=1），独立回调 /api/webhook/live 订阅 checkout.completed、refund.created、dispute.created。最后才设置 FOOD_LIVE_ENABLED=true 并重新部署。关闭开关停止新结账，保留退款通知和已购访问。禁止用真实交易做自动验收。
- 入口 local/public/base-map.js 由深圳版和 mobile 共享。根目录和 mobile 可各自 npm ci，更新地图依赖时保持两份锁文件一致。验证高清矢量图、手动切换、无 WebGL、两源均断网时深圳轮廓、编辑选点和地图署名。OpenFreeMap 公共实例无可用性保证，保留降级路径。Leaflet 15 级对应 GL 14 级，OpenFreeMap Bright 的普通兴趣点从 GL 15 至 17 级逐批出现。补充餐饮标注仅在各自原始层尚未显示时启用，样式升级后复查 poi_r 图层名称、筛选和缩放阈值。手帐和全球本地版均使用 WGS-84。
- 新项目从头执行迁移，现有云库按名称核对 books、delivery、refund_scope、checkout_lock，避免重复执行。Supabase 插件应用迁移时会生成独立时间戳。

## 实测补充

- 桌面和手机切换后，滚动到地图并放大再缩小，检查右侧、底部是否铺满。保留重新进入视口和尺寸变化后的 MapLibre resize、重绘以及卸载清理。首次获取矢量图最多等 18 秒，用户可提前手动切换到街道图。
- Creem Test Mode 的持卡人姓名需在卡片页再次填写。除收银台成功外，检查自动回跳、刷新后权益和三种文件内容。退款前核对测试环境、订单、金额及手帐，不要把 403 当作退款成功。沙盒密钥必须单独具备退款权限，也可由商户在测试后台处理并验证撤权。

## 移动端

- 抖音项目导入 douyin，定位经用户主动点击后请求 GCJ-02，未授权可填写地址。微信独立轻量版通过 npm run build:wechat 生成到 .local/wechat，微信云开发原版保留。改动共享算法后同步 douyin/domain.js。用开发者后台的正式 AppID、隐私授权和类目配置做真机验收。
- 全球网址 /world/ 和双端应用使用 mobile/src，同一套 WGS-84 模型。仅在设备保存，不与深圳云手帐或小程序互通。根目录 npm run build，移动工程 cd mobile && npm ci && npm run build && npx cap sync。核对 Mobile builds 的调试 APK 和 iOS 模拟器产物。正式商店签名、图标、隐私披露、真机定位和审核单独验收。
- 纯命令行运行 LIGHTPANDA_DISABLE_TELEMETRY=true lightpanda serve --host 127.0.0.1 --port 9313，另一终端 node scripts/test-world.mjs。使用临时浏览器上下文，禁止复用真实用户存储。无界面 DOM 测试不能证明地图像素质量或原生权限成功。
