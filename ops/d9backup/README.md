# D9 日常备份

默认禁止停服和正式写回。网页回档的范围、接入和验收见 [RECOVERY.md](RECOVERY.md)。备份机主动拉取，仓库只放在机械盘。现有 Go 管理后台只交换请求和结果。业务机不能访问仓库。旧备份、旧任务、旧恢复开关与这套工具分开，当前均保持原状。

## 获批后的接入顺序

1. **先建受限试点仓库。** 在机械盘机用独立本地任务账号，使用 NTFS 目录 `E:\D9Backup`。复核空间、供电和休眠，先处理该目录继承的普通用户修改权，确认仅任务账号、受控管理人员和 SYSTEM 可访问。不要对整块 E 盘改权限。隔离测试子目录不作为正式仓库。备份机用 Windows OpenSSH、Python 3.8.6 以上和 Kopia 0.23.1，推荐 Python 3.12。脚本和配置放在受控工具目录，复制 `backup.example.json` 为 `backup.json`，填本机工具路径。初次接入保持 `allowStop=false`。
2. **只授予固定导出能力。** 两端各用独立非管理员 SSH 账号。备份机保管专用采集密钥，固定两端主机指纹，SSH 服务端限制来源、禁止转发和交互，强制调用下面的固定程序。采集身份不能删除历史。不要使用管理员账号或将口令写入参数、日志、项目。每端先以只读导出身份核对文件和数据库权限。
3. **Windows 游戏机。** 安装 Python 3.12、PyYAML 6.0.3 和 JDK 21 以上。部署 `calendar6.py`、`evidence.py`、`game.py`、`PveSource.java`、`assets.py`、`window.py`、`vault.py`。复制 `game.example.json` 为 `game.json`。由 DBA 预先核准 `SELECT @@server_uuid`，填入 instanceUUID。独立 MySQL 选项文件仅限读取。固定命令为专用 Python 的 `-B C:\D9Tools\game.py`，保留 SSH_ORIGINAL_COMMAND。账号需有读取游戏文件、列出表及执行导出所需权限，禁止写业务表。确认四节点指向同一实例，PVE 权威为 Odyssey。确认 pendingDirs 覆盖部署自定义的节点外部待办相对路径。默认保留 Login 下所有带 level.dat 的地图，排除项需逐一核准。正式导出不要与 DDL 同时进行。
4. **Linux。** 以 LF 部署 `linux-export.sh`、`control.py` 到 `/opt/d9backup`。强制命令为 `/bin/bash /opt/d9backup/linux-export.sh`。配只读 MariaDB 选项文件，按实际目录复核 `daily-files.example.list` 后放至 `/etc/deuterium-backup-v24/daily-files.list`。使用相对根目录的明确路径，补齐用户上传目录和服务单元，核实可读性及符号链接目标，不纳入整座 McPatch 历史仓库。出站无需连内网。
5. **只在备份机交互初始化一次。** 以任务账号执行下面命令。使用管理员已选定的一个恢复口令，由当前 Windows 用户的 DPAPI 保护。不要在相同目录重复初始化。将口令、仓库位置、Kopia 版本、启动步骤和版本资源索引保管在独立的离线恢复资料包中。换机器时用同一口令重新执行 save-password，再用 connect 只读连接已有 repo，切勿执行 init。

```powershell
.\backup.ps1 save-password
.\backup.ps1 init
.\backup.ps1 run database
.\backup.ps1 status
```

