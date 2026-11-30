# V2.4 灾备联调候选

V2.4 分支合入了 `xiwanzi/backup-admin-ui` 的后台与两端备份控制接口。Phase 1 `backup-agent` 的采集实现沿用 `bc591626f95e`。新增的 `backup-link` 通过主动 WSS 报告采集状态、转发手动备份命令及确认 Kopia 锁定。

## 候选启动约定

- Go 服务 `backupAgents` 数组为每种宿主机配置一个账号。元素包含 `id`、`hostKind` 和 `tokenSha256`，宿主机类型为 `linux` 或 `windows`。哈希来自各自独立的部署凭据。代理连接路由为 `/bridge/backup/v1/connect`。
- `backup-link -config <path>` 的 JSON 包含 `endpoint`、`agentId`、`tokenFile`、`agent`、`agentConfig`。后四项依次为代理身份、受控令牌文件、现有 Phase 1 二进制与现有 Phase 1 配置文件。地址用 WSS，所有路径使用绝对路径。
- 生存节点 Core 配置 `backup.inventory-directory` 指向同一 Windows E 盘的专用快照目录。留空时关闭 L1 采集。Core 1.0.10 搭配 YouerModSync 0.7-deuterium.4 使用。普通快照写入使用有界队列，强制保底写入失败时终止对应恢复。
- 玩家背包恢复使用 Sync 会话围栏和保存证明。历史精妙背包与引用其外部存储的容器跳过，当前槽位上的外部资产保持原状态。快照 API 传轻量索引，回档默认值为 `0`。MEK 玩家恢复固定返回 `403 DOMAIN_ROLLBACK_DISABLED`。

## 已核验与上线缺口

Go 单测、MariaDB 10.5.23 的实际迁移与灾备接口测试、Core 和 Sync 构建、Web 111 项测试及 Vite 构建通过。代理凭据与宿主机绑定，Linux 代理上报 Windows 资产会被拒绝。生产迁移与服务切换待原定上线流程完成。

代理联调候选支持备份与锁定。地图及全服任务具备只读预检、权限校验、状态机与 SSE。实际 Windows 地图执行器、全服跨库恢复执行器以及生产低峰冒烟仍待交付。缺少对应代理能力时，执行接口返回不可用状态。

## 2026-11-30 生产准备回执（新加坡时间）

- 清理了 Linux DNF 旧缓存和已确认无引用的启动器上传临时目录。唯一构件已下载并核验 SHA-256，重复的枪包在现役工作区保留。根盘可用空间从约 4.73 GiB 恢复到 5.33 GiB。Go、MariaDB 和启动器服务复核为 active。
- 18:42 Linux 业务 MariaDB 单事务导出 132 张 InnoDB 表，gzip 校验通过。文件大小 78,074,285 字节，SHA-256 为 `46983b12d1a9d476ef8fcbd74c971c9902ace8da0ad2a64254b806fce96d2914`。备份后根盘约 5.26 GiB。
- 18:43 Windows MySQL 8.0.45 在同一导出进程备份三库共 80 张 InnoDB 表。gzip 与库内容标记检查通过。文件大小 5,539,902 字节，SHA-256 为 `ca9fa361ac7784d1f48bb39c874377f0e803a78042a11e10cb38f38ce70c5f3a`。
- 两份 SQL 压缩包都保存在各自宿主机。此记录的验证范围为导出与完整性。生产 `053`、服务切换、回档开关仍处于上线前状态。
