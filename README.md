# 知序 · 课程教程模板

一套给 Agent 写课用的离线课程模板。Agent 只写语义化的 HTML 正文；导航、编号、目录、搜索、代码高亮、公式排版、小测、打印都由引擎自动完成。读者双击 `index.html` 就能阅读，不需要服务器，也不需要联网。

这个文件夹本身就是一门示例课程《算法与问题求解》，同时也是模板的母版。

## 给写课的 Agent

**只读一份文档：[`template/AGENTS.md`](template/AGENTS.md)。** 它是完整的写作契约：文件夹约定、一讲的骨架、全部组件的最小写法、规则与完成标准。

日常用这几条命令，都在课程根目录运行：

```bash
node template/tools/zx.js outline   # 看大纲：各讲的字数与时长、小节、可以引用的编号、已有术语
node template/tools/zx.js new 05-sorting "排序"   # 新建一讲并登记到清单
node template/tools/zx.js build     # 检查全部页面，生成首页与目录数据
node template/tools/zx.js look      # 用本机的 Chrome 或 Edge 排出来，报告看得见的版面问题
node template/tools/zx.js preview   # 本地预览
node template/tools/zx.js pack      # 把整门课导出成一个 HTML，发到手机上用浏览器就能看
```

新开一门课：

```bash
node template/tools/zx.js init ../my-course "课程名"
```

得到的新文件夹里只有引擎、一份课程清单和第一讲的骨架，不带示例内容，也不带引擎源码。

## 文件夹

| 路径                | 内容                                                   | 谁来改               |
| ------------------- | ------------------------------------------------------ | -------------------- |
| `index.html`        | 首页                                                   | 工具生成             |
| `01-….html` 等      | 每讲一个文件                                           | 写课的 Agent         |
| `course/course.js`  | 课程清单：课程名、单元、讲次顺序                       | 写课的 Agent         |
| `course/data.js`    | 目录与搜索数据                                         | 工具生成             |
| `images/`、`media/` | 图片、音频和视频（可选）                               | 写课的 Agent         |
| `export/`           | `pack` 导出的单文件（不进版本库）                      | 工具生成             |
| `template/`         | 引擎：样式、运行时、字体、公式与高亮库、工具、写作契约 | 只读；升级时整个替换 |
| `engine/`           | 引擎源码、构建脚本与测试（只在母版里有）               | 维护模板的人         |

## 读者能做什么

- 目录、书眉、上一讲 / 下一讲、本讲小节导航。宽屏时旁注排在右侧页边，鼠标移到小节标题上可右键复制标题旁的链接地址
- 全文搜索（`/` 或 `Ctrl K`）、术语表、点击术语看定义
- 小测（单选、多选、填空、自评），先提示后揭晓；首页有错题回顾，封面上有入口
- 步进演示、选项卡、任务清单、可放大的图、带连线的树、本地的音频和视频
- 读完一讲盖一枚章；首页的阶梯是课程地图，每讲一级，点一级进那一讲，读完的台阶变成朱砂色
- 浅色、纸张、深色三种主题，宋体 / 黑体，字号 15–21
- 笔记支持即时 Markdown 排版（含 `/` 快速插入与选区浮动格式条）、CodeMirror 6 Markdown 语法高亮源码模式（异常时自动回退原生 `<textarea>`）、公式、18 种语言七色代码高亮和离线完整 Mermaid `12.4.1`（含思维导图、架构图与 MathML 公式），提供跟随正文、LaTeX 浅色与 LaTeX Dark 三种外框统一的笔记主题
- 右击段落可写批注或编辑为个人改写。触屏和键盘可打开段末操作按钮（触屏已扩大点按热区）。同一段落支持多条批注切换、新建与直达删除；改写显式应用，支持单段改写以及多段、列表、引用/警告框、表格、代码块、块级公式与 Mermaid 图的块级改写（`<p>` 下以合法 HTML5 兄弟容器呈现），保留作者行内旁注、术语弹窗、高亮与空引用编号，作者更新原文或链接目标后自动退回作者原文并提示核对
- 宽屏（`1280px+`）批注列表可跟随阅读并停靠在页边（不移动正文栏），滚动或编辑右栏时暂停；`1000–1279px` 改为右侧滑出，`1000px` 以下从底部滑出，保留段落上下文；`Esc` 按内层到外层分层关闭
- 打印本讲：自动展开折叠内容，交互图保留静态打印快照与文字摘要，附参考答案页；用 Chrome 或 Edge 打印时，页眉有课程名和讲次，页脚有页码
- 学习记录与批注/改写只存在读者自己的浏览器里，可导出备份并从备份恢复

