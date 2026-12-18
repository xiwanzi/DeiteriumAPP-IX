# 多人前线 · 动作数据

The data used in this project was obtained from mocap.cs.cmu.edu.
The database was created with funding from NSF EIA-0196217.

本地影片的步态、重心和动作节奏参考 [Carnegie Mellon University Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/)。制作时提取单步曲线，把足底重新定位到三个场景的地面和越障轨迹，再按 YSM 角色的骨骼比例调整姿态。

- [Subject 09](https://mocap.cs.cmu.edu/search.php?subjectnumber=09) ／ 09_02、09_08
- [Subject 16](https://mocap.cs.cmu.edu/search.php?subjectnumber=16) ／ 16_05、16_08、16_35、16_41、16_46、16_55

`studio/footfalls.json` 包含处理后的曲线和原始输入的 SHA-256。重做曲线时可从上述各页取得同名 AMC 和两份 ASF，将它们置入同一目录并执行 `python studio/stride_capture.py <目录>`。重新渲染当前影片直接使用项目内的曲线即可。

角色模型与贴图的来源另见 [YSM](YSM.md)。
