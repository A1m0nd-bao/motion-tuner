# 动效调参

Almond_bao 的 macOS 编辑器，用来打开或拉取动效库里已有的 Web / Motion HTML 交付，微调参数并预览，再把原来的 HTML / JS 写回，同时在旁边生成 `params.json`。

目前仅支持 macOS。不会改 [loci-motion-preview](https://github.com/A1m0nd-bao/loci-motion-preview)，那个仓库和站点只作为只读来源。

## 打开和构建

需要 macOS 14 和 Xcode 15 或更新版本。

1. 用 Xcode 打开 `MotionTuner.xcodeproj`。
2. 选中 MotionTuner scheme，目标选 My Mac。
3. 按 Run。

工程默认用 Ad-hoc 签名（Sign to Run Locally），不需要开发者团队也能在本机跑。如果签名报错，在 target 的 Signing & Capabilities 里把 Team 选成你的 Apple ID，或把 Signing Certificate 设成 Sign to Run Locally。

命令行：

```bash
xcodebuild -project MotionTuner.xcodeproj -scheme MotionTuner -destination 'platform=macOS' build
```

产物是 `MotionTuner.app`，显示名称是「动效调参」。

参数规则放在 `Core/TunerCore.js`，Xcode 会把它拷进 App。本机也可以不打开 Xcode，先跑规则测试：

```bash
node tools/test-core.mjs
```

有一份站点样本时，测试会多跑 Web v1 / v2 / v3 和 Motion 的真实文件。没有样本时，只跑内联规则。

## 怎么用

窗口左侧是四组目录，和站点上的窗口分开，不会并成一个列表：

- Web v1：`web-components/catalog.js`，并用 `releases/v1/release.json` 核对组件名单
- Web v2：`releases/v2/release.json`
- Web v3：`releases/v3/release.json`
- Motion 示例：`motion/catalog.js`

根目录的 `manifest.json` 不读。那是 Lottie、视频和 GIF。

点左侧任意一条，中间就会打开预览，不用先选文件夹，也不用再点「拉取并打开」。

副本默认写到桌面的「动效调参」（`~/Desktop/动效调参`）。第一次运行会自动建好这个文件夹。里面仍按组分子文件夹：`web-v1`、`web-v2`、`web-v3`、`motion`，对应 Web v1、Web v2、Web v3 和 Motion 示例。不要把存放位置改成桌面的 `motion-tuner`，那是这个 App 自己的代码目录，不能覆盖。

这个文件夹里已经有该条目的文件时，再点一次会直接打开，不会重新下载。已经打开的那一条再点一次，也不会重新下载。想重新下载，点「拉取并打开」。点「刷新目录」会重新请求已发布站点 `https://a1m0nd-bao.github.io/loci-motion-preview/`，不使用包在 App 里的旧快照；如果左侧正选着一条，并且当前没有未存储的修改，也会把这一条重新拉取一遍。想换存放位置，点「更改存放文件夹」。不换也可以一直用桌面上的默认文件夹。

预览需要的同目录脚本、图片和 `../vendor` 会一起下载；vendor 原样保存，不拆包、不改写。

也可以用「文件 → 打开 HTML…」。如果旁边有名称对应的脚本（例如 `plus-arrow.html` 和 `plus-arrow-toggle.js`），会当成同一个条目。

改一个数之后，中间的预览会更新。自定义元素走 `setAttribute`，CSS 变量写到预览根上，顶层常量、CSS 动画和写得明白的字面量会重写一份临时页面再加载。存储或存储为才写磁盘：原来的 HTML / JS，外加同目录的 `params.json`。不会上传回站点。

参数按动画名或图层分成组，例如「左杯」「nudge」「plane-flight」「整体」。组多的时候默认收起，点开再改里面的数。能从动画名、选择器、变量名或关键帧读出来的数直接可改，不用再勾选。只有周围实在对不上的字面量才留在「未定位字面量」，勾选后才写回。同一份 HTML 若以两个文件名下载（例如 `index.html` 和 `paid-reward.html`），参数和图层只列一份，存储时两边一起改。

时长会写清单位，例如「弹窗总时长 3900 毫秒」「paid-breathe 时长 3.6 秒」「s2 动画延迟 1.1 秒」「首页 时长 0.56 秒」。缓动是四个数。分段时间点里，Motion 的 `times` 用 0–1，CSS 关键帧用 0–100%，改的时候保持原来的先后顺序。关键帧里的位移、缩放、旋转和不透明度也可以改，并保持原来的单位，例如「左杯 · offset 0.22 · 位移 x 3 像素」「nudge · 18% · 位移 x 0.55 像素」。`duration * 0.7` 和带乘法的数组仍然不拆。

改不深的页面会标明状态，而不是留一片空白。「仅限制可改」表示只列出能对上名字的常量或清楚属性，例如 Ice Hockey 的 `omega`、语音条的局部起伏，以及底栏每个图标的时长。「暂不支持」表示这一页不能改，例如 `relic-journey` 的 iframe / srcdoc。

检查器顶部有「状态」。能对上源码的交互才会出现：自定义元素的 `active` 是开/关，`value` 列出加号、首页这种已有文案，按钮点击是「点击」，付费奖励是领取和重置，碰杯是重播和关闭。点下去只改预览里的现场，不改源文件，过渡会在当前画面上播放。只有自动循环、没有这些开关的页面会写「仅自动播放」，不会编造状态。

再往下是「图层」。名单来自源码里的画面元素。滤镜、渐变、`paint24_linear_…` 这种生成 id，以及说明、标题、放大预览、caption 这类页面外壳不列。点一层，预览里会描边；在预览里点这个元素，也会选中同一层。x/y 按元素原来的写法改：SVG 的 x/y、`translate`，或 CSS 的 left/top/right/bottom。动画如果接着改 transform，预览里可能会跳，备注里会写。选中的 `<img>`、SVG `<image>` 或 `background-image` 可以用「替换图片」换成同目录的文件，data URI 也会换成相对路径。宽、高和不透明度只在源码里本来就有一个简单数字时才出现。

这些改动和参数一样，存储后写回原来的 HTML / JS，并记在 `params.json`。再次打开还会在。

右侧检查器分「属性」「文件」「待确认」三页：未选中时看整条动效的总览，选中时间轴或预览中的一层后只显示该层。

预览页面里的 Motion 运行时从 jsDelivr 加载，本机需要能访问外网。已经随条目下载的 `vendor` 脚本则在本地打开，不会改写。

时间轴在窗口底部，只用来查看和定位，不能拖关键帧改时间。空格播放或暂停，左右方向键逐帧，Shift 加方向键跳 10 帧，Home 回到开头，End 到结尾。正在输入文字时这些键不拦截。⌘ 滚轮或触控板捏合缩放时间轴。帧率可选 24、30、60。定位不到的条目会标「仅可预览播放，不支持定位」。

## 第一版不做什么

- 不编辑 Lottie、dotLottie、After Effects。HTML 里如果嵌了 lottie-web，会标「含 Lottie，本轮不调」。
- 不改 `duration * 0.7` 这种比例表达式，也不改路径 `d` 和形变端点。
- 不拆 vendor 包，也不拆 base64。`ice-hockey-button-lite` 是压缩过的逐帧脚本加大段 data URI，只露出有名字的常量（`omega`）。写死在表达式里的 `20`、路径插帧不改。
- 不把结果导出成 React 组件。导出的还是原来的 HTML 和/或 JS，加上 `params.json`。
- 不是完整的时间线、曲线工作室或网页编辑器。缓动只提供四个数和一条小曲线。图层只改已有的 x/y、简单宽高、不透明度和图片地址。关键帧数值只改写得明白的位移、缩放、旋转和不透明度。
- 时长单位不混用。`3900` 毫秒、`2.60` 秒、CSS 的 `5.6s` 各自标注。
- Motion 弹簧是 `bounce` + `duration`。ticket-tear 那种自定义弹簧是 `stiffness` / `damping` / `mass`。两套控件分开。
- `relic-journey` 是 iframe / srcdoc 外壳，只打开预览，不改写内部文档，也不编造图层。
- 对不上上下文的 `duration: 0.33` 仍放在「未定位字面量」。勾选之后才会写回。

`params.json` 里每个参数有 `key`、`label`、`value`、`unit`、`type`、`min`、`max`、`step`、`role`、`group`、`section`、`source`、`notes`。`role` 还包括 `transform`。`group` 还包括 `transform`。`section` 是检查器里的分组名。`unit` 还包括 `px` 和 `deg`。图层记 `id`、`label`、位置、宽高、不透明度和图片地址。`coverage` 是 `ready`、`limited`（仅限制可改）或 `unsupported`（暂不支持）。
