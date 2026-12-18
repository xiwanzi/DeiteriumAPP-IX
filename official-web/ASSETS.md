# 素材来源

首页主视觉和居民实景采用用户现有实机图片。第 61 版四张玩法装饰背景使用内置图像生成工具，来源见下文。第 53 版按用户明确要求临时试用少前 2 设定页背景；其他前景内容图继续使用原有素材。V4 原始规划草图用于菜单预览，地图采用用户提供的完整参考图。

第 56 版玩法四组图标改用 [Google Material Symbols Sharp](https://github.com/google/material-design-icons) 的实心 48px 光学尺寸 SVG：holiday_village、explore、shield、rocket_launch，原字节保存到 assets/play-icons/。页面只覆盖填充色，保持原路径；Apache-2.0 许可保存为 LICENSE.txt，来源与 SHA-256 见同目录 source.json 以及 assets/sources.json。白带底部标识、登记矩阵与切图箭头仍为本项目矢量图形，采用实心与负形处理。

第 60 版工业标识替换为同系列 factory_fill1_48px.svg，来源、SHA-256 和既有 Apache-2.0 许可同上。第 60 版共享纸面方案已由第 61 版替换。

第 61 版保留世界观的原 gf2-setting-reference.png 背景，GAMEPLAY 衔接采用 archive-paper-grain.svg。四组玩法背景使用内置 image_gen、以原背景为风格参考分别生成；项目文件为 assets/chapter-backgrounds/paper-{leisure,anomaly,combat,industry}-v61.png。主题依次为街区聚会、异常遗迹、战场工事、工业设施；均为装饰插画，不标注为玩家实景。原始生成文件复制入项目，来源与 SHA-256 见该目录 source.json，完整提示词见 output/playwright/deuterium-chapter-paper-v61/prompts.json。

第 62 版按用户要求撤回四张玩法背景并移除玩法区纸纹；上述生成文件仅作历史留档，当前页面不引用。世界观原背景继续使用。

第 58 版世界观点云的五个标识使用 [Phosphor Icons Fill](https://github.com/phosphor-icons/core) 原始 SVG：globe-hemisphere-west、asterisk、crosshair、sword、alien，分别对应未来、虚爆、HELENA、残像及利维坦。五个标识共用 256px 网格和实心风格，原始文件及 MIT 许可保存在 assets/lore-icons/；页面只组合分组和继承填充色，来源与校验值见 source.json 与 assets/sources.json。

| 本地文件 | 来源 | 用途 |
| --- | --- | --- |
| `fonts/HarmonyOS-Brand-Bold.woff` | 由项目既有 `HarmonyOS_Sans_SC_Bold.ttf` 提取字标字符，沿用小预览中用户确认的 Bold 700 文件 | 第 72 版首页 DEUTERIUM IX 字标，UTE 通过局部字距连接；许可见 fonts/HarmonyOS-LICENSE.txt |
| `play-community-gathering.png` | 用户附件 `codex-clipboard-d6f59ce0-f28b-4074-a42e-faed6d193dfd.png`，原字节复制 | 休闲社交“相聚此刻”；第 59 版仅在网页中放大 4% 去除白边 |
| `play-night-combat.png` | 用户附件 `codex-clipboard-35ea7d82-7e26-4e67-9cef-e19000c6360a.png`，原字节复制 | 现代战争第二张“玩家对战” |
| `scene-crystal-tower.png` | 用户截图 `Deuterium_VIII/.minecraft/screenshots/2025-12-01_01.46.35.png`，原字节复制 | 首页第五张“晶光之间” |
| `scene-balcony.png` | 本次第三张附件 `codex-clipboard-17c1fabd-2101-45a8-86ec-334d5d522dbb.png` | 首页、菜单、居民群像 |
| `scene-cafe.png` | 本次第二张附件 `codex-clipboard-0c3b3d32-26ae-4666-aaf2-8e3bb054b96c.png` | 首页、菜单、居民群像 |
| `scene-interior.png` | 本次第一张附件 `codex-clipboard-f0255fbf-7c11-4fd5-9413-4f0be3daf586.png` | 居民群像 |
| `slide-bridge.webp` | V4 已有素材；原始截图 `Deuterium_VIII/.minecraft/screenshots/2025-12-22_00.54.20_2.png` | 首页、菜单、群像 |
| `slide-evening.webp` | V4 已有素材；原始截图 `Deuterium_VIII/.minecraft/screenshots/2025-12-22_00.57.38.png` | 首页、世界观、菜单、群像 |
| `slide-plaza.webp` | V4 已有素材；原始截图 `Deuterium_VIII/.minecraft/screenshots/2026-05-30_21.07.21.png` | 菜单、群像 |
| `slide-shop.webp` | V4 实景；早先用户提供的街角花店截图 | 都市生活、世界观、菜单、群像 |
| `slide-friends.webp` | V4 实景；早先用户提供的四人合影 | 首页、菜单、群像 |
| `friends-close.webp` | V4 实景；早先用户提供的双人合影 | 菜单、群像 |
| `pve.webp`、`pvp.webp` | V4 已有的实际开发界面截图 | 玩法详情，保留开发预览标注 |
| `sketch-city.webp` | 用户指定的 V4 原图，1600 × 533；`plan/deuterium-website/v4/assets/sketch-city.webp` | 世界观菜单预览、图文馆预览；第 23 版新增世界观首屏的点云式采样展示，原文件不变 |
| `industry-blueprint.svg` | 从本项目 `pencil-orbit.svg` 的已有路径生成清晰线稿版本，保留 1200 × 700 原比例 | 第 23 版工业航天工程示意 |
| `rocket-launch-voxel.png` | 用户 2026-09-12 火箭体素化会话的最后一版 `exec-82319148-e9b4-4b63-9475-20e17a4f95d3.png`，2061 × 763，原字节复制 | 第 24 版工业航天；明确标注“体素插画 / DSA 火箭发射” |
| `world-map-reference.jpg` | 本轮 `codex-clipboard-2d821943-a83e-4f83-8431-421e75d86e0a.jpg` 原文件，1254 × 1254 | 地图菜单预览与参考地图 |
| `emblem-original.png`、`favicon.png` | V4 使用的已确认 IX 徽章，原始来源 `gm1/output/d9-emblem/deuterium-ix-approved-original.png` | 全站 Deuterium IX 标识 |
| `geist-latin.woff2`、`geist-mono-latin.woff2` | 本地 SIMMC 归档中的 Geist / Geist Mono 字体 | 保留首页主字标；Mono 原文件保留。见 `FONT-LICENSE.txt` |
| `fonts/HarmonyOS_Sans_SC_*.woff2` | 终末地官网实际字体文件 | 中文 Regular、Medium、Bold |
| `fonts/HarmonyOS_Sans_SC_*.ttf` | 华为官方 HarmonyOS Sans 完整字体包，原字节复制 | 补齐网页字库中缺少的汉字；见 `fonts/HarmonyOS-LICENSE.txt` |
| `fonts/Gilroy-*.woff2`、`fonts/Novecentosanswide-*.woff2`、`fonts/SpaceGrotesk*.woff2`、`fonts/Roboto-*.woff2` | 终末地官网实际字体文件 | 用户要求的本地字体试用；分工见 `styles/endfield-typography.css` |

三张本次附件、V4 选用文件和原彩色徽章均进行原字节复制，校验值在 `sources.json`。CSS 裁切与展示不改动文件。

第 17 版只保留世界观的室内实景与 FAQ 的咖啡馆页头。玩法、地图、居民准则、关于我们及资源中心采用 `ornament-*.svg`，分别为方块、等高线、纸页、曲线和连接节点，均为代码绘制的淡色矢量点缀。正文展示图片及图文馆预览继续使用原始素材；没有新增 AI 图片、角色、影片或 3D 素材。

第 19 版玩法页不再使用方块页头或裁切照片。`pencil-*.svg` 为四种玩法分别绘制场景关联物件，使用静态颗粒、细线和不规则叠笔。全部游戏图片仍为原始文件，以原比例整图展示。异环、鸣潮和终末地仅用于页面构图参考，没有下载其游戏画面用于本原型。

旧 V4 的 `industry.webp`、`island.webp` 没有复制。没有使用 `concept-world`、`concept-warfare`、`concept-industry` 作为主视觉。

第 23 版直接查看终末地官网的玩法与世界观构图，仅调整这两页。参考截图保存于 `output/playwright/deuterium-redesign-v23/endfield-play-reference.png` 与 `endfield-world-reference.png`，不作为网页内容素材。世界观展示使用本地城市草图的像素采样，不依赖外部模型或渲染库。

第 24 版按用户要求恢复已有 DSA 火箭体素插画，保留实体体素造型、自然烟雾、火焰与夜间光晕；没有重新生成或修改该图片。来源与 SHA-256 已加入 `sources.json`，历史原稿与当前文件的比对保存在 `output/playwright/deuterium-cohesion-v24/preserved.json`。工程线稿文件继续保留供历史版本查看，当前玩法不再使用它。

第 25 版按用户确认使用自有点云：城市从已有 `sketch-city.webp` 的轮廓点扩展为具有纵深的概念体积点云；维度桥由本项目代码生成环体、支撑框架和平台的三维表面点。两者为概念表达，城市纵深为推定，并非原建筑的测量模型。没有重新生成图片，没有在成品中使用终末地的模型或代码。官网模型仅用于研究旋转、扫描和显示比例，研究文件保存在 `output/playwright/deuterium-lore-v25/reference-models/`；渲染模块没有引用这些文件。

第 26 版新增 `assets/lore-models/eos-helena.xyz.bin`：来自用户提供的 `[Tacz1.1.5+] EOS_Dawn Goddess Lab ver1.1.0-hotfix1.zip` 中 `assets/eos/geo_models/gun/eos_helenas_nail_geo.json`，武器 ID 为 `eos:eos_helenas_nail`，中文原名为 EOSlab「艾莲娜之钉」电磁轨道质量投射器。根据原始骨骼和部件几何、逐面 UV 与纹理透明度采样得到 70,548 个三维表面点，保留实体武器、内置瞄具与弹药；排除手臂占位和悬浮 HUD。导出脚本为 `tools/extract-helena-pointcloud.py`，原枪包未修改。模型和归档哈希、点数、边界及剔除列表保存在 `assets/lore-models/eos-helena.source.json`。原始模型与纹理的取证副本仅位于本轮检查输出目录，网页不加载取证文件。

几何转换参考 [TaCZ 原始 Bedrock 渲染器](https://github.com/MCModderAnchor/TACZ/tree/1.20.1/src/main/java/com/tacz/guns/client/model/bedrock)，用于核对旋转顺序、父子骨骼坐标和逐面 UV。圆环交互再次核对终末地官网：其装饰旋转使用模型当前角度，本轮采用同一状态驱动自绘圆环与自有点云。

第 27 版新增 `assets/lore-reticle-endfield.png`：终末地官网原始圆环装饰图，1110 × 1110，RGBA，原字节保存；来源为 <https://web.hycdn.cn/endfield/official-v4/_next/static/media/ring.5ce6e2bd.png>，SHA-256 为 `4c1bb38a4e3089aaa7fb08cbb2470606d2ad6a2ccaaf287c8b7c0f7002cc8d44`。用于用户要求的四段弧线和弧间刻度复刻，不包含终末地角色或模型数据。

第 27 版新增 `assets/lore-models/cataclysm-ignis.xyz.bin`：来源为用户提供的 `C:/Mod/Minecraft/Deuterium_VIII/.minecraft/mods/L_Enders_Cataclysm-3.31.jar` 中 `com/github/L_Ender/cataclysm/client/model/entity/Ignis_Model.class`，对应中文“焰魔”。脚本 `tools/extract-ignis-pointcloud.py` 使用 JDK 的 `javap` 只读取并解释模型构造器的几何设置，没有加载或运行 Mod。保留原父子部件、默认旋转、方块膨胀和镜像、箱体 UV、主体及盾牌纹理透明度，共采样 78,033 个点。未重新绘制或生成 Boss 模型，Mod 原文件不变。源文件、归档和导出数据的哈希见同目录 `cataclysm-ignis.source.json`；构造器与几何取证位于本轮检查输出目录。

第 28 版第一项改为代码原创的星球“未来”。其 124,167 点由均匀球面采样、虚构地貌场和薄云层生成，没有使用外部星球或地球测绘模型。虚爆复用该星球的球面，并加入原创冲击环与余尘，共 90,000 点；两者生成逻辑与完整过程位于 `lore-pointcloud.js`。

第 28 版新增 `cataclysm-leviathan.xyz.bin` 及对应 `.normals.bin`：来自用户指定 3.31 JAR 的 `com/github/L_Ender/cataclysm/client/model/entity/The_Leviathan_Model.class`。保留原部件、方块与透明纹理，使用原关节张开四颚并轻微弯曲尾部，作横向展示。共 107,972 点，原 Mod 不变。模型、原归档、导出 XYZ 与表面法线的哈希见 `assets/lore-models/cataclysm-leviathan.source.json`。

艾莲娜与焰魔的 XYZ 几何继续沿用，增加逐点对应的真实表面法线文件 `.normals.bin`，用于体积层次与表面方向区分。WebGL 浮点缓冲能力参照 [MDN 扩展文档](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_color_buffer_float)，点核、弱羽化与亮度压缩的视觉依据仍为终末地实际官网；新渲染与虚爆过程由本项目独立实现。

第 29 版进一步调整原创星球：分层球面采样加入微小偏移，生成海岸线与昼夜层次，核心表面和薄云共 124,165 点。未来与虚爆使用相同场景数据和属性；同场景另有 54,000 个冲击及散逸点，未来状态隐藏这些点。补充 1,800 个覆盖整个首屏的原创余尘，均由代码绘制。没有新增外部模型或位图素材。原始圆环图仍用于后三项，通过独立包装层控制平滑揭示与隐藏。

第 30 版未新增外部素材。虚爆新增代码生成的 76 个随机加权球面裂片区域，使用空间扰动打散接缝与运动方向，表现表面侵蚀和不规则碎裂；取消奇点收缩与经纬分块。星球几何、三份用户模型与原圆环文件继续保留。艾莲娜的构建参考终末地官网三层点云扫描的入场方式，采用本项目武器数据、自有着色器与光束，没有使用官网天使模型。

第 31 版调整的星环为虚爆自身的三维尘埃环，不是后三项背后的官网装饰圆环。物质破碎之后才渐显，并保留第六秒的浓密形态与持续运动。未增加或改动外部模型素材。

参考依据：

- [明日方舟：终末地官网](https://endfield.hypergryph.com/)：2026-09-30 实际检查载入、首页、竖栏和世界观转场。
- [SIMMC 官网](https://simmc.cn/)：此前本地归档与交互研究，仅借鉴结构和动效思路。
- Deuterium IX V4：`C:/Mod/DeuteriumIX/work/plan/deuterium-website/v4/`。
- 本轮指定的 [V4 本地页面](http://127.0.0.1:4181/)：检查菜单的缓动、背景层延迟与文字进入节奏。
- 按钮动效参考：`C:/Users/34545/Downloads/QQ20260930-060545.mp4`；页脚参考采用用户图片的结构，不复制其中的其他品牌和注册信息。
- 用户指定的设计聊天：`codex://threads/01a0ea4e-d704-75f2-b191-ea00adbb86bb`，延续科幻与浪漫、避免额外奇异素材的要求。

第 33 版为每种玩法增加独立轮播。生活使用现有花店、广场、咖啡馆与窗边实景；调查保留原副本界面并使用已有 `review/roguelike_preview/screenshots/roguelike-main.png`，原字节复制为 `play-route-preview.png`，标注“行动路线 / 开发预览”；战斗保留配装界面并使用 `Deuterium_VIII/.minecraft/screenshots/2026-06-19_22.32.26.png`，原字节复制为 `play-pvp-history.png`，标注“历史玩家实机 / PvP”。工业以已有火箭体素图为首图，以既有 `industry-blueprint.svg` 为第二张“工程示意 / 航天规划”。四个玩法图标由代码绘制的 SVG 几何组成。新增文件来源及 SHA-256 已记录到 `assets/sources.json`；没有生成或改动图片，也没有引入参考官网的游戏画面。

第 34 版新增两张原创矢量插图：`world-inverted-tower.svg` 将倒悬的建筑结构与尚待铺设的道路结合，作为用户提供的《倒悬的塔尖》名言的视觉表达；`world-fracture.svg` 用固定随机种子的点阵、碎片和工程定位线解释表面湮灭与星尘散逸。两者均由 `tools/build-world-illustrations.py` 使用 Python 标准库绘制，无外部图片、模型或生成式位图。城市与居民图片仍为已有原文件；来源与哈希已加入 `assets/sources.json`。首屏点云代码、三份用户模型和官网装饰圆环保持不变。

第 35 版实际研究 `https://gf2.sunborngame.com/main` 的世界设定排版与逐级入场。参考截图、公开页面层级和不同滚动位置的透明度、位移记录保存于 `output/playwright/deuterium-scroll-v35/gf2-setting-*.png` 和 `reference-scroll.json`，不作为站点素材。网站继续使用原有 D9 图片、字体、用户模型及自绘塔尖图形；没有引入少女前线 2 的角色、游戏图片、音频或代码。滚动动效为本项目独立编写的 Web Animations 与 IntersectionObserver 实现。演示视频为本地原型真实录屏。

第 36 版读取用户的 `C:/Users/34545/Downloads/QQ20261001-125020.mp4`，以其世界设定进入、停止与反向收回为依据。取证帧仅保存到本轮检查目录，网页不引用参考影片。所有玩法原图片保持原字节，以花店原图的 2:1 为共同展示比例，用 CSS cover 取景；没有生成或编辑位图。首次星球构建复用自有点云的三层扫描着色器与扫描光束，没有使用终末地的天使数据。

第 37 版直接查看少女前线 2 官网公开世界设定组件的内容入场方法和运行时动画参数，取证位于本轮 output 目录。只应用移动距离、时间轴阶段和缓动参数，网页继续使用本项目独立动画代码和原有素材；没有引入其代码包或游戏图片。

第 38 版使用 GSAP 与 ScrollTrigger 3.12.2 的公开发行文件，来源为 https://cdn.jsdelivr.net/npm/gsap@3.12.2/dist/，按原字节保存在 assets/vendor/；原始版权和许可文件头保留，并附 GSAP-NOTICE.txt。与少前 2 原站一致的通用动画引擎用于世界概览的速度跟随，没有引入原站业务代码或游戏素材。两份库的 SHA-256 记录在 assets/sources.json。

第 39 版世界观介绍横幅复用原有 sketch-city.webp，保持原字节，以 CSS 排版、渐隐、切角和 GSAP 时间轴实现构图与进入。大字、倒影、网格和色块均为本项目 HTML/CSS 元素。实际读取少前 2 的角色横幅公开动画方法，并查看终末地的前置字带，只借鉴层级与滚动方式；没有复制参考站的角色、游戏图片或业务代码。玩法、FAQ 与页脚继续使用已有本地 GSAP 库，没有新增素材下载。

第 40 版横幅上沿复用当前首页照片，下沿与自有点云页共用 CSS 背景。城市草图的灰度、模糊与位移均为浏览器展示属性，图片文件保持原字节。顶栏参数来自少前 2 当前导航组件的公开方法观察，没有引入其 Lenis 代码或新增库；主文档继续使用原生滚动。玩法图片、图库与点云数据均未修改。

第 41 版新增 gameplay-wordmark.svg：使用已有 geist-latin.woff2 的 800 字重轮廓构成 GAMEPLAY，自绘双斜杠，按 1902×253 的显示框组织。生成器为 tools/build-gameplay-wordmark.py，字体许可沿用原有 FONT-NOTICES.md 与资产许可文件。只参考终末地标题图形的尺寸和公开组件的滚动公式，没有复制 ENDFIELD 品牌路径或引入其代码包。现有草图、照片、字体与模型原文件不变。重新生成 SVG 使用临时字体工具，网页运行无需新库。

第 42 版未新增或修改图片、模型、字体与 SVG 素材。草图只改变浏览器显示方向，标题下的横线从 HTML 装饰层删除，FAQ 调整 CSS 配色。点云仍使用原有模型和构建着色器，仅增加右侧界面入场完成的开始条件；完整生成前不绘制初始模型。

第 43 版加入 assets/vendor/lenis-1.0.27.min.js，来源为 npm 的 @studio-freight/lenis 1.0.27 浏览器 bundled 发行文件，原字节保留。该版本 README 声明 MIT 许可，包内没有独立许可文件；项目附 LENIS-NOTICE.txt 记录准确发行来源和 commit，并提供标准 MIT 文本及 Studio Freight 作者归属。未引入参考官网的业务包或游戏素材；Lenis 是通用滚动运行库。图片、字体、SVG 与模型保持原文件。

第 44 版没有新增或修改素材。倒影由本项目 RECONSTRUCTED. 文本的 HTML/CSS 副本实现，参考少前 2 实际末行压扁比例、重叠距离和渐淡层次；没有引入其 EXILIUM 字标图片。世界观详情继续使用既有塔尖 SVG、正文和指定名言，调整文档高度、内容宽度及底部按钮排布。公开 CSS 与尺寸取证只保存在 output 检查目录。

第 45 版没有新增或修改素材。GAMEPLAY 屏外衔接副本复用既有 gameplay-wordmark.svg 的字形，全部保留原字节；只增加构建模板中的副本数量。星球模型和点云构建渲染脚本未修改，仅提前界面触发条件。

第 46 版没有新增或修改素材及布局。只调整衔接页底部两项的时间轴区间，并移除星球生成对选择框的等待；英文标题、副标题和所有点云数据保留原有显示方式。

第 47 版增加 assets/age-rating-16.svg，原字节来源为 <https://upload.wikimedia.org/wikipedia/commons/7/75/CADPA-16%2B.svg>。标识由中国音像与数字出版协会制定，He110world 与 Honoka55 转换为 SVG；[来源页](https://commons.wikimedia.org/wiki/File:CADPA-16%2B.svg) 声明 PD-textlogo。文件 viewBox 为 144×183，黄色 16+、CADPA 与适龄提示文字均保持原比例和原颜色，未重新绘制。来源和校验值保存在 age-rating-16.source.json。国家新闻出版署[介绍页面](https://www.nppa.gov.cn/xxfb/ywdt/202012/t20201218_664903.html)用于核对黄色 16+ 标识。页脚徽章继续使用用户已经确认的 emblem-original.png；没有修改首页素材。

第 49 版未新增或修改素材。资料纸面阶梯由 CSS polygon 绘制，首组标题沿用已有文字和字体；全部点云、草图、照片、徽章和图标保持原文件。第 48 版试用字标已按用户要求撤回，当前品牌样式仍为第 47 版。

第 50 版未新增或修改素材。档案上沿改用世界观介绍头图同方向的左上角内凹裁切，仅调整 CSS 几何及背景延伸范围，模型和所有图片保持原文件。

第 52 版未新增或修改素材，扫描与标题遮罩已按用户要求撤回。研究取证仍保存在 output/playwright/deuterium-game-reference-v51/，没有引入参考官网的人物、画面或业务代码。当前采用第 51 版的平直上沿与提前标题。

第 53 版按用户明确请求添加 assets/gf2-setting-reference.png，原字节来自 <https://gf2-cn.cdn.sunborngame.com/website/official_zf/pc/image2/set-bg_4696769d07.png>，1920×960，作为世界观详情的临时背景试用，含原站纸纹与淡色背景图。来源及 SHA-256 位于 assets/world-setting.source.json；未编辑位图。相邻区域的 archive-paper-grain.svg 由代码绘制噪点，边缘、网格、双斜线、页边标记与角点均为 HTML/CSS/SVG。

字体 Archive-KaiGen-*.woff 由 [KaiGen Gothic 完整字库](https://github.com/m13253/kaigen-gothic)的 Normal、Bold、Heavy 文件生成，使用本地世界观文案与 ASCII 子集，补齐少前 2 网页裁剪字库未包含的字符。保留字体内版权和许可字段，SIL OFL 1.1 文件位于 assets/fonts/Archive-KaiGen-LICENSE.txt，生成器为 tools/build-archive-fonts.py。字体只用于世界观详情，原有模型、图像和其他字体保持原文件。
