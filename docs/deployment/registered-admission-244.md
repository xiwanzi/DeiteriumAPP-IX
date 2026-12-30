# 进服条件切换与上线记录

2026 年 12 月 31 日 03:25（北京时间）发布。正式服保留 **白名单审核**，未执行模式切换。

## 运营操作

在[进服与排队](https://chat.deuteriumix.com/admin?section=game-admission)打开「容量与放行」，选择「进服条件」，点击「保存设置」。更改需要平台管理员权限。「变更记录」会显示操作人及切换前后的模式。只切换进服条件无需重启。切换不影响已有在线会话，新登录、排队、重新连接和首次落服会复核。名额、暂停放行、独立封禁和节点维护仍生效。

| 进服条件 | 允许 | 拒绝 |
| --- | --- | --- |
| 白名单审核 | 有效白名单，与原规则相同 | 不在名单或已移除 |
| 官网注册即可进服 | 正版 UUID 唯一对应有效官网账号，包括只完成注册、尚未游戏内绑定的账号 | 未注册、账号停用或已注销、UUID 缺失或冲突 |

注册模式不读取白名单资格，曾被移除的玩家只要注册有效就能进服。仅有白名单、没有注册的玩家不能进服。白名单管理页仍可维护数据，切回白名单审核后按当时的有效记录执行。若要在注册模式下处罚玩家，应使用独立封禁措施。切换不改写申请、白名单、账号或绑定关系。

## 接口和数据

- 管理端沿用 GET / POST `/api/v1/admin/game-admission` 的 `rules` 操作。返回 `Policy.AccessMode`，保存 `Rules.AccessMode`，枚举为 `whitelist` 和 `registered`。继续校验 Revision，冲突返回 409。旧快照按白名单加载，旧网页未携带模式时保留当前值。非空未知模式拒绝保存。
- 复用 `game_admission_runtime` 和 `game_admission_history`。无数据库迁移。原申请回执仍报告白名单审批状态。网关 `/bridge/v1/admission/check`、会话判定和排队批量校验按现行策略决定。注册通过时兼容现有网关的 ACTIVE、版本 1 响应，不插入名单。
- 注册匹配依据官网注册的 profile_uuid 或经过验证的 server_uuid。既不按名称放行，也不要求先进入游戏完成绑定。正常玩家改名不影响 UUID 匹配。人数豁免不跳过准入。

## 核验和回退

- 原工程位于 MMO/Admission/Web。实际改动在同目录的 Registered 工作树，分支 `feat/registered-admission`，以 IX235 及两次正式发布补丁作为维护基线。原工程已有未提交改动，保持原样。
- 正式 Go 使用 mail244 构建时的源码快照叠加本次 gamequeue 与 httpapi 文件。原版复编 SHA-256 与现网一致。完整构建输入保存在同级 registered-build/backend-next，包含原发布的 SQL 文件字节。避免将其他工作树的旧迁移行尾带入生产。Linux amd64，CGO 关闭，Go 1.27.5，使用 `go build -buildvcs=false -trimpath -ldflags="-s -w" ./cmd/deuterium`。新程序 SHA-256 为 `f81eefa9c364a2e6460787482bcea9184f8ffe2ac19c67e6bed79299b2d47a5f`。
- 站点以 supply242 正式网页为基础，仅合入两处后台组件变更及更新引用，保留现网战区和补给管理。Go 和网页分别位于 `/opt/deuterium/releases/registered-244-53275b52aa` 和 `/var/www/deuterium/releases/registered-244-53275b52aa/dist`。双公网入口首页和四份脚本均已逐文件核对。未重启游戏服或 Velocity。
- 本地 Go 全包、管理端 144 项测试、隔离 MariaDB 的注册与撤销、队列、并发、网络和重连检查通过。浏览器使用模拟后台数据双向保存。线上只测白名单模式，网关使用随机 UUID 查验返回 NONE 和拒绝提示，四节点已恢复心跳，策略版本仍为 17，名单有效 19 条、移除 57 条。未代替真实玩家登录。
- 上一版服务目录为 `/opt/deuterium/releases/mail244`，上一版静态目录为 `/var/www/deuterium/releases/supply242-12f8e735be/dist`。如只需恢复白名单，使用页面开关。若需撤回程序，先确认当前仍是本版，切回白名单，持有部署锁后将两个 current 链接原子指回旧目录，重启 deuterium，复核 /health/ready、网关、节点心跳和白名单状态。不要回写旧队列快照。

## 视距检查

首装 244 与 243 升级样本的客户端渲染距离均为 12 个区块。四服 server.properties 的视距和模拟距离均为 10。Login 的 PvP 大厅 ix_login_meridian 在 spigot.yml 单独指定视距 18，不代表所有战区地图都使用 18。本次未调整距离。建议先试大厅 12，常规服视距 8、模拟距离 6 至 8。观察高峰时的主线程每刻耗时、区块发送量和加载延迟，复核远距离交战、农场和机器后再定。现有 QA 分散玩家区块模型仅用于比较，不能替代多人实测。
