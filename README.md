# 动效调参

Almond_bao 的 macOS 桌面编辑器，用来打开或拉取动效库里已经交付的 Web / Motion HTML，按可读参数微调并预览，再把原来的 HTML / JS 写回本地副本，同时在同目录生成 `params.json`。

它不是网页编辑器，也不会改 [loci-motion-preview](https://github.com/A1m0nd-bao/loci-motion-preview) 仓库或现网站点。目前只在 macOS 上运行。

## 为什么做这个工具

动效交付给研发的形态是完整的 HTML / JS，而不是抽象组件。调时长、缓动或位移时，如果每次都要在源码里找数字，沟通就只能停留在「再大一点」「再慢一点」，对不上精确值。

动效调参把已经发布在动效站上的条目拉到本地，扫出能安全改写的数值，用中文标签直接改，并在中间用真实页面预览。存储时写回的是原来的文件形态，而不是重新生成一份压缩或转译稿，这样调过的结果可以按原交付方式交给研发。`params.json` 是同一目录下的参数快照，方便对照，也方便再次打开时接上一次的数值。

Lottie、dotLottie 和 After Effects 不在这个工具里处理，那条线已有独立的 AE 流程。如果 HTML 里嵌了 lottie-web，会标明「含 Lottie，本轮不调」。

## 架构

应用是原生 SwiftUI 壳，预览用 WKWebView。分析、目录解析和写回规则集中在 `Core/TunerCore.js`：这份脚本是纯函数，由 macOS 的 JavaScriptCore 加载，也可以在没有 Xcode 的环境里用 Node 跑 `node tools/test-core.mjs`。核心规则因此可以在云端修改并做回归，界面和真实预览仍须在本机用 Xcode 打开 `MotionTuner.xcodeproj`，选 MotionTuner scheme、目标 My Mac，再 Run 才能看到。

预览通过自定义 URL scheme `tuner://local/` 把本地副本提供给 WKWebView，而不是直接用 `file://` 打开临时文件。改一个参数后，预览会按绑定更新：自定义元素走 `setAttribute`，CSS 变量写到预览根上，顶层常量、CSS 动画和能定位的字面量会重写一份临时页面再加载。点「重播」会重新播放当前预览。

写回是按源码里的字面量位置做替换，并保持原来的数字格式和单位，不会整页重写。`vendor` 目录以及 `motion-components.js`、`motion.js` 只随条目复制，不拆包、不改写。

## 资源来源

目录和文件都从已发布站点现拉，不使用打进 App 的旧快照。

- 现网：https://a1m0nd-bao.github.io/loci-motion-preview/
- 站点仓库（只读）：https://github.com/A1m0nd-bao/loci-motion-preview

左侧四组目录与站点上的窗口对应，但不会并成一个列表：

- Web v1：`web-components/catalog.js`，并用 `releases/v1/release.json` 核对组件名单
- Web v2：`releases/v2/release.json`
- Web v3：`releases/v3/release.json`
- Motion 示例：`motion/catalog.js`；打开时会用同目录的 `demos.js`、`export-source.js` 在本地组装预览页

根目录的 `manifest.json` 不读，那里是 Lottie、视频和 GIF。

拉取时，同目录脚本、图片和 `../vendor` 会一起下载。Motion 预览页里的运行时从 jsDelivr 加载 `motion@13.5.1` 的 ESM 构建，本机需要能访问外网；已经下载到本地的 vendor 脚本则走本地文件。工具只把副本写到本机工作文件夹，不会上传回站点，也不会改动效站仓库。

## 怎么用

点左侧一条目录，中间就会打开预览。副本默认写到桌面的「动效调参」（`~/Desktop/动效调参`），第一次运行会自动创建，并按组分成 `web-v1`、`web-v2`、`web-v3`、`motion`。不要把存放位置设成桌面的 `motion-tuner`，那是这个应用自己的代码目录。需要换位置时，用「更改存放文件夹」。

该条目如果已经在工作文件夹里，再点一次会直接打开已有文件，不会重新下载。当前打开的那一条也是如此。要重新下载，用「拉取并打开」。点「刷新目录」会重新请求线上站点；如果左侧正选着一条，并且没有未存储的修改，也会把这一条重新拉取一遍。

也可以用「文件 → 打开 HTML…」打开本机文件。同目录里名称对应的脚本（例如 `plus-arrow.html` 和 `plus-arrow-toggle.js`）会视为同一个条目。

参数按动画名或图层分组。能从动画名、选择器、变量名或关键帧读出来的数可以直接改。对不上上下文的字面量留在「未定位字面量」，勾选后才写回。同一份 HTML 若以两个文件名出现（例如 `index.html` 和 `paid-reward.html`），检查器只列一份，存储时两份一起写。

时长和延迟会标明单位，毫秒、秒和 CSS 的 `5.6s` 不会混成同一个数。缓动是四个数（`cubic-bezier` 或 Motion 的 ease 数组）。分段时间点里，Motion 的 `times` 按 0–1 写回，CSS 关键帧按 0–100% 写回，并保持原来的顺序。关键帧里写得明白的位移、缩放、旋转和不透明度可以改，并保留原来的单位。Motion 弹簧是 `bounce` + `duration`，自定义弹簧是 `stiffness` / `damping` / `mass`，两套控件分开。

检查器下方是图层，来自源码里的画面元素（含自定义元素的 open shadow root）。滤镜、渐变、生成 id，以及说明、放大预览、caption 这类预览外壳不会列入。源码里已有简单数字时，可以改 x/y（按原来的定位写法：SVG 的 x/y、`translate`，或 CSS 的 left/top/right/bottom）、宽高和不透明度。选中的图片层可以把素材换成条目文件夹里的文件，data URI 会改成相对路径。分组折叠、预览描边、预览内点选和换图已在当前代码中实现，实际观感需要在本机用 Xcode Run 后确认。

改数只更新预览。「存储」把原来的 HTML / JS 写回当前工作文件夹，并在同目录写下 `params.json`。「存储为」是把同一组源文件和 `params.json` 再写到你选的另一个文件夹，不是打包成一份独立导出物。只读页（例如 iframe / srcdoc 外壳）会拒绝存储。

当前还不做这些事：在预览里切换开/关、点击、领取等交互状态；把主时长的改动连带写进 `duration * 0.7` 这类比例表达式；以及路径 `d` 和形变端点。

页面如果只能改很少的量，检查器会标明「仅限制可改」，而不是留白。例如逐帧计算页往往只露出有名字的常量（如 `omega`），底栏一类页面则露出播放速度和各图标自己的时长。「暂不支持」表示这一页不能改写，例如 `relic-journey` 这种 iframe / srcdoc 外壳，也不会为它编造图层。压缩脚本、路径表和 data URI 不会被拆开。

## params.json

存储时与源文件写在同一目录。再次打开同一条目时，如果旁边已有这份文件，里面的数值会覆盖到检查器上，但仍要再存储才会写回 HTML / JS。

文件里会记录条目的 `id`、`name`、识别到的 `engine` / `engines`、`motionVersion`、`sourceFiles`，以及 `containsLottie`、`readOnly`、`coverage` 和 `notices`。`coverage.level` 为 `ready`、`limited`（仅限制可改）或 `unsupported`（暂不支持）。

每个已确认的参数包含 `key`、`label`、`value`、`unit`、`type`、`min`、`max`、`step`、`role`、`group`、`section`、`source`、`notes`，以及可选的 `spring`。`role` 包括 `attribute`、`css-var`、`const`、`literal-candidate`、`transform`。`unit` 包括 `s`、`ms`、`s-css`、`cubic-bezier`、`unitless`、`px`、`deg`。图层会记录 `id`、`label`、`kind`、`selector`、所在文件、定位方式、位置、宽高、不透明度、图片地址，以及是否带有动画 transform。

## 打开和构建

需要 macOS 14 和 Xcode 15 或更新版本。

1. 用 Xcode 打开 `MotionTuner.xcodeproj`。
2. 选中 MotionTuner scheme，目标选 My Mac。
3. 按 Run。

工程默认使用 Ad-hoc 签名（Sign to Run Locally），不需要加入开发者团队也能在本机运行。如果签名报错，在 target 的 Signing & Capabilities 里把 Team 选成你的 Apple ID，或把 Signing Certificate 设成 Sign to Run Locally。

命令行构建：

```bash
xcodebuild -project MotionTuner.xcodeproj -scheme MotionTuner -destination 'platform=macOS' build
```

产物是 `MotionTuner.app`，显示名称是「动效调参」。

规则测试：

```bash
node tools/test-core.mjs
```

有站点样本时，测试会额外跑 Web v1 / v2 / v3 和 Motion 的真实文件；没有样本时只跑内联规则。
