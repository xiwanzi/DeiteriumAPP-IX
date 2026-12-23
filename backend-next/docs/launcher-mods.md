# 启动器模组服务 v1

## 发布前准备

仅在另行授权后执行。先备份数据库、原 Go 与 Web 构件、现有游戏索引和打包目录。原有迁移保持不动，060_launcher_mods.sql 新增 launcher_mod_manifests、launcher_mod_policies 和 launcher_mod_state 三张表。初始规则 v1 为空。生产目录已有的预约功能及 058、059 迁移应在最终合并构件中保留。

- Go 沿用既有 McPatch 回环服务与游戏 S3 配置。新增 `DEUTERIUM_LAUNCHER_MOD_SEED_FILE` 指向仅供服务账号读取的独立密钥文件，内容为标准 Base64 编码的 32 字节 Ed25519 种子。只给启动器打包工程提供原始公钥。禁止使用程序发布私钥。密钥无效时暂停新清单、同步及规则发布，已发布旧版索引和下载跳转仍可用。更换密钥应先规划新旧客户端信任过渡。
- `DEUTERIUM_LAUNCHER_OPTIONAL_MODS` 可用逗号分隔已确认的可选 Mod ID 或 SHA-256。默认未指定的官方文件是必需项。每次生成快照时重算属性，已存在的快照不随环境变量即时改变。非标准文件仍可通过摘要标记。
- 首次启动从数据库中已发布的索引只读回填最新清单。不调用上传接口，不更改整包基线或版本号。若已存在 RUNNING 同步，优先走相同的校验流程恢复终态。初次回填会读取历史归档，需预留一个最大 JAR 的本机临时空间及足够验证时间。监控服务日志和管理页模组规则中显示的文件数量及标签。回填失败先排查本地历史包和 OSS 索引，保留旧版本。
- 日常仍然在 McPatch 打包新小版本，在原管理页同步到 OSS。服务核对原索引前缀、OSS 索引和包大小，重放新记录。本地读取校验 McPatch CRC64/XZ 与 CRC16/IBM-SDLC，计算 SHA-256，读取顶层元数据。OSS 仅对新增或变更的有效来源做范围回读。原有同步每包 HEAD 仍保留。校验通过后在一个事务中更新清单、旧索引和同步终态。管理员不得原地覆盖已发布的历史包。
- 未来新基线可由 Build 的空前缀入口重新生成来源，按 SHA-256 对齐文件。当前在线同步拒绝改写旧索引前缀。真正切换前需单独完成新基线与旧版路径及历史归属迁移的验证，不能仅据最新清单删除旧包。

## 协议与权限

`GET /api/v1/launcher/updates/index.json` 及其 307 文件路由不变。新增返回签名信封的 GET 如下。

| 路由 | 用途 |
| --- | --- |
| /api/v1/launcher/mods/policy | revision、digest、rules、issued、expires。每次启动检查，签名有效期 24 小时，HTTP 禁止缓存 |
| /api/v1/launcher/mods/{digest} | 精确摘要的清单，按摘要缓存不可变响应，支持 gzip |
| /api/v1/launcher/mods/release/{label} | 手动验证已保存的旧版快照 |

payload 和 signature 都是标准 Base64。签名输入为 UTF-8 前缀 `DeuteriumIX/mods/v1/`、类型 policy 或 manifest、单个零字节、原始 payload。digest 是未编码清单的 SHA-256。文件清单的 since 与历史记录的 until 使用 labels 的零起始位置，左闭右开。sources 以 SHA-256 为键，范围长度取文件 size。

`/api/v1/admin/desktop-launcher/mods` 沿用 platform.admin 和 Web CSRF。GET 返回当前规则、最近 50 次修订和资源状态，POST 做影响预览，PUT 使用 clientRequestId、expectedRevision、digest 和 rules 发布。回退传入 restore 版本，服务端重新加载并核对历史规则，形成递增的新修订。响应未知时复用原请求键或重新读取当前版本，避免重复发布。写入记录进入审计表。

规则 action 为 warn 或 block，enabled 控制启停。modId 和 sha256 至少一项，多项取交集。version 为精确字符串，或者用 minVersion（含）、maxVersion（不含）指定点分数字区间，单段最多 9 位，总计至多 8 段。带限定符的版本请使用精确匹配。reason 必填，提醒还需要 advice。预览仅核对当前官方文件，不收集玩家目录。禁止项命中或可能误伤官方文件时拒绝发布，资源发版时也重新检查现行策略。

## 隔离验证和回退

在 Web 工程运行 Node 测试并构建 web-app/dist。在独立的回环 MariaDB 配置 DEUTERIUM_TEST_DSN，使用带 PySide6 的 Python，设置 IX_MOD_BROWSER=1 和 QT_QPA_PLATFORM=offscreen，运行 `go test -count=1 -tags integration ./internal/httpapi -run ^TestDesktopLauncher`，浏览器夹具只使用临时会话、随机测试库和模拟规则。

规则问题优先在管理台选择历史版、预览并确认回退。资源发布失败保留数据库中上一次已验收索引；修复归档问题后重试原同步。若 OSS 原生任务已上传失败候选，切勿手工改写对外索引。服务回退先保证新启动器仍有签名规则可用，必要时先通过原程序升级渠道发布更高版本号的兼容修复构件，再回退 Web 和 Go。保留新增表及历史数据，不执行反向删表。
