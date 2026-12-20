# 网页回档

## 管理员使用

玩家背包在「玩家背包」下按玩家和时间查找，登录有权限的生存服管理角色查看实物。恢复及撤销都先保护当前背包，在线以 Sync 持久化回执为准，离线在下次进入生存域时办理。外部背包、余额、经验和交易保持不变。

「地图回档」选目标和时间，「整服回档」只列出完整、手动固定及发版前的整套副本。填写原因并输入目标英文名确认。管理员手动操作只接受空服，不踢在线玩家。地图回档只要求目标服为空。04:55 到 06:30 留给每日维护。

- 地图仅换主世界、维度和实例附加地图，保留当前的 playerdata、players、stats、advancements 及共享数据库。Login 还要有同批的两份 SQLite，拒绝只有地图的批次。MEK 地图开关与独立的玩家域分开。
- 整服指同版本游戏数据。使用同批四服地图、玩家文件、待办、四个游戏库、Login 两库及本机批准的业务表。游戏制品清单必须匹配。游戏配置只替换列出的非执行文件。网站程序、当前凭据、登录、权限、审计、独立 CoreProtect 事件库及未列出的业务表不回退。跨版本切换先按发布流程对齐版本。单独数据库取回继续用于隔离核对。
- 普通备份和回档共用一个调度。网页每 5 秒查看执行状态，机械盘每个阶段以及长任务期间每 45 秒发状态。任务被接收时还没有回档成功，看到“恢复完成，已重新开放”才表示目标已就绪并完成放行。整服过程中 Go 服务短时停止，页面可能暂时读取失败。保留任务号并等待恢复，禁止重新点一次碰运气。

## 接入清单

1. 保留现有生产副本和完整的原程序包。Go 运行新增的 061 迁移，新增地图默认关闭。部署对应后台、Go 和 Velocity 网关，核对实际端口与 window.PORTS 一致。只开放已验证目标。先更新控制端和游戏端，再更新机械盘。
2. Linux 原只读入口更新 linux-export.sh、control.py，保留原有路径与服务环境。Go 的 D9_BACKUP_STATE 与控制脚本使用同一目录。恢复审核日志在该目录 recovery-audit 下，仅允许 Go 账号管理。禁止通过反向代理开放内部检查路径。
3. 机械盘更新 runner.py、recovery.py 和配套脚本。新安装的调度为长任务留 120 分钟，已注册的任务要核对实际执行上限。沿用原有身份与主机公钥校验，恢复专用 SSH 身份可用 recoveryIdentity 指定。gameRecovery 与 linuxRecovery 分别填写两端受限的恢复账号地址。restoreTargets 只填已验收的 amiya、odyssey、mek、login、cluster。restoreConfigs 是相对资源根的文件白名单，与游戏机 configs 对应，例如 amiya/config/example.toml。默认均为空。
4. 两端使用独立专用账号，原 d9export 保持只读。只允许备份机来源，禁用终端、转发、其他命令，SSH 强制命令指向本机 Python 3.12 的 -B -X utf8 和 recovery_host.py 绝对路径。原命令只能为 recover。脚本、配置和身份文件由部署管理员维护，接收账号不能改代码与配置，不得把普通交互 SSH 用户作为恢复账号。按角色复制 recovery.game.example.json 或 recovery.linux.example.json 为 recovery.json。账号需读写专用工作目录，禁止其他普通用户读出快照。具体权限单独核准。
5. 游戏机脚本目录包括 game.py、assets.py、vault.py、window.py、calendar6.py、recovery_files.py、recovery_sql.py 和 recovery_host.py。共用原 game.json、面板受限身份、网关回执目录和恢复锁路径。恢复账号只需对指定地图、配置清单及玩家目录有切换权限。工作目录和目标在同一卷，路径保持简短，例如 E 盘根目录下的 D9Recovery。不要嵌套在地图、服务器或玩家目录中。
6. 只有整服回档需要 Linux 写回端。部署 vault.py、recovery_sql.py 和 recovery_host.py。允许受限账号按脚本中的固定参数对 deuterium.service 执行 stop、start、is-active，且可读恢复锁。SSH 和控制脚本必须独立于被暂停的业务服务。先验证 Go 就绪接口。确保所有其他业务写端也已停止，不能保证时不要开放整服。
7. 数据库使用仓库以外的本机受限选项文件。按实例授予只读导出权限和指定表的 SELECT、INSERT、DELETE 权限。禁止全局管理、文件访问和 DDL。游戏机身份值由 server_uuid、端口、版本按斜杠连接。Linux 用 hostname 冒号 server_id、端口、版本。业务库 businessTables 逐表核准，包含关联的游戏订单、库存及回执表，保持关联完整。不接纳任意 SQL、触发器、外部事件和未验收格式。处理前核对同版结构、关联、可用空间和实例身份，版本、结构或内容不匹配应先查原因。
8. 需要 backup.manage 与 backup.rollback，查看需 backup.read。主管仅对通过本机演练的资产设置 backup_asset_states.online_rollback_enabled。键分别为 domain:survival、world:amiya、world:odyssey、world:mek、world:login 和 system:cluster。domain:mek 始终禁用。网页不提供修改自身放行开关的操作。目标还须同时存在于机械盘的 restoreTargets 和接收端的 targets 中。

## 异常处理与回退

- 每一批都在恢复端工作目录新建独立任务目录，保存 job.json、路径清单、原目录和数据库保护副本。机械盘保留 recovery-log。限制目录权限和空间，管理员完成验收后可按归档要求处置过期残件。当前版本不会自动删除原目录。
- 如果尚未开放，执行错误优先尝试退回。若放行应答丢失、退回不成功或工作进程中断，会显示“需要人工核对”。此时停止自动覆盖。由管理员按同一任务号核对各端 job.json、原目录、数据库导出与线上实际状态，不要直接删除恢复锁。只在核准数据、所有相关实例和业务健康并确认没有同批运行进程后解除。重新开放后产生的新数据必须先单独保留。
- 正常切版回退应在没有进行中的回档时执行。先关闭目标恢复权限，再停用恢复写入账号，退回上一版程序和配置。不要把 061 已执行的迁移倒回，不删除快照。
