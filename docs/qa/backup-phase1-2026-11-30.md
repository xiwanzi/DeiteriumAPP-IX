# Deuterium IX 备份 Phase 1 原型

2026-11-30，基于主仓 `56ca3cb`。用于隔离验证。当前仓库内容包括备份代理、Windows 本地世界保存租约、Linux 作业、MCSManager 自启验证和 CoreProtect 配置候选。真实宿主机、RainS3 和空白机恢复门禁待实测。

## 准备隔离环境

1. Windows 准备独立 E 盘及隔离 Youer 实例。Linux 使用隔离 MariaDB 主机。在两个宿主机同步时钟，备份批次取新加坡时间。使用对应操作系统的 `sqlite3` 和 Kopia 0.23.1。Windows 的客户端、导出工具和隔离实例均使用 MySQL 8.0.45。
2. 将 `ops/backup/windows.example.json` 或 `linux.example.json` 复制到宿主机运行目录。路径、库名及锚点按生效配置填写。Windows 为每个使用对应插件的常驻节点配置一条来源，代理会比较同角色的端点、模式和 schema。示例写出 Amiya 的四种来源，另外节点需按安装实际补齐。
3. 给运行身份配置仅备份用的数据库用户。选项文件从 `[client]` 读取。为导出目标库的表、视图、触发器、例程和事件按数据库版本授予所需权限。Kopia 密码、数据库选项文件及 S3 凭据设为仅服务身份可读。Windows 上的代理目录必须在 E 盘。核对应用和环境各自保存的制品清单，使用真实版本的归档指纹及可获取的 HTTPS 下载路径。
4. 放置代理二进制并创建备份目录。先执行 `backup-agent -config <path> preflight` 检查数据库、空间与世界路径，再执行 `prepare-repository` 初始化加密仓库。已有仓库可执行 `configure-repository` 加载策略。Kopia 快慢维护由运维独立安排低峰时间，使用相同的 repository.config、缓存目录和 Kopia 密码。

```sh
cd backup-agent
go test ./...
go build -trimpath .
```

## 备份与校验

