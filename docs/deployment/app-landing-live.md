# App 宣传页与官方下载

## 2026-12-31 开放 Android 下载与网页版

北京时间 09:45 完成切换。源码在 `feat/app-public-download`，页面与限流规则为 `9e7ce44`，固定更新查询参数的修正为 `bfc67be`。

- [中英文官网资源中心](https://www.deuteriumix.com/#/portal)及导航菜单的「随身 App」进入[宣传页](https://app.deuteriumix.com/)，「玩家社区」进入[网页版](https://chat.deuteriumix.com/)。中央图文馆保持原状态。官网基于现网 `ix231-225-ros15606` 副本修改，保留线上资源域名、预约和账号脚本。不要用仓库里的旧整站覆盖现网。
- 宣传页导航、首屏、入口卡片、常见问题、底部下载区和页脚均提供实际链接。通过同源 `/android-release.json` 只读查询 Go 的 stable 更新，清除客户端参数与请求头。下载仅指向社区域名下符合版本及包名约定的文件。预览版、非预期 URL 或接口失败保留 HTML 中已验证的版本。后续新包应继续检查并更新静态兜底与 JS 下限。
- [Deuterium 2.0.31（23100）](https://chat.deuteriumix.com/downloads/Deuterium-2.0.31-23100.apk) 为 Android 8.0 及以上的原发布包，共 9,169,658 字节，SHA-256 为 `d1e7f0505450f0c7679631e9ce18c4dfc25e268a23f62e4682b4fedee2f2899b`。签名证书名称为 Android Debug，指纹与 [2.0.30 正式包](deuterium-2.0.30-live.md) 相同，APK 未开启 debuggable。本次未重签、未重新打包。
- [共享区](../../ops/nginx-apk-zones.conf)安装在 Nginx vhost 目录的 `deuterium-apk-zones.conf`。[下载规则](../../ops/nginx-apk-download.inc)安装在 `/etc/deuterium/nginx-apk-download.inc`，由 `deuterium-chat.conf` 和 `deuterium-test.conf` 共同引用。社区域名、IP 的 443 与 8443 端口对 APK 共用来源 IP 计数。持续速率为每分钟 6 次，空闲时允许连续 5 次，含 HEAD 和 Range。最多 2 路并发，每路 1 MiB/s，单请求支持一个字节区间。超限返回 429 和 `Retry-After: 10`。独立的宣传页更新查询限额为每 IP 每分钟 30 次，见[站点配置](../../ops/nginx-app-landing.conf.example)。规则按直连客户端地址计数，接入 CDN 或反向代理时应重新核对来源地址。

### 验收

1. Chrome 本地 320、390、768、1024、1440 宽度验证链接与布局，模拟新正式版、预览版、非预期下载域名及查询失败。公网 390 和 1440 宽度验证 App 与中英文官网，检查双语菜单、卡片及跳转，社区加载至登录界面。16 个变动静态文件公网摘要与发布目录一致。
2. 浏览器点击下载，APK 的文件名、SHA-256 和正式更新接口一致，apksigner 验证 v2/v3 通过。域名、IP 的公网单段续传均为 206，内容与完整包的对应区间一致。未在实体手机安装或登录玩家账号。
3. Nginx 切换后在服务器回环地址通过实际 TLS 站点交叉测试。两路完整包各用约 8.76 秒，第三路 429，另一来源仍能正常续传。快速请求 5 次成功，第 6 次 429，间隔后恢复。启动器 ZIP 仍为 200。宣传页上的 APK 路径、下载目录、README 和通用 API 保持 404。
4. Nginx 配置测试通过并平滑重载。原有 mmo-editor 站点 443 协议选项警告与变更前相同。未重启 Go、修改数据库或游戏服。

### 发布与回退

两站 `/var/www/deuterium-{app,official}/current` 各自指向 `releases/app-public-9e7ce44`。留档目录为 `/var/backups/deuterium/app-public-20261231-9e7ce44`，保存原链接、变更前后站点清单、Nginx 配置和脚本。旧宣传页目录为 `app-landing-refresh-031a800`，旧官网目录为 `ix231-225-ros15606`。

从留档目录执行 `bash switch-web.sh rollback` 可恢复两站链接。需要同时撤销下载规则与更新查询时，再执行 `bash switch-nginx.sh rollback`。脚本会核对站点或配置是否仍是本次版本，遇到后续改动应按差异回退，避免覆盖他人发布。回退后检查两个站点和 App 原更新地址。

## 过往发布

**2026-12-07 22:48:31（UTC+8）内容与素材更新已上线并完成公网核验**：按用户要求以最新四张带壳 App 截图替换商城（`provided-store-v2.png`）、聊天（`provided-chat-v2.png`）、钱包（`provided-wallet-v2.png`）与商品分类（`provided-categories.png`，替换原 6 枚像素图标示例）素材并清理旧图；移除「细节与质感 / 看起来轻盈。用起来，也一样。」栏目、「商家工作台」入口（保留 Android App 与网页版社区，双列对称呈现）及「看看社区实景」按钮。源码 `031a800`，站点目录 `/var/www/deuterium-app/releases/app-landing-refresh-031a800`，发布包 `/var/backups/deuterium/app-landing-20261207/app-landing-refresh-031a800.tar.gz`（27 个静态文件，不含 README/APK，SHA-256 `921310826f39342ac64a7cfc8ace0d1fd3ab990a4002b9fb99a2d3d698c5b909`），线上首页与本地 `index.html` 逐字节一致（SHA-256 `24123e9da3a5ad6fb6808faf0f25aaf5f0c8c89df79d767e5c625e7550b6d923`）。公网验证四张新图 200、旧图与 `/README.md`、`/downloads/`、`.apk` 均 404，线上无头浏览器零报错、零坏图、零横向溢出；前一版本 `/var/www/deuterium-app/releases/app-landing-icon-e352b6d` 保留用于秒级回退。Nginx、chat 站点（`2.0.57`）、Go 后端、数据库及游戏服未操作。下方为早期记录。

21:43 后续修正：用户指出旧图标，现已将页面五处图标及 favicon 替换为当前 App 正式白底黑色分体弧线 D，直接复用 `web-app/src/assets/launcher-icons/default.svg`。线上图标配置只读确认为 `default` / version 3。资源更名为 `app-icon-default-v208.svg` 避免旧缓存；页面保持圆角裁切。当前目录为 `/var/www/deuterium-app/releases/app-landing-icon-e352b6d`，前一静态版本仍保留用于回退。浏览器验证五处加载、favicon 新地址、期待弹窗及无 APK 链接通过；图标文件 SHA-256 为 `aca22a58f9740d02b7aa4bb192ba5a1372f7cac3ff9e05cae91688e2e77ae4ec`。下方为首次部署记录。

**21:36:58（UTC+8）**，用户确认的第七版宣传页已部署到 https://app.deuteriumix.com 。用户本轮要求删除“尚未连接正式服务”等旧说明，App 下载和网页版仍为“敬请期待”。

## 范围与入口

- 保留原版布局、社区图片、带壳 App 截图、历史支付录屏及交互。
- 移除本机示例数据、未接正式服务、0.9.0 下载包和已开放下载说明；历史支付录屏仍标注其真实版本。
- 全页 14 个 App / 玩家网页 / 商家按钮均弹出“敬请期待”，没有跳转到 chat 域名。
- 发布包只包含当前引用的 32 个静态文件，不含 APK、下载目录、旧版预览页或本地工具。
- 此域名独立静态站点，`/downloads/` 与 `.apk` 返回 404。原 chat 域名、IP 入口、现有 App 下载服务和后端均保持；本轮未重启 Go 或操作数据库。

## 部署

| 项目 | 值 |
| --- | --- |
| 源码 | `c32a08d`，仓库 `app-landing/` |
| 站点目录 | `/var/www/deuterium-app/releases/app-landing-c32a08d` |
| 当前链接 | `/var/www/deuterium-app/current` |
| Nginx | `/www/server/panel/vhost/nginx/deuterium-app.conf` |
| 备份及发布包 | `/var/backups/deuterium/app-landing-20260919` |
| 发布包 SHA-256 | `c12039d8d75e397be5fac9f28784c9ea7a0a874bf624a84dc21c4e193cffbb6e` |
| 证书 | Let's Encrypt `deuterium-app`，首次有效期至 2026-12-18 |

用户添加 A 记录后公网确认指向 `47.103.99.34`、TTL 300。80 保留 ACME 验证路径，其余跳转 HTTPS；证书复用现有续期 timer 与 Nginx deploy hook，指定证书 dry-run 成功。

## 本次验证

- JS 语法检查通过；本机及公网 Playwright 的下载和网页版弹窗检查通过。
- 390 / 1440 宽度无横向溢出、无已完成但加载失败的图片，首屏截图已人工查看；控制台零错误与警告。
- 公网 14 个入口均打开期待弹窗，APK 链接数为 0，旧说明文本不存在。
- 历史视频 Range 请求返回 206；正常浏览器证书校验通过。
- `/downloads/Deuterium-UI-Lab-0.9.0.apk`、`/downloads/`、旧预览路径与 `/api/v1/web/session` 均返回 404；服务器上线首页与发布源文件逐字节一致。
- 原 chat 和 IP 入口 `/web-config.json` 仍为 200 / Web 2.0.19。

## 回退

这是独立静态站，回退只需恢复备份 `http-only.conf` 到本次新增的 Nginx 站点配置并校验、重载。后续静态版本可切换 `current` 软链接。不要修改 chat/IP 站点、后端或数据库。