单文件在原文件地址内换讲，浏览器前进或后退会恢复离开时的阅读位置。分享某一节时，复制标题旁链接本身的地址，接收方需能访问链接指向的文件。

已有段落批注从正文记号直接进入。批注或个人改写原文变动时，可在「段落批注」面板查看 `原文已更新 / 待核对 / 同段冲突 / 待定位` 状态并核对、重新定位或删除；改写段落保留原有图/节链接跳转、术语 `<dfn>`、`<mark>` 及行内旁注原位（锚点失配时标注「（原位置待定位）」）。编辑区快捷键对齐 Typora（`Ctrl+0..6`、`Ctrl+=/−` 升降标题、`Ctrl+B/I`、`Alt+Shift+5` 删除线、`Alt+Shift+M` 行内公式、`Ctrl+K` 支持网页/邮箱与 `#锚点` 课程内链、`Ctrl+/` 切源码、`Ctrl+S` 保存/应用、`Ctrl+\` 清除格式、`Alt+Shift+T` 插表格以避开浏览器占用的 `Ctrl+T`；完整列表见「外观与设置」）。即时排版与只读预览完整支持离线 Typora Markdown 扩展（规则对齐 `markdown-it-sub`/`sup`/`mark`、`marktext/muya`、`remark-github-blockquote-alert`、`bramp/js-sequence-diagrams` 与 `adrai/flowchart.js`）：词内与短公式下标 `H~2~O` / `~2~` 渲染为 `<sub>` 且不关闭 `singleTilde`（保留旧笔记 `~删除线~` 为 `<del>`）、上标 `^sup^`（支持 `\ ` 转义空格，排除 `[^fn]`）、高亮 `==key==`（含跨节点 `==**重点**==` 与奇数 run `===key===`）、5 类 GitHub 警告框（`> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]`，序列化不转义标记）、`\(...\)` 与 `\[...\]` 离线 KaTeX 实时排版且按原分隔符精确往返、`math` 围栏公式、旧版 `sequence` / `flow` 围栏安全离线兼容渲染为 Mermaid（剥离外链 `:>`，保持原源文不改并提供显式「转为 Mermaid」按钮），以及无属性安全 `<br/>` 换行；「插入」菜单内置持久化「代码折行」与「代码行号」偏好开关（存入 `zhixu:prefs`，默认均为开启，通过 CodeMirror 6 `Compartment` 实时切换）。含其它原始 HTML、远程图片、脚注、引用式链接定义、`latex` 代码围栏或未闭合围栏等不适合无损往返的 Markdown 构造会自动切入源码模式保留原文。

本讲或全课 Markdown 合集按讲次、小节、段落分层组织整讲笔记、批注和个人改写（多条同段备用改写标记为 `（同段冲突）`）：**仅原文摘录使用 `> ` 引用**，正文基于 `remark-parse` + `remark-gfm` + `remark-math` AST 结构（含零依赖回退）输出可读 Markdown，自动合并多行 Setext 并下移 ATX/Setext 标题（封顶 H6）、按解析器 Unicode 大小写折叠规则消歧跨条目引用链接与脚注编号、包裹未闭合围栏；单条可逐字导出原始 Markdown（含讲次与段落位置文件名）。整讲笔记随「外观与设置」中的学习记录备份继续使用 `format: 1`。段落批注与个人改写从「批注备份与导出」保存独立 JSON：**含个人改写时自动写出 `format: 2`**（避免旧版导入器静默跳过改写），纯批注或「纯批注兼容备份」写出 `format: 1`，导入器按规范化段落目标键识别跨设备/跨形态及备份内多条同段改写冲突（覆盖时按全量版本令牌 CAS 原子清理全部被替代行）并统计本讲及已删讲次的待定位条目，同时兼容 `format: 1` 与 `format: 2`（并在跨库写入冲突时回滚保护）。备份范围取决于浏览器在当前打开方式下可访问的记录。

第六代目录课程可整体替换 `template/`。原有单文件需要对同一课程重新运行 `zx pack`。回退涉及不同存储范围时，先保留两类 JSON，再把最新的学习记录恢复到即将使用的版本。回到新版时，用回退期间最新的学习记录与单独备份的批注恢复。

## 写课 Skill

[知序写课 Skill](skills/zhixu-course/SKILL.md) 随仓库提供。将整个 `skills/zhixu-course` 文件夹放到写课项目的 `.agents/skills/`。同时在可写课程目录中保留 `template/`。Skill 适用于从资料新建课程、为已有课补讲，以及验收和导出。读者用浏览器打开课程即可。

讲义中的交互图由 `zx visual` 生成与验收。Agent 可以按需选用共享库 `zx:ui`、`zx:d3`、`zx:dagre`、`zx:katex` 编写独立离线图件，在浏览器中跨浅色/纸张/深色与 `663/325/255px` 回放点击（含 SVG）、滑块、拖拽、CDP 可信键盘按键与几何体检，配合带 SHA-256 指纹的 `critic-bundle.json` 与裁切截图完成独立读图评审后，通过 `--out` 或 `--into --id`（保留原槽位 ID）嵌入讲义（附带静态打印快照，未用共享库不占单文件体积；离线边界由宿主页 `frame-src 'none'` CSP 与隔离 `srcdoc` 运行时双次解析校验 + `default-src 'none'` 共同约束）。 [交互图工具](template/visual-guide.md) · [视觉评审协议](skills/zhixu-course/references/visual-critic.md) · [研究与实施方案](engine/读者编辑与交互图实施方案.md)

## 维护模板

引擎源码在 `engine/src/`，改完后重新构建并跑测试，细节见 [`engine/README.md`](engine/README.md)。

```bash
node engine/build.js            # 重新生成 template/ 里的运行文件
cd engine && npm test           # 单元测试
cd engine && npm run test:fast  # 日常快测：单元测试 + 精选 Chromium 双形态核心用例
node engine/tests/e2e/run.js    # 端到端验收：Chromium、Firefox、WebKit 各跑一遍
```

## 范围、版本承诺、浏览器与体积

**范围与 LTS 维护承诺。** 从 `v6.1.0-lts` 延续第六代兼容契约。当前模板版本写在 `template/VERSION` 与 `engine/package.json`。

- **同代冻结契约**：写作契约（`template/AGENTS.md`）、课程 `id`、讲义文件名规则、小测与任务题键哈希算法（FNV-1a）、本地学习记录结构与备份格式（`format: 1`）、以及 `zx` 命令行入口与退出码在 `6.x` 周期内保持向后兼容，已有第六代课程可直接通过整包替换 `template/` 完成平滑升级。v5 课程和学习记录请继续使用其对应的历史版本。
- **作者与维护环境**：本版以 **Node 26 LTS（`26.x`，实测 Windows 11 + Node 26.13.0）** 为首个 LTS 的官方写课工具与维护基线；写课无需安装任何第三方依赖。
- **支持与补丁范围**由 [vigilux418](https://github.com/vigilux418) 在 `v6.x` 周期内维护，问题通过仓库提交与记录跟踪。补丁优先处理安全漏洞、学习记录损坏或丢失、课程生成或打开失败及已支持环境中的功能回归。内嵌库包含 KaTeX `0.19.1`、highlight.js `11.12.0`、Milkdown Crepe `7.23.0`、CodeMirror 6、Mermaid `12.4.1`（按发行源码映射 VLQ 实际内嵌 65 个 `.pnpm` 依赖与 `@mermaid-js/parser`，含 `elkjs` `0.12.0`、`DOMPurify` `3.4.17`、`katex` `0.18.11`、`chevrotain` `13.2.0`、`d3-sankey` `0.12.3`、`roughjs` `4.6.6`、`khroma` `2.1.0`、`@braintree/sanitize-url` `7.1.2` 与 `fastdom` `1.0.12`）、D3 `7.9.2` 与 `@dagrejs/dagre` `3.1.4`，完整版本见 [`template/vendor/VERSIONS.txt`](template/vendor/VERSIONS.txt)，全部实际打包署名与许可文本见 [`template/vendor/notes/MERMAID-LICENSES.txt`](template/vendor/notes/MERMAID-LICENSES.txt) 并随课程按需分发。

**浏览器与验证边界。** 桌面基线为 Chromium 和 Edge 120 以上、Firefox 140 以上、Safari 17.4 以上。验收在 Windows 11 的 Playwright Chromium、Firefox、WebKit 三个内核里完成（含双交付形态与移动视口）；基线最旧内核（Chromium 120.0.6099、Firefox 140.0.2、WebKit 17.4）已实际走过一遍：文件夹和导出的单文件两种形态，手机和宽屏两种尺寸，启动、代码着色、公式、内置字体、版面体检、翻页、搜索落到命中处、笔记重开还在、旁注、小测、换主题、目录都正常，控制台没有报错。更旧的内核不检测、不降级。四处是渐进增强，不支持的内核里自动没有：翻页时新旧两页的交叉淡入（Firefox 没有；导出的单文件在页面里换页，也没有）、浮层关闭时的淡出（只有 Chromium 有）、打印稿的页眉和页码（只有 Chromium 有）、浮层背后那层变暗的遮罩（Chromium 和 Edge 120 上实测没有；按 Chromium 的发布说明，从 122 起才有）。**未纳入本版实测的范围**：真机 iOS / Safari、macOS / Linux 命令行环境；Android 手机经文件管理器通过 `content://` 打开单文件的行为沿用历史修复设计，待使用本版最终单文件在原设备上补验换讲、前后退与刷新后再列入正式真机支持清单。

