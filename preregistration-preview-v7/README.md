# 公测预约线上源码

本目录对应 2026-12-16 模型展台更新。网站入口组件来自同仓库 official-web，构建需先在 web-app 按锁文件安装依赖。使用 Node 20.19+ 或 22.12+。

在干净工作树把已核验的 Deuterium-IX-Reservation-OSS-20261216.zip 解压到独立目录。将下方第一个参数换成包含 assets 子目录的父目录，第二个参数为新的空目录。

~~~sh
node source/build-existing.cjs /path/to/unpacked /path/to/output
~~~

脚本先按 source/release-assets.json 核对 189 个网站交付资源的摘要，再从源文件构建四个线上文件。素材也可以从已发布的 openbeta-20261216 版本目录按清单取得。原始视频、设计预览及本机构件不纳入版本库。仅有编辑母版时才使用 pack-web.cjs 的转码流程，避免对已上线文件二次转码。

[发布与验收记录](../docs/deployment/reservation-20261216.md)