6. **验证后台及自动任务。** 仅在审批后部署配套的 Linux Go 包和 Web 静态目录，保留旧版本及环境配置。Go 进程设置 D9_BACKUP_STATE 为 `/var/lib/deuterium/d9-backup`。该目录使用 Go 与受限导出账号共享的专用组、setgid 和 2770 权限。控制脚本通过 127.0.0.1:8080 核实维护标记。备份机执行 `.\schedule.ps1 storage -WhatIf` 检查后再注册同名任务。任务凭据是 Windows 任务账号，不是仓库口令。每分钟取一次待办，每小时第 15 分钟起补当小时数据库。06:00 完整采集成功会合并 06:15 的同范围任务。开关暂停只影响自动执行。请求二十分钟过期，状态十五分钟过期。审核通过的管理角色需有 backup.read 和 backup.manage，取回还需 backup.rollback。未接入时管理页明确显示离线。
7. **最后接停服窗口。** MCSManager 需提供可信 HTTPS 或本机受信通道、受限令牌文件和四个实例 ID。先核对实例工作目录和状态，在隔离服验证保存、停止、原状态恢复与登录拦截。游戏机注册 `.\schedule.ps1 watchdog`，它在本机发公告并恢复遗留窗口，不调度备份。允许专用账号维护工具目录下的窗口记录、心跳和公告记录，以及 Velocity 插件目录内的 d9-maintenance 控制文件并只读 d9-accepted 回执。须配套新网关，在隔离环境通过断连测试后才允许将 allowStop 改为 true。北京时间 04:55 起预检，05:00 起通知，06:00 每个运行节点至少有一次提前预告被面板接受且复检通过时封入口并正常下线。常规提醒可迟到 30 秒，内容使用实际剩余时间。最后十秒按服独立倒数，漏发数字不补发也不影响维护。面板接受指令并不保证每名玩家看见消息。手动停服仍要求空服。采集传输预算 18 分钟，游戏端到 20 分钟接管，仅重启主动停止且未就绪的节点。网关及后台标记约 30 分钟过期，超时需人工核对。存量消息和跨服操作须对账。

## 日常操作与恢复

停服采集时，机械盘主机通过内网直接读取当次完整资源，按发布索引校验制品。无需先取回上一份快照。数据采集结束后先恢复开服，随后在机械盘上计算整份清单并交给 Kopia 去重入仓。开服成功和备份完成分别核实，完整快照必须已入仓且无缺项。

管理页只需“自动备份、立即备份、恢复数据”。工作台提示离线、缺项、容量不足和连续失败。数据库按 48 小时与 7 日保留，世界、完整档各按 7 日与 4 周，发版前完整档保留最近 3 份，固定完整档手动解锁。Kopia 负责加密、压缩、去重、过期和维护。定期检查计划任务、容量及自动维护状态，必要时用 verify 做全读校验、maintenance 做原生完整维护。只在备份机上执行。

- 版本切换前用“发版前备份”，等完整记录落库，检查制品与数据库配套。没有空服窗口就推迟切换。源端时间按来源单列，小时档不视为跨系统一致点。导出失败保留其他成功分项，旧三库保护在新链路验收前继续运行。
- 管理页按时间取回到空的 restore 子目录。命令行可用 `.\backup.ps1 restore 批次号` 或 `.\backup.ps1 restore 批次号/mek`。可选分项为 login、amiya、odyssey、mek、mysql、sqlite、mariadb、players、resources、linux-files。批次信息见 status 输出。遇到中断时先检查 work 中的残件和空间，保留上个好版本。隔离取回目录禁止复用、禁止自动覆盖生产。
- 隔离 Windows 主机上用 Python 3.12 运行下列导入演练。只用可信自有备份。需要可独立启动的 MySQL 与 MariaDB 工具目录。程序不接受外部数据库连接，禁用 TCP、事件调度与复制，不启动业务服务，临时实例退出后删除。旧批次仅记录导入。新批次需要同一次导出的摘要、两端来源存在性标记和隔离复导比对均通过，收据仅指数据库业务校验。

```powershell
python -B .\drill.py D:\Isolated\batch --mysql-home D:\Tools\mysql --maria-home D:\Tools\maria --receipt D:\Isolated\checked.json
.\backup.ps1 accept D:\Isolated\checked.json
```