**`v6.3.1` 体积基线（按 1 KiB = 1,024 字节、1 MiB = 1,048,576 字节实测计量；对比 `v6.1.0-lts` 导出的 10.4 MiB）。**

| 口径                     | 大小      | 说明                                                                                              |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------- |
| 引擎自己的样式和脚本     | 0.39 MiB  | `zhixu.css` 106.3 KiB、`app.js` 281.7 KiB、`zhixu.js` 14.7 KiB，未压缩                            |
| 笔记编辑器与离线 Mermaid | 2.91 MiB  | `editor.js` 765.6 KiB（gzip+Base64，原 1,694.6 KiB）、`editor.css` 34.4 KiB、`mermaid.js` 2.12 MiB |
| 交互图共享库目录         | 1.25 MiB  | `template/vendor/visual/`（D3、Dagre、`ui.css`、字体内联 KaTeX）；**未用到时不进 `zx pack` 单文件** |
| 一门可以直接复制走的课程 | 13.70 MiB | 示例课四讲加 `template/`（含字体 7.0 MiB、KaTeX/highlight 1.5 MiB、笔记引擎、交互图共享库与工具） |
| 完整母版                 | 15.46 MiB | 再加上 `engine/` 与 `skills/`，不含 `node_modules`、`export/`、`.out/`、`.git/`                   |
| 导出的单文件             | 13.76 MiB | 示例课 `export/算法与问题求解.html`（含全部实际内置组件许可；未用交互图共享库，零额外打包）        |

