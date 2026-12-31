# Deuterium App 宣传页

沿用用户确认的第七版静态宣传页、原图和原录屏。源预览位于 `C:/Mod/DeuteriumIX/work/gm1/output/deuterium-landing`；此目录为正式维护副本，仅收录当前页面实际引用的文件。

2026-12-31 开放 Android 下载与[网页版社区](https://chat.deuteriumix.com/)。[官网](https://www.deuteriumix.com/)的中英文菜单和资源卡片分别指向[宣传页](https://app.deuteriumix.com/)和网页版。

宣传页通过同源 `/android-release.json` 查询 Go 稳定版更新接口，校验包名、版本、频道及文件路径后更新所有下载链接和版本信息。下载使用社区 HTTPS 域名，与 App 内更新共用已签名 APK。脚本或接口不可用时，HTML 直接提供已核验的 2.0.31（23100）。发布新版时应同步更新 HTML 兜底链接、大小与 JS 版本码下限。历史支付录屏保留原版本标注。

Nginx 配置见 [宣传页](../ops/nginx-app-landing.conf.example)、[共享限流区](../ops/nginx-apk-zones.conf)及 [APK 下载规则](../ops/nginx-apk-download.inc)。共享区在 http 层加载一次，下载规则在社区域名和 IP 两个 server 中引用。详情见[上线记录](../docs/deployment/app-landing-live.md)。

2026-12-07 22:48 已授权部署至 `https://app.deuteriumix.com`：替换商城、聊天、钱包、分类四张最新带壳 App 截图（商品分类卡片改用真实分类截图并清理旧示例图标），移除“细节与质感”栏、“商家工作台”入口及“看看社区实景”按钮；入口保留 Android App 与网页版社区两项。

无需构建。可在此目录运行 `python -m http.server 5188 --bind 127.0.0.1` 预览，静态预览没有更新接口，会使用兜底链接。发布仅包含 index.html、引用的 CSS/JS 和 assets。此域名的 `/downloads/` 与 `.apk` 请求仍返回 404。

素材沿用已确认的社区截图、用户提供的带壳 App PNG、原始支付录屏和本机 Minecraft 原版纹理，无新增生成素材。