- 安装回档组件并验收后，按资产单独开放线上恢复。单人先对照玩家同步、物品、余额、外部背包、邮件、订单及唯一回执，只修选定记录。单世界先在独立节点检查坐标、建筑、设备、容器和维度，禁止整库回滚。整服先冻结结算，核对活动租约和已删账号，恢复对应制品后在断网环境启动。旧会话、持有租约和跨服锁不得直接复活。已发未回执、已领邮件、库存已扣、跨服中断、REVIEW 一律逐项核对，无法确认时禁止自动重发。
- 正式覆盖前另做一份当前完整快照并确认取回。失败切回原服务、原配置和保护快照。未通过验收不得停原异地链路或改旧保留策略。

## 本地验证

在此目录设置 D9_TEST_KOPIA 为受信 Kopia 程序路径，使用 Python 3.12、PyYAML 和 JDK 运行 `python -B -m unittest -v`。Go 在 backend-next 执行 `go test ./...`。Web 在 web-app 执行 `node --test src/*.test.mjs` 和构建。浏览器隔离样例使用本地 Chrome 与 Python Playwright，执行 `python qa/backup_daily.py`。样例不进入发布页面。

## 维护前的存档确认

当前 Sync 的普通退出在同一事务保存玩家数据并把会话改为 OFFLINE。备份前按 UUID、背包域、节点和会话版本核对，要求租约已释放、没有未完操作或错误、玩家数据存在。恢复、撤销等显式操作仍须各自的保存回执。MEK 若未加载 Sync，则以世界和本地玩家数据的离线采集为准，不能据此声称可跨服恢复。网关重启会继续执行已确认且没有过期的维护窗口。

新导出还核对公会状态、付款、发款以及 FXEasy 账本、行情和交易回执。通过实际导入与重新导出比较内容，不能使用旧收据把新表标记成验证通过。数据库和防熊的配置见 [维护操作](../stage3/README.md)。


## 四库仅含表和视图时的最小权限

MySQL 8.0.45 的 SHOW EVENTS 需要 EVENT 权限，普通只读账号无法可靠判断是否存在事件。由具备完整元数据可见性的 DBA 在新建的独立运维库中提供只返回三个计数的视图。先核对不存在同名库和视图，不要覆盖现有对象。对下列四个库授予专用导出账号 SELECT 和 SHOW VIEW，不需要授予业务写入、EVENT 或 TRIGGER。此处示例假设当前账号为 d9export@localhost。

```sql
CREATE DATABASE d9backup_meta;
CREATE SQL SECURITY DEFINER VIEW d9backup_meta.object_counts AS
SELECT
 (SELECT COUNT(*) FROM information_schema.events WHERE event_schema IN ('minecraft','deuterium_core_v2_test','deuterium_mail_v2_test','deuterium_pve')) AS scheduled,
 (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema IN ('minecraft','deuterium_core_v2_test','deuterium_mail_v2_test','deuterium_pve')) AS routines,
 (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema IN ('minecraft','deuterium_core_v2_test','deuterium_mail_v2_test','deuterium_pve')) AS triggers_count;
GRANT SELECT ON d9backup_meta.object_counts TO 'd9export'@'localhost';
```

随后在 game.json 的 database 设置 tablesOnly 为 true。导出前后都要求三个计数明确为零，任意对象出现、计数缺失、查询失败均拒绝该次采集。保留原有全对象模式作为默认值。引入新对象前先切回全对象导出，核准相应权限并演练复导。每次变更数据库对象时避免与采集并发。

## 仅绑定四个实例的面板账号

当面板关闭 API 密钥时，使用专用普通账号，只绑定配置中的四台实例。设置 panel.user，panel.keyFile 指向受限目录里的独立凭据文件。程序按需登录、获取会话令牌、逐实例核对目录和状态，退出时注销。禁止把管理员密码或浏览器 Cookie 写入配置。未设置 user 时保留已有 API 密钥模式。检查页面权限和实例状态后再启用调度。

Windows 计划任务显式传入 backup.json 绝对路径，避免 Windows PowerShell 5.1 在脚本参数默认值中无法定位脚本根目录。采集端不用复制 Java 日志锁或 Velocity 临时维护标记，恢复后由当次维护流程重新生成。