- 两台宿主机的 `serve` 各自按同一整点生成 `b_YYYYMMDD_HH0000`，Windows 另每半小时执行 PVP SQLite，并于 04:00 执行配置备份。该批次将两侧的独立事务归组，快照起止时间可从报告读取。导出没有获取全局读锁，也没有记录 binlog 位点。时间差和业务账本对账需要在恢复演练验证。
- 手动执行 `backup-agent -config <path> -batch b_20261130_050000 run db`，或执行 `run sqlite` / `run config`。发版前可通过 `-pin run config` 锁定配置快照。用 `runs` 读 JSON 行回执。只用 `SUCCEEDED` 及成功报告中的快照对象进入恢复演练。同作业同批次只登记一次。重启后下一次同队列作业会将中断的 `RUNNING` 标为 `FAILED`。
- Windows E 盘按备份目录总用量核对 180 GiB 准入及全卷剩余。Linux 根盘低于 5 GiB 时拒绝本地热备，目录总量以 1 GiB 准入。低水位下 Linux 的 05:00 冷备直接在有内存上限的压缩加密流中生成，结果写服务日志。
- 登录 PVP 使用两次 SQLite Online Backup，将两份分别通过 `PRAGMA integrity_check` 的完整副本一并归档。两个文件来自独立 SQLite 写事务。还需用隔离 Login 实例核验蓝图抽取与待恢复记录。配置快照包含管理员填写的制品清单。
- Kopia 0.23.1 要同时提供快照源位置和 `--stdin-file`。已有回执中的 `snapshot.rootEntry.obj` 可用 `kopia show <object>/<entry>` 读单个备份条目。Windows DB 条目名为 `game-mysql.sql`，Linux 为 `business-mariadb.sql`，另有 `login-pvp.tar` 和 `server-config.tar`。在隔离环境解开 tar 或导入目标实例。 [Kopia 快照命令](https://kopia.io/docs/reference/command-line/common/snapshot-create/)
- 冷备默认关闭。启用时，`cold` 配置需要 `endpoint`、`bucket`、`region`、`pathStyle`、`recipient`（age 的公开 `age1…` 接收者）和 `credentialsFile`。凭据文件为含 `AccessKeyID`、`SecretAccessKey` 及可选 `SessionToken` 的 JSON。下载解密身份在独立机器保管。本机完成加解密演练后，再为隔离候选启用测试桶。
- 冷备在 05:00 Linux 和 05:15 Windows 运行，上传总配额在两端分别按 150/750 MB 每日、850/4,100 MB 前缀使用量执行。每端每天一次条件 PUT，限速 3 MB/s，读取独占备份前缀的可见用量。Linux 对象为 age 加密的 zstd SQL，Windows 为带批次清单的 age 加密 zstd tar，包含 MySQL、两份 Login SQLite 和核心配置。桶生命周期、非当前版本、Object Lock 和策略需在实际桶复测。活跃玩家快照及精妙背包数据接入待后续阶段。 [S3 条件写](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)

## Windows 自启与世界原型

- 在隔离宿主机核对实际 MySQL 8.0.45 服务名，将该服务设为 Automatic，并设置 10/30/60 秒恢复动作。现有 MCSManager Daemon 的服务包装器先运行 `Test-McsmBoot.ps1 -WaitForMySql`，其服务依赖包含真实 MySQL 服务。脚本依据 `AllowlistPath` 中四个实例 UUID 与实例配置验证启动名单。清单只需填写 `Velocity`、`Login`、`Amiya`、`Odyssey` 四个键。用 `Register-BackupAgent.ps1 -WhatIf` 检查依赖，再在隔离机注册延迟启动的代理服务。实际重启需验证 MCSManager 版本对 `eventTask.autoStart` 的行为。 [MCSManager 实例配置位置](https://docs.mcsmanager.com/ops/config_files.html#instance-data-location)
- `worldPrototype` 初始关闭，只能手动运行。在隔离 Amiya 和 Odyssey 的 Core 配置分别指向代理目录下 `world-control/amiya` 和 `world-control/odyssey`，为节点运行身份与代理设置专属写权限。确认 MEK 停止且 `session.lock` 可以独占后，在 Windows 以具备 VSS 权限的服务身份执行 `run world`。两节点需完成 flush 并确认同一租约释放，Go 只归档 15 秒内创建的卷影。Core 的 watchdog 在游戏线程可执行的首个 tick 恢复 autosave。真实 Youer flush 的耗时、Mod 持久化一致性、VSS 容量和孤儿恢复均需在隔离 Windows 实测。 [Microsoft VSS 创建接口](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/vsswmi/create-method-in-class-win32-shadowcopy)
- 可选的 `ops/backup/Measure-WorldBackup.ps1` 以 `-RunKind full` 或 `incremental` 包装 `run world`，输出同批次租约释放耗时、两节点 Paper tick 时长 P95/P99、E 盘平均传输时延、原始样本、VSS 差异区已用峰值及快照回执。空仓用于首轮，第二轮在相同仓库及源路径运行。缺少有效采样会将本次证据标记为失败。 [Paper tick 时长](https://jd.papermc.io/paper/1.15.0/com/destroystokyo/paper/event/server/ServerTickEndEvent.html) · [Windows 磁盘平均计时公式](https://learn.microsoft.com/en-us/previous-versions/ms938538%28v%3Dmsdn.10%29)
- CoreProtect 精简模板只适用于隔离 Amiya。请按实际插件版本合入 MySQL 选择项。每日 04:45 可由 MCSManager 控制台调度 `co purge t:10d`。普通 purge 使用无 `#optimize` 的命令。审计库独立，不加入数据库备份清单。 [CoreProtect purge 命令](https://docs.coreprotect.net/commands/#co-purge)

## 核验结果与阶段依赖

| 门禁 | 本机证据 | 实机待补 |
| --- | --- | --- |
| QA-1 | MySQL 8.0.45 两个隔离实例。四种配置指向三个测试库，单进程导出，经 Kopia 取回并导入另一实例，确认四条业务测试记录，排除审计库和非 InnoDB 误入 | 游戏宿主的四种插件配置、具体锚点及对照记录 |
| QA-2 | 两份 SQLite 都在 WAL 连接打开期间备份，经 Kopia 取回、age 加解密和完整性检查，读回测试记录 | 隔离 Login 起服验证正式蓝图与待恢复数据 |
| QA-3 | Core 构建，Go 拒绝其他批次的 ACK 和过期释放 | Windows 真 VSS、首次与增量的 freeze/MSPT/IO 数据、真实 Youer 世界起服 |
| QA-4 | Windows VSS/纯 DB 空间边界和 Linux 根分区阈值测试 | 隔离环境实盘注入 |
| QA-5 | 本机加密包可解密并恢复 SQLite。RainS3 测试桶首次条件 PUT 成功，同键二次 PUT 为 412 | 连续 3–5 天、权限/生命周期、独立机器下载及恢复 |
| QA-6 | 有隔离 MySQL 和 SQLite 恢复组件 | 空白机实测、完整制品可取回性、跨库对账、已清账号复核、登录与领取测试邮件 |
| QA-7 / QA-10 | Phase 2 通过后实施 | 玩家恢复、地图与全服任务 API、SSE 与审批验收 |
| QA-8 | PowerShell 白名单校验接受四常驻实例，拒绝设置了自动启动的 MEK | 无人值守物理重启、真实 MCSManager、自启进程、Agent WSS |
| QA-9 | 中断导出后 Kopia 列表没有成功保存的快照 | S3 故障、杀进程、实盘空间不足时真实进服、背包保存、切服和邮件领取 |

2026-11-30 16:19 RainS3 可列前缀，桶 Lifecycle、Object Lock 查询分别返回 `NoSuchLifecycleConfiguration`、`ObjectLockConfigurationNotFoundError`。测试在 `backups/cold/qa/` 保留一个 44 字节合成对象。删除权限和四天保留尚未验收。`ops/backup/s3-lifecycle.example.json` 提供两条限于备份端前缀的候选规则，需在目标桶核对并合入已有配置。

2026-11-30 16:29 RainS3 已合入并读回核验两条规则。它们仅匹配 `backups/cold/linux/` 和 `backups/cold/windows/`，对象到期为 4 天，未完成分片清理为 1 天。应用前两前缀各有 0 个对象。四天实际到期与连续 3–5 天的体积记录仍待观察。

已有仓库的 `components.lock.json` 是历史清单。Phase 2 必须从实际可取回制品建立当前运行版本清单。恢复实验应冻结所有业务写入和异步队列，再用同批次双侧数据库加 Login SQLite，在隔离环境核对订单、邮件、同步保存证明、余额及删除/撤销记录。实测登录并领取测试邮件后记录 RTO。