打开一讲实际载入的文件：有代码也有公式的第 2 讲是 14 个文件、7.6 MiB，其中正文和楷体两个字体 7.0 MiB；首页是 9 个文件、7.1 MiB。字体用的是 WOFF 而不是更小的 WOFF2：文件都在本地磁盘上，省下的字节换不来时间，解码却是每翻一页都要做一遍（实测见 `engine/fonts/README.md`）。

## 许可与署名

知序由 [vigilux418](https://github.com/vigilux418) 创建。仓库中的原创引擎、文档和示例课程采用 [MIT 许可证](LICENSE)。新建课程随模板获得一份引擎许可。用知序编写的课程内容由其作者确定授权方式。

- Noto Serif SC、LXGW WenKai Screen、JetBrains Mono 的浏览器字体子集与 KaTeX 数学字体采用 SIL OFL 1.1，许可在 [`template/fonts/`](template/fonts/)。
- KaTeX、Milkdown Crepe、CodeMirror 6、Mermaid、unified/remark、`@dagrejs/dagre` 采用 MIT 许可；highlight.js 与 D3 采用 BSD/ISC 许可；Mermaid `12.4.1` 实际内嵌的 `elkjs` `0.12.0` 采用 EPL-2.0（源码见 `https://github.com/kieler/elkjs/tree/0.12.0`），`DOMPurify` `3.4.17` 采用 Apache-2.0 / MPL-2.0 双许可（本仓库选用 Apache-2.0），其余内嵌包完整署名见 [`MERMAID-LICENSES.txt`](template/vendor/notes/MERMAID-LICENSES.txt)。[代码许可](template/vendor/)
- 写课 Skill 中的交互图视觉评审协议参考改编自 Google Research 的 `PaperVizAgent`（Apache-2.0，上游 `main @ e088a8fff74cc363b6897c0843631fff76484908`），见 [`skills/zhixu-course/NOTICE`](skills/zhixu-course/NOTICE) 与随附许可正文 [`LICENSE-APACHE-2.0.txt`](skills/zhixu-course/LICENSE-APACHE-2.0.txt)。
- 提示卡图标来自 Material Design Icons，采用 Apache-2.0。[来源与许可](template/LICENSE-MDI.txt)
- 维护用《通用规范汉字表》转录来自 MIT 授权版本。[字表许可](engine/fonts/LICENSE-hanzi-8105.txt)

`zx pack` 生成的单文件通过 HTML 文件末尾的 `zx-licenses` 注释携带引擎及实际内置组件的许可。
