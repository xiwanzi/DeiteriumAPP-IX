# 公测预约第一阶段上线记录 · 2026 年 12 月 16 日

北京时间 13:36 切换服务，13:40:34 正式开放 [公测预约](https://reserve.deuteriumix.com/)。[工作台 · 公测预约](https://chat.deuteriumix.com/admin?section=reservation) 提供统计、名单、暂停和恢复功能。活动 `openbeta_20261231` 使用 `openbeta-v1` 规则，截止时间为北京时间 2026 年 12 月 31 日 12:00。首次数量为零。正式环境没有写入测试预约，没有发放游戏奖励。

## 15:05 模型展台更新

[居民群像](https://www.deuteriumix.com/reserve/#residents) 已移除「游戏留影」标签、照片列表和放大浏览功能。「模型展台」为静态标题。保留 8 个角色、全屏切换、创作者信息和「带入小队」。桌面及触屏浏览器完成本机回归，并在公网核对版本、角色切换、全屏返回和跨章节返回。原照片素材留在 OSS，活动保持开放。

本次仅切换 `/var/www/deuterium-reservation/current` 到 `/var/www/deuterium-reservation/releases/20261216-03`。更新包为 `preregistration-preview-v7/backup/Deuterium-IX-Reservation-Stage-20261216-03.zip`，SHA-256 为 `ebee0ba7fab3e3477a2a89b549c85b5abdde10409c44d2a532a211630ee4f537`。如需单独撤回展台更新，确认当前仍是该版本后运行 `/var/backups/deuterium/reserve-20261216-03/rollback-stand.sh`，回到下方 13:59 版本。官网、账号、预约数据及 Nginx 未变。

## 13:59 官网入口与预约页视觉更新

- [官网](https://www.deuteriumix.com/) 首屏「前往预约」直接打开 [预约页](https://www.deuteriumix.com/reserve/)。英文首页和七个共用首页的英文入口同步改为 Pre-register。其他未开放栏目及客户端入口保持原状。
- 预约页删除首屏右下角的雾港七号闸卡片、多人前线的「实机画面」和影像馆的「公测壁纸」，保留章节、封面轮播和过场。构建脚本 `source/official-ui.cjs` 从官网直接读取标题结构、字体、响应式样式、入场动画和账号组件。四个通用字体与预约桶里的文件内容相同，官网的 IX 字形随 CSS 内嵌。未更改官网素材桶、预约桶或账号服务。
- 13:59:46 只切换两个静态站的当前版本。官网目录为 `/var/www/deuterium-official/releases/reserve-link-20261216-02`，预约目录为 `/var/www/deuterium-reservation/releases/20261216-02`。保留原站两个发布目录、Nginx、数据库和 Go 进程。更新包位于 `preregistration-preview-v7/backup/Deuterium-IX-Official-Reserve-UI-20261216-02.zip`，SHA-256 为 `85745f128e25bfc7e1eac905b40c368e6941a09d6c9f99a3e3479dcc5163402f`。
- 公网逐一回读的 13 个文件与更新包一致。桌面 1440 × 864 及手机模拟 393 × 851 均从官网按钮进入，逐项比对标题 7 个元素、登录框 23 个元素和注册框 28 个元素的样式、尺寸、相对位置及动效，检查项一致。另测了 11 个窗口尺寸、过场、邀请片段跳转与刷新。预约实时接口仍为开放。隔离数据库的预约、注册后入队、最后一席并发和到期锁定回归通过。
- 如需仅撤回本次静态更新，在确认当前仍为上述两个版本后运行 `/var/backups/deuterium/reserve-20261216-02/rollback-ui.sh`。回退后复核首页与预约页，保留所有预约。下方为首次发布基线，初版的应用回退脚本不适用于直接撤回此次界面更新。

## 13:40 首次开放与验证

- [宣传短址](https://reserve.deuteriumix.com/) 通过 HTTPS 302 转到 [官网预约页](https://www.deuteriumix.com/reserve/)，沿用官网的 `__Host-deuterium_session`。短址不收账号表单，跳转目标不带片段。队长复制的邀请链接指向官网，片段只留在浏览器。短址证书有效至 2027 年 3 月 16 日，服务器已有续期定时器。
- 桌面 Chrome 和手机视口模拟均验证了登录、注册入口、主要场景与壁纸读取。公网以临时占位片段测试 302、刷新保留邀请、进入登录和注册，全程禁止写请求。匿名访问个人、管理接口均返回 401。活动接口与实时推送均返回 `open`。官网首页正常，工作台首页和预约四个文件与本机构件一致。
- 工作台 112 项单元测试通过。本机隔离数据库测试了一键预约、注册后通过链接入队、争抢最后一席、退队、解散、取消、后台暂停与恢复、冻结。真实玩家登录后的写入、真实邮件投递与聊天应用内置浏览器未在生产环境代测。
- 主站首页仍为 `home-scenes-2k-20261202`。工作台切到 `/var/www/deuterium/releases/web-reserve-20261216-01/dist`，保留现有配置。官网新增预约目录和预约接口，未迁移原站内容。预约站目录为 `/var/www/deuterium-reservation/releases/20261216-01`。
- Go 切到 `/opt/deuterium/releases/reserve-20261216-01`，服务重启后就绪。迁移前 53 项摘要保留，058 与 059 已执行，账号总数复核为 74。使用部署身份在事务内仅将本次活动从草稿切至开放并写入 `reservation.open` 审计。后续状态操作请使用工作台。没有重启游戏服或更新游戏资源。
- 工作区分支 `feat/local-preregistration`，基线 `28e2119`。发布使用本地打包的构件。基线提交不包含这次改动。

## 预约专用 OSS 与构件

- 用户在新雨云实例创建了 `guanwangyuyue`。浏览器直接读取 `https://guanwangyuyue.cn-nb2.rains3.com/openbeta-20261216/assets/`。仅允许匿名读取该前缀内的对象，匿名列桶返回 403。未更改主站桶、游戏资源、账号或套餐。没有把归档、密钥、接口数据、备份或测试脚本上传到公开资源目录。
- 共 189 个对象，145,273,354 字节。匿名回读全部文件并逐一核对 SHA-256、MIME 和跨域读取。18 个 MP4 的开头、中段和末段返回 206，越界返回 416。详见[流量预算](../plans/reservation-oss-20261216.md)。
- 在 `preregistration-preview-v7` 完成网页构建后运行 `node source/pack-live.cjs <空的输出目录>`，生成官网同源的 `index.html`、`app.js`、`style.css` 和 `reel.js`。视频解码 Worker 与网页同源，模型脚本使用完整性校验，图片、字体与媒体使用跨域匿名读取。重建后四份文件逐字节一致。后续替换素材使用新版本路径，同步修改构建脚本的路径并校验，不覆盖长缓存对象。
- 首次发布包位于 `preregistration-preview-v7/backup/`，下表仅列本次实际使用的内容。Site 包内的旧 `reserve/` 和旧 Nginx 示例不适用于此次直连方案。

| 文件（同一前缀 `Deuterium-IX-Reservation-`） | 用途 | SHA-256 |
|---|---|---|
| `Site-20261216.zip` | 仅用 `bin/deuterium` 和 `admin/` | `0b594481053bb6d5890f941f11800da93022a700c2c218619462fd3d4b803aaa` |
| `WebLive-20261216.zip` | `reserve/` 四文件、`alias.conf`、`locations.inc` | `63abdfdca99c20bb344070a451145952923bf6301184274050547ebab5c0594a` |
| `OSS-20261216.zip` | 解压后仅将 `assets/` 放入上述版本目录 | `4959dc96f9b933b7fbf967f585e5de6d6897462268e26ffdf701f683c2d978e4` |

首屏「进入官网」独立开页。四张城市卡、六张宣传封面和各章节均无短片播放入口。滚动过场、全站一镜到底、角色互动与合影保留。首屏和建造卡使用「水乡画卷」，居民相册使用「细雨青巷」。

## 玩家看到的流程

- 预约按钮只点一次。登录后直接提交，未登录会先登录或注册，再完成该次预约。普通账号登录和打开邀请链接均不触发预约。刷新可查看纪念票和开服日历。
- 队长点「创建小队」，未预约可直接点「预约并组队」。建队与个人预约在一笔事务中执行。点「分享链接」或空位立即复制。剪贴板不可用时在按钮下显示可手动复制的地址。
- 队长可将同一链接发给三位队友。链接可以转发，任何持有有效链接且符合条件的登录玩家都能使用。登录后原位看到邀请人、人数、当前账号。已预约点「接受邀请」，未预约点「预约并加入」。没有好友列表、好友申请或队长审核。仅打开链接不会占位，点击「暂不加入」仅清除该标签页的邀请。
- 每个账号和有效档案 UUID 各限一份预约，每人一队，最多四人。队长占首位。只能更换自己的形象。满员时拒绝入队，有空位时原链接继续可用。退队和解散保留个人预约。取消队长预约会同时解散队伍，保留其他人的预约。队伍解散后原链接永久失效。
- 截止为北京时间 2026 年 12 月 31 日 12 点。截止后禁止修改。按数据库时间检查，后台定时任务和读取接口会补做名单锁定。进服验证和奖励资格另算，不能拿网页上的成员数直接发奖。

## 后台与接口

通过工作台「公测预约」或 `/admin?section=reservation` 进入。当前仅 `platform.admin` 可管理。页面可按游戏 ID 或队长查找，显示有效预约、已验证人数、队伍与满员数、通过链接入队的累计次数、七档里程碑、预约时间和席位。每 15 秒刷新，可手动刷新、开放、暂停或恢复。暂停期间当前记录保留，截止时间照常生效。

| 路径 | 行为 |
|---|---|
| `GET /api/v1/reservation/public` | 公开规则、阶段、截止时间、有效预约总数 |
| `GET /api/v1/reservation/live` | SSE 只广播人数和阶段，断流时前端改用定时读取 |
| `GET /api/v1/reservation/me` | 个人预约和小队，开放期间有空位的队长还会获得分享码 |
| `POST /api/v1/reservation/book`、`cancel` | 本人预约与取消 |
| 同前缀的 `create`、`avatar`、`leave`、`disband` | 建队、更换形象、退出、解散 |
| 同前缀的 `preview`、`accept` | 预览和接受链接。只传小队 ID 无法入队 |
| `GET /api/v1/admin/reservation` | 汇总和分页名单，支持 q 与 page |
| 同管理前缀的 `POST open`、`pause` | 开放或暂停，保留审计 |

链接位于 URL 片段。页面读取后替换成小队锚点，当前标签页暂存邀请以跨过登录和刷新。只通过同源请求体提交分享码。账号接口不缓存，不把分享码、请求体、Cookie 或验证码记入日志。管理端看不到分享码。服务端复用官网会话与 CSRF 校验。请求号防重放，同号不同参数拒绝。活动行锁串行化变更，数据库约束限制一人一席。

## 本机构建与验收

1. 在 `web-app` 安装锁定依赖，运行 `npm run build` 和 `node --test src/*.test.mjs`。在 `preregistration-preview-v7` 运行 `node source/build.cjs`、`node source/pack-web.cjs`、`node source/tests/integrity.cjs --web`。保留同级的官网账号脚本和样式源码。已有省流片源按摘要复用。
2. 在 `backend-next` 运行 `go test ./...`。集成测试仅使用本机专用 MariaDB，按项目测试规范设置 `DEUTERIUM_TEST_DSN`。服务器创建随机测试库，不要填写生产地址。Chrome 和 Node Playwright 就绪后，设置 `IX_RESERVATION_BROWSER=yes`，运行 `go test -tags integration ./internal/httpapi -count=1 -run '^TestReservation(Browser|Web|Concurrent)' -v`。浏览器用本地邮件队列和测试正版档案，未向外界发送验证邮件。
3. 本地预览可设置 `IX_LOCAL_REVIEW=4320` 并运行 `go test -tags integration ./internal/httpapi -run '^TestReservationLocalReview$' -count=1 -timeout=0 -v`。仅绑定回环地址，最长运行六小时。打开 [测试入口](http://127.0.0.1:4320/) 进入临时身份，再打开[预约页](http://127.0.0.1:4320/reserve/#squad)。另一个浏览器窗口需使用独立会话，例如无痕窗口。临时入口只在测试代码中，不编译进正式 Go 服务。公网无法访问本机分享链接。

## 首次发布的运维与回退

服务器备份目录 `/var/backups/deuterium/reserve-20261216-01` 仅供运维访问，含已校验的数据库一致性备份 `backend.sql.gz`、原配置、链接记录和 `rollback.sh`。旧版 Go 为 `shop-liveops-2057`，工作台为 `web-2.0.57/dist`。只在仍运行这次发布且确需恢复时使用该回退脚本。先在后台暂停预约，保留现有预约、队伍、入队回执、请求审计和锁定记录。复核版本后回退应用和 Nginx，复查服务就绪、官网账号与管理台。脚本不会回滚数据库，不用旧备份覆盖业务数据。再次切换前重新核对截止时间和活动状态。

游戏奖励、邮件发放、通行证授权和下游对账留到第二阶段。项目的 [YSM 记录](../../preregistration-preview-v7/notices/YSM.md) 标注非商业授权，官网 Novecento 字体有试用标注。本次发布未独立确认额外商业授权。
