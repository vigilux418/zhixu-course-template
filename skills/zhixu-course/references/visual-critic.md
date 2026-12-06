# 交互图视觉质量评审协议（Visual Critic，Fail-Closed）

> 本评审协议借鉴并改编自 Google Research 开源的 `PaperVizAgent`（Apache-2.0，见 `../NOTICE`），针对知序的**离线交互式教学图件**增加了多主题对比度、窄屏可读性与交互状态变化检查，并将上游缺图时的静默放行默认值修正为**严格 fail-closed**。

## 1. 双轨评审定位

- **默认轨道（写课 Harness 原生读图）**：由写课 Agent 调用**独立上下文的只读 Critic 子 Agent**，直接读取 `--shots` 目录生成的 `critic-bundle.json` 与实际裁切截图（PNG/JPG），结合图件源码与清单断言进行评审。
- **可选对照轨道（Python 上游桥接）**：仓库 `engine/paperviz-critic-bridge.py` 提供可选的外部多模态 API 对照脚本，不作为核心写课流程的依赖。

## 2. Fail-Closed 门禁规则（不可绕过）

出现以下任一情况时，门禁**必须保持 `pending`（待验）或 `fail`**，**绝不允许**输出 `"No changes needed."` 或视为通过：

1. `critic-bundle.json` 缺失，或其中 `ok !== true`（注意：确定性回放通过 ≠ 图像评审通过）。
2. 至少有一张必需截图缺失、未通过 JPEG/PNG 文件头魔数校验、与 `critic-bundle.json` 记录的 `sha256` 不一致，或 `inspectedShots` 缺少必需状态覆盖（`wide-light-initial`、`wide-light-interactive`、`wide-dark`、`narrow` 四类中凡 bundle 已采集者均须至少覆盖 1 张）。
3. 评审者未能调用真实读图工具（`visionVerified !== true`）；凡 `critic-bundle.json` 包含 `htmlSha256` 时，评审 JSON **必须**提供并精确匹配 `htmlSha256` 与 `bundleSha256`。
4. 返回 JSON 缺少任意必填字段：`visionVerified`、`verdict`、`inspectedShots`、`scores`、`findings`、`revisions`。
5. `scores` 中任一维度低于 `3`（满分 `5`），或存在 `severity: "blocker"` 的 `findings`。

## 3. 四维评分标准（每维 1–5 分）

1. **`faithfulness`（数学/算法忠实度）**
   - 图形几何、状态转移、公式符号、边界条件与题目定义完全一致；独立算例与图上读数一致。
   - **一票否决**：只用文字卡片/进度条冒充状态机、几何曲线或数据结构（`hasVectorOrCanvas === false` 且课题本应画图）。
2. **`readability`（可读性与零碰撞）**
   - 节点标签居中且不超出框边；边标签/曲线点标签不压线、不互相重叠；字号在 `663px` 与 `325px` 下清晰可辨；无横向滚动或截断。
3. **`pedagogy`（交互与教学清晰度）**
   - 控件紧扣核心概念（如可拖拽点 `Q` 观察割线趋近切线、DFA 步进高亮当前转移边、二分查找收窄 `[lo, hi]` 区间）。
   - 操作前后图形有明显视觉变化（`stateVisualChanged === true`），读者一眼能看懂“改了这个参数为什么导致那个结果”。
4. **`aesthetics`（三色主题与版面克制）**
   - 浅色、纸张、深色下文字、箭头、网格线、数学公式均保持足够对比度（无深底黑字、白底淡灰字或刺眼硬编码色）。
   - 高度紧凑（无大块空白），视觉层级主次分明：舞台居中占视觉重心，控件与 KPI 读数规整克制。

## 4. 必填评审输出 JSON Schema

```json
{
  "schema": "zhixu-visual-critic-review/v1",
  "id": "secant",
  "visionVerified": true,
  "verdict": "pass",
  "inspectedShots": [
    "secant-663-light-initial.jpg",
    "secant-663-light-1.jpg",
    "secant-663-dark-1.jpg",
    "secant-325-light-1.jpg",
    "secant-255-light-1.jpg"
  ],
  "scores": {
    "faithfulness": 5,
    "readability": 4,
    "pedagogy": 5,
    "aesthetics": 4
  },
  "findings": [
    {
      "severity": "minor",
      "shot": "secant-255-light-1.jpg",
      "detail": "窄屏下 KPI 读数折成两列，清晰无遮挡。"
    }
  ],
  "revisions": []
}
```

- `verdict` 只能是 `"pass"`、`"revise"` 或 `"pending"`。
- 当 `verdict === "pass"` 时，必须满足：`visionVerified === true`、`inspectedShots.length >= 3`、四项分数均 `>= 4`（或均值 `>= 4` 且最低 `>= 3`）、无 `blocker` / `major` 级 `findings`。
- 当 `verdict === "revise"` 时，`revisions` 必须给出具体到坐标/标签/颜色/控件的可执行修改建议，修改后重新运行 `zx visual --shots` 并复审。
