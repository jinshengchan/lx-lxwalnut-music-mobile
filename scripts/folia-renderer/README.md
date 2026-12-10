# Android Folia 歌词构建

在 Node 24 环境分别准备 LX 依赖和 Folia 依赖。在专用于构建的 Folia 检出中执行以下命令，构建脚本会写入 `lx-folia` 入口目录。

```sh
git clone https://github.com/Folia-CE/folia-sonnet.git
cd folia-sonnet
git checkout --detach fe2f2a86a1ffba669f3964555550beacb9bb0140
npm ci --ignore-scripts
```

在 LX 仓库根目录构建资源。最后一个参数为上一步的 Folia 目录。

```sh
git clone https://github.com/852wa/JIZURA.git ../jizura-source
git -C ../jizura-source checkout --detach 46a33b7efda08eab72c14e458394f6350959a798
node scripts/folia-renderer/build.mjs ../folia-sonnet ../jizura-source
```

产物写入 `.tmp/folia-assets/folia`，Android Gradle 会把它合入 APK 资源。用项目现有的 Android 构建方式生成 APK。安装后在播放页设置的「歌词样式」可选择 19 种 Folia 样式或 LX 默认歌词。Folia 的静止和无歌词模式未加入菜单。常规构建若未生成离线资源，播放页使用默认歌词。

选择「随机」时，默认从全部 19 种 Folia 样式中抽取，每次切换到另一首歌时重新抽取。有多个候选时会避开上一首的样式。可以直接勾选候选、全选或查看当前样式，候选会保存在设置中。选择固定样式会关闭随机。

Folia 原版主体按固定提交和 npm 锁文件构建。文字 PV 子页的字体加载改用随包 Inter，默认继续使用 Folia 内置的 JIZURA。只有选择文字 PV 并打开「新版动效（实验）」时，才加载固定的 JIZURA 0.14.0 引擎及新增表演部件；编辑台与播放页一起切换，两版的歌曲工程分别储存。新引擎保留 MIT 许可与源代码链接，不接入在线服务。Inter 来自 `rsms/inter` 的 `v4.1`，提交 `e3a3d4c57d5ecc01453a575621882a384c1995a3`，OFL 文本随包。雾笺的笔顺资源由 Folia 原构建插件生成，构建输出同时保留该插件附带的授权说明。对外分发前需要完成 Folia 代码、直接依赖、字体和场景素材的许可清点及对应源码交付。 [Folia 许可证](https://github.com/Folia-CE/folia-sonnet/blob/fe2f2a86a1ffba669f3964555550beacb9bb0140/LICENSE) · [Inter 许可证](https://github.com/rsms/inter/blob/v4.1/LICENSE.txt)

播放桥接使用 LX 现有的播放器状态和歌词字段。当前阶段可读到歌词行和逐字时序，音频频段沿用 Folia 在无信号时的行为。验证花火等节奏响应需要接入真实 Android 播放数据。

仅将 [Folia Android v0.8.2-android.522](https://github.com/whycfawa/folia-android/tree/698e117a8fc6cf7c2f4e926bc130c69b51c1e4a8) 的绘光纹理上限、莫奈歌名阴影、隐喻镜头三项修复回迁到固定底座（见 `foliaAndroidStyles.mjs`）。不切换 Android 外壳，不改变现有 19 套模式、不接入 Folium 模组导入。

## 社区歌词样式（Android 实验）

播放页 → Folia 设置 → 样式 → 社区样式。在线按需从 [Folium 目录](https://folium-compound.cielaniska.top/catalog.json) 下载固定版本，校验大小和 SHA-256 后缓存 ZIP、离线可用。已安装项可单独使用或移除；19 套内置样式及其随机池不变。来源目录及摘要见 `src/screens/PlayDetail/folia/communityCatalog.ts`，不把第三方模组或其预览素材随 APK 分发。

当前仅支持白名单内纯歌词渲染入口、随包 JS/图片/字体和默认参数，不接入通用模组市场、不支持用户导入任意文件、音源、账号、自动更新、运行 Node 的模组或宿主权限。确认为纯教程用途的 52Hz `ponder.targets` 不在 LX 开启。需要 eval 的「字潮」未放行。隔离 iframe 禁止跨源网络和宿主 API；仅现代、只允许主帧发送 Android 消息的 WebView 才提供此入口。模组失败、未安装或选用低动效/静态时回退流光，继续用 LX 的播放器。

回归重点：首次下载/破损下载、重开后离线使用、暂停/继续/切歌、横竖屏、切后台、移除正在使用的样式，以及较低配置手机的帧率和温度。
