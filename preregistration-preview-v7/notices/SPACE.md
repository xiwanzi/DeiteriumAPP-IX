# 《重返星空》画面来源

DSA 为 Deuterium IX 的虚构航天场景。飞行器、发射场、云海、舷窗、舱内光照和镜头由项目在本地制作。片中时间、视角、地理位置与光照经过艺术处理。各数据提供方未参与本项目，画面没有使用其标志或任务录像。

以下数据用于离线渲染的横竖版镜头、封面、剧照和壁纸。网页播放不需要连接这些站点。

| 画面 | 数据与署名 | 处理 |
| --- | --- | --- |
| 地球日面 | [Blue Marble Next Generation, December 2004, base topography](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/) · NASA Earth Observatory | 全球底图与东亚 D1 分块裁切、分级采样，重新计算晨昏和大气散射 |
| 地球夜面 | [Black Marble 2016, Earth at Night](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/) · NASA Earth Observatory | 用全球与 D1 灰度数据控制夜面灯光亮度和光晕 |
| 月面 | [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/) · NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright, LROC, NASA/GSFC/Arizona State University | 将 LROC 色彩图投影到月球表面并重算照明 |
| 星空 | [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851/) · NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright · Gaia DR2, ESA/Gaia/DPAC | 对 8K 浮点星图进行视角变换与曝光合成，未用星座线稿 |
| 云带 | [Earth Clouds, 8K](https://www.solarsystemscope.com/textures/) · Solar System Scope (INOVE)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 转为覆盖率，重新投影、照明并与体积云和地球表面合成 |
| 飞行员 | [宇航员酒狐，创作者与许可](YSM.md#宇航员酒狐) | 沿用项目所供 YSM 模型，重新摆姿、转头和照明 |

原始下载地址和校验值见 [maps.py](../studio/maps.py)。配乐及混音说明见 [MUSIC.md](MUSIC.md)。人物模型的非商业授权限制适用于含角色的成片。对外使用前请单独确认许可。
