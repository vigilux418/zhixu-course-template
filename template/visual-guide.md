# 交互图工具（`zx visual`）

使用 `zx visual` 把一页可交互、完全离线的教学小程序嵌入知序讲义。图件运行在 `sandbox="allow-scripts"` 且 `referrerpolicy="no-referrer"` 的 `about:srcdoc` 隔离框内，附带严格离线 CSP（`default-src 'none'`），读者双击目录版或 `zx pack` 单文件 HTML 即可离线操作。

## 1. 工作流

1. 在课程根目录下新建 `visuals/`，为一个明确的学习问题编写独立 HTML（完整 `<!doctype html>`、`head`、`body`）与清单 JSON。
2. **先独立验算预期值**，再设计交互控件与断言清单。图件应呈现真实几何/拓扑/状态图形（`<svg>` 或 `<canvas>`），让读者通过直接操作（拖拽、点击节点、步进、滑块）看见图形与读数同步变化，而不仅是文字卡片。
3. 运行行为回放与多视口体检，并输出裁切截图与评审包：
   ```bash
   node template/tools/zx.js visual visuals/plot.json --json --shots export/visual-checks/plot
   ```
   工具会自动在 **浅色（`663`、`325`、`255px`）、深色（`663`、`325`、`255px`）与纸张（`663px`）** 下回放检查，复用 `zx look` 的 SVG 越界/重叠/出框、表格过窄与按钮折行规则，并将按实际内容高度裁切的截图和 `critic-bundle.json` 写入 `--shots` 目录。
4. **独立读图评审（视觉门禁）**：由写课 Harness 或独立 Critic Agent 实际打开 `critic-bundle.json` 中的截图，按 `skills/zhixu-course/references/visual-critic.md` 输出严格 fail-closed 评审结果（缺图或字段缺失均保持待验，不可放行）。
5. 通过后优先写入文件或直接替换讲义占位，避免把大段 Base64 塞进模型上下文：
   ```bash
   # 写入独立片段文件（默认共享库按 data-visual-libs 去重，并附带 ≤ 80 KiB 打印静态快照）
   node template/tools/zx.js visual visuals/plot.json --out visuals/plot.figure.html --json

   # 或直接替换讲义中 <figure id="visual-plot">...</figure> 占位
   node template/tools/zx.js visual visuals/plot.json --into 02-binary-search.html --json
   ```
   如需旧版完全自包含单图件，可加 `--inline-libs`；如不附带打印静态快照，可加 `--no-snapshot`。
6. 在课程根目录运行 `build`、`check --json`、`look` 与 `pack`，确认目录版与单文件版均无报错。

## 2. 共享内置库（按需去重）

图件中可直接引用下列受控标识符；`zx visual` 默认在 `<figure>` 上写出 `data-visual-libs="..."`，运行期与 `zx pack` 每门课**至多打包一次**，未使用的课程零体积开销：

| 标签写法 | 库名 | 用途 |
| --- | --- | --- |
| `<link rel="stylesheet" href="zx:ui">` | `ui` | 知序交互图响应式卡片、按钮、分段开关、滑块、KPI 读数卡、图例、状态条与 SVG 标签白边 `.zxv-halo` |
| `<script src="zx:d3"></script>` | `d3` | D3 `7.9.2`：比例尺、曲线、坐标轴、力导向与 SVG 数据绑定 |
| `<script src="zx:dagre"></script>` | `dagre` | `@dagrejs/dagre` `3.1.4`（含 `graphlib`）：DFA、状态机、树、DAG 与流程图自动布局 |
| `<script src="zx:katex"></script>` | `katex` | KaTeX `0.19.1`（自动注入已内联 `woff2` 字体的离线样式，目录版与单文件版均可离线渲染公式） |

本地 `.css`、普通 `.js` 和图片（`.png`/`.jpg`/`.webp`/`.gif`/`.svg`/`.avif`）只能使用课程目录内的相对路径，由工具自动内联。禁止 `type="module"`、`async`/`defer`、`@import`、外部 `http(s)://` 链接以及 CSS 中除 `#id` 和 `data:image/`/`data:font/` 以外的 `url(...)`。

## 3. 主题切换与设计令牌（与 `tokens.css` 精确对齐）

知序会自动向图件同步 `:root[data-tone]`，取值为 `light`（默认）、`sepia`（纸张）或 `dark`（深色）。**不要硬编码纯黑/纯白文字或底色**，始终使用内置变量：

