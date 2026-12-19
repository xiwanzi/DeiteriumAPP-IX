# Stage 3 维护操作

合入不触发正式部署。只有审批通过后才可切换正式数据库、插件、任务或清理文件。按 [D9 日常备份](../d9backup/README.md) 接入，停服权限默认关闭。全量 Maven 打包依赖正式插件对应的 deuterium-mail 0.7.4，Core 与 Gateway 的目标为 Java 21。

## MySQL 8.0.45

1. 记录 C 盘余量、SHOW BINARY LOGS、当前日志位置、过期策略、参数来源和活动复制端。核实离线消费、恢复基线及重放位置。在隔离环境确认导出可导入。逻辑导入成功不能单独证明能恢复到任意秒。
2. 已批准保留 14 天且所有依赖确认后，按保留天数、最早消费位置和恢复链中最老的要求，现场重算第一个必须保留的文件。用 MySQL PURGE BINARY LOGS TO 分批清理更早的文件，核对日志连续性、延迟和卷余量。未确认前保持原保留期。严禁从文件系统删除日志。缩短过期时间也会触发删除。清理无法通过改回参数撤销。
3. 先确认所有副本和重放工具支持压缩事务，再分开试用下列动态配置，不需重启。比较新建连接、事务缓存临时文件、写入量、提交延迟和游戏主线程表现。缓存变更需新建会话。保留 sync_binlog=1 和 innodb_flush_log_at_trx_commit=1，不修改 max_connections。通过后再持久化已批准的设置。
4. 变更前记下全局值和现有持久化覆盖项，异常则按原来源恢复。关闭压缩仅影响未来写入，已经生成的压缩日志仍需兼容工具读取。

以下仅供逐项审阅，所有变更行都保留注释。

```sql
SELECT @@version, @@log_bin, @@binlog_transaction_compression, @@binlog_cache_size,
       @@binlog_expire_logs_seconds, @@binlog_expire_logs_auto_purge;
SHOW REPLICAS;
SHOW MASTER STATUS;
SHOW BINARY LOGS;
SHOW GLOBAL STATUS WHERE Variable_name IN
 ('Connections','Threads_connected','Threads_running','Max_used_connections',
  'Connection_errors_max_connections','Binlog_cache_use','Binlog_cache_disk_use');
-- SET GLOBAL binlog_transaction_compression = ON;
-- SET GLOBAL binlog_cache_size = 524288;
-- SET PERSIST binlog_expire_logs_seconds = 1209600;
```

## Amiya 防熊

只在 Amiya 使用 [CoreProtect CE 24.1](https://modrinth.com/plugin/coreprotect/version/3sehX6Sg)。校验发布文件 SHA-512 后放入 plugins，配置取 [amiya-coreprotect.yml](amiya-coreprotect.yml)，目标 plugins/CoreProtect/config.yml。采用本服独立 SQLite。只记录放置、破坏和容器存取，不记录聊天、指令、流体和漏斗。检查真实插件启动与一次隔离小范围回滚，检查短期数据库未进入长期备份。

从第 15 天开始，在原 MCSManager 安排每天 06:45 的 Amiya 控制台命令 `co purge t:14d`。首次及维护异常时核实上次清理和服务器状态后再运行。不要安排在 06:00 停服或每小时 :15 导出时段。观察库增长、清理耗时和 MSPT。出现不兼容时停止清理，安全停服后撤下插件并保留索引和配置。

发布文件 SHA-512 为 `76aad727528ddb990bbee5069f8ef3fcd018ae0bcdea89b965be2485e828633eb068672e841be64e550c8474f901a24d8c15c7bd44c2bd6c96244e1e58de0c95`。