| 令牌 | `light`（浅色） | `sepia`（纸张） | `dark`（深色） | 用途 |
| --- | --- | --- | --- | --- |
| `--visual-paper` | `#fcfcfa` | `#f6f0e3` | `#15181d` | 页面底色 |
| `--visual-wash` | `#f3f4f3` | `#ece4d2` | `#1d2128` | 卡片、读数块、工具栏淡底 |
| `--visual-raise` | `#ffffff` | `#fbf7ec` | `#21262e` | 舞台/画布、按钮表面 |
| `--visual-ink` | `#14181f` | `#2a2318` | `#eef1f5` | 主文字、主坐标轴、标题 |
| `--visual-text` | `#2a2f38` | `#3a3125` | `#c9cfd9` | 次级说明文字 |
| `--visual-muted` | `#5f6875` | `#6a5f4c` | `#949eac` | 刻度、图例、辅助线标签 |
| `--visual-accent` | `#2757c6` | `#2a52a8` | `#8ab0fb` | 主强调色、活动状态/边 |
| `--visual-accent-strong` | `#1b3f96` | `#1c3a7c` | `#b1cbfd` | 悬停/高对比强调色 |
| `--visual-accent-wash` | `#eaf0fc` | `#e4e3dc` | `#1c2940` | 选中高亮淡底 |
| `--visual-on-accent` | `#ffffff` | `#ffffff` | `#0f1522` | 强调色按钮上的文字 |
| `--visual-rule` | `#e2e4e3` | `#ddd3be` | `#2c323b` | 细分隔线、网格线 |
| `--visual-rule-strong` | `#c5c9c9` | `#c2b69c` | `#414a57` | 控件边框 |
| `--visual-good` / `--visual-good-wash` | `#1c7449` / `#e6f4ec` | `#1f6b45` / `#e1e8d2` | `#73cf9d` / `#17291f` | 接受态、正确/命中 |
| `--visual-bad` / `--visual-bad-wash` | `#b93225` / `#fbebe8` | `#a82f23` / `#f3dfd3` | `#f08d80` / `#321c19` | 拒绝态、冲突/越界 |
| `--visual-mark` / `--visual-mark-wash` | `#9a5b0a` / `#fbf1dc` | `#8a5208` / `#f1e3c2` | `#e3b15d` / `#2e2717` | 警示、切线/关键标记 |

若需在 `<canvas>` 中随主题重绘，监听 `MutationObserver` 观察 `document.documentElement` 的 `data-tone` 属性变化后读取 `getComputedStyle(document.documentElement).getPropertyValue(...)`。

## 4. 清单格式与可用动作

```json
{
  "version": 1,
  "id": "secant",
  "title": "割线如何靠近切线",
  "entry": "secant.html",
  "fallback": "在 x=1 与 x=1+h 之间取割线。对 f(x)=x²，斜率为 2+h，h 接近零时斜率接近 2。",
  "height": 460,
  "checks": [
    {
      "name": "正向缩短区间",
      "steps": [
        { "action": "text", "selector": "#slope", "value": "3.00" },
        { "action": "input", "selector": "#distance", "value": "0.10" },
        { "action": "text", "selector": "#slope", "value": "2.10" },
        { "action": "drag", "selector": "#point-q", "dx": -60, "dy": 0 },
        { "action": "click", "selector": "#reset" },
        { "action": "text", "selector": "#slope", "value": "3.00" }
      ]
    }
  ]
}
```

- **操作动作**：
  - `click`：点击 HTML 或 SVG 元素（自动兼容 `SVGElement` 指针/鼠标事件，并校验中心不被遮挡）。
  - `input`：向 `input`、`select`、`textarea` 设值并派发 `input`/`change`；`range`/`number` 支持数值容差（`"0.10"` 等价于 `"0.1"`）。
  - `drag`：拖拽控件或 SVG 节点，支持 `{ dx, dy }` 相对位移或 `{ toSelector }` 目标选择器。
  - `hover`：触发悬停指针/鼠标事件。
  - `keydown`：聚焦并通过浏览器级 CDP `Input.dispatchKeyEvent` 派发可信按键（`value` 为键名，如 `"ArrowRight"`、`"Enter"`、`" "`；可直接激活原生 `<button>` 及自定义键盘监听器）。
  - `wait`：等待 `0–1500` 毫秒整数（用于动画步进）。
- **断言动作**：`text`、`value`（`range`/`number` 支持数值容差）、`count`（非负整数）、`visible`。
- `height` 须为 `260..960` 的整数，建议与 `663px` 宽屏首屏实测高度误差不超过 `80px`。

## 5. 图形工艺建议

- **SVG 节点框**：把矩形框与标签包在 `<g data-node>` 中，`zx visual` 会自动检查文字是否超出框边。
- **防遮挡标签**：曲线/边上的 `<text>` 加上 `class="zxv-halo"`（背景色描边 `paint-order: stroke`），并沿法线/切线错开偏移，避免压线或互相重叠。
- **有向图与状态机**：用 `zx:dagre` 计算节点坐标与边折点，对双向边与自环显式偏移控制点；当前活动状态与刚触发的转移边用 `--visual-accent` 加粗高亮。
- **窄屏可用性**：在 `255px` 宽度下不出现横向滚动，按钮文字简短避免折成两行，`<svg>` 始终设置合理 `viewBox`。
- **打印与降级**：默认附带的 `<img data-visual-snapshot>`（≤ 80 KiB）与 `<p data-visual-fallback>` 会在打印稿（双形态）及**目录版**禁用脚本时自动显示；**单文件版**禁用脚本时 `<noscript>` 展示纯文字摘要（`<p data-visual-fallback>`）。
- **离线边界**：宿主页设置 `<meta http-equiv="Content-Security-Policy" content="frame-src 'none'">`（单文件版静态写入 `<head>`，目录版由 `zhixu.js` 同步写入），隔离图件位于 `sandbox="allow-scripts"` 的 `srcdoc` iframe 内（opaque origin）并经运行时双次 `DOMParser` 校验与 `default-src 'none'` CSP 注入。实测在最低支持的 Chromium 120 / Firefox 140 / WebKit 17.4 上阻止普通外链导航与脚本跳转且保留本地交互；具体浏览器规范与真机边界见项目说明。
