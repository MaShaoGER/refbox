# RefBox 十字分镜工作台 · 可复制测试文段

> 适用页面：`http://localhost:3000/workbench?mode=cross`\
> 用途：直接复制下文中的标题、画风前缀、各格 Prompt 与对白字幕，快速实测 **连贯承接（`chainPrev`）**、**单格屏蔽全局参考**、**`Pilot First` 首格定调**、**局部修改 `DIRTY` 增量重绘**、**`SPLIT` 对比** 与 **故事板总览 / ZIP 导出**。

---

## 剧本一（完整 5 格推荐）：《雨夜便利店的最后一把伞》

> 特点：同时覆盖「首格定调」「`P02` 承接 `P01`」「`P03` 空镜屏蔽全局主角参考」「`P04` 独立并行机位」「`P05` 承接 `P04`」，适合完整验证十字工作台全部核心能力。

### 0. 全局设置（左上 Hub & 右栏 & 左栏组 B）

- **故事标题**（填入左上 `HUB` 输入框）：
```text
雨夜便利店的最后一把伞
```

- **右栏全局控制台推荐参数**：
  - 画幅：`16:9`
  - 并发池：`2`
  - 省用量策略（`COST GUARD`）：先勾选 `仅生成未完成与已修改格` + `首格定调（Pilot First）`（确认 `P01` 画风满意后取消 `Pilot First` 跑完剩余格）

- **全话共享画风前缀**（展开左栏最下方 `全话锁定参考与画风 (GLOBAL)` → `全话共享画风前缀`）：
```text
Japanese anime film still, Makoto Shinkai inspired cinematic lighting, delicate lineart, rich rain reflections, teal and warm amber color contrast, 35mm film grain, high detail, no text, no watermark
```

- **通用负向提示词**（可选，按需粘贴到各格 `NEG` 输入框）：
```text
lowres, blurry, extra fingers, deformed hands, speech bubble, comic panel border, text, watermark, signature
```

- **可选全局参考图**：若在 `GLOBAL` 添加 1 张主角参考图，建议测试在 `P03` 开启「屏蔽本格」以验证单格局部屏蔽。

---

### P01 · 开场建立（远景 · 平视）
- **分镜标题**：`便利店霓虹雨夜`
- **景别 / 机位**：`远景` / `平视`
- **承接上一格（CHAIN PREV）**：`OFF`（首格默认关闭）

**画面描述 Prompt**：
```text
Wide establishing shot of a quiet Tokyo street corner on a heavy rainy night, a glowing 24-hour convenience store with warm fluorescent light spilling onto wet dark asphalt, neon signs reflecting in puddles, a black-haired young woman in a beige trench coat standing outside under the narrow awning shaking water off a folded coat, cinematic atmosphere
```

**对白字幕 Dialogue**：
```text
雨势比天气预报说得还要大啊……
```

---

### P02 · 主体切入（中景 · 平视 · 承接 P01）
- **分镜标题**：`玻璃门外的微光`
- **景别 / 机位**：`中景` / `平视`
- **承接上一格（CHAIN PREV）**：`ON`（承接 `P01` 人物穿搭与雨夜光线）

**画面描述 Prompt**：
```text
Medium shot from inside the convenience store looking out through the glass sliding door, the same black-haired young woman in a beige trench coat wiping raindrops from her cheek, warm interior light illuminating her face against the cool blue rainy street behind her, soft shallow depth of field
```

**对白字幕 Dialogue**：
```text
里面应该还剩最后一把透明伞吧。
```

---

### P03 · 道具空镜（特写 · 俯拍 · 测试屏蔽全局主角参考）
- **分镜标题**：`伞架上的最后一把`
- **景别 / 机位**：`特写` / `俯拍`
- **承接上一格（CHAIN PREV）**：`OFF`
- **全局参考策略**：若设置了全局人物参考图，点击该参考右侧 **「屏蔽」**（避免特写空镜强行塞入人物脸部）

**画面描述 Prompt**：
```text
Top-down close-up shot of a stainless steel umbrella stand near the convenience store entrance, wet tiled floor with water droplets, only one clear plastic vinyl umbrella remaining in the rack, warm indoor light glinting on the curved white handle and wet metal frame, no people
```

**对白字幕 Dialogue**：
```text
太好了，真的还剩一把。
```

---

### P04 · 角色互动（近景 · 过肩 · 独立并行）
- **分镜标题**：`同时伸出的手`
- **景别 / 机位**：`近景` / `过肩`
- **承接上一格（CHAIN PREV）**：`OFF`（与 `P02`/`P03` 无串行依赖，可观察并发池 `2` 同时执行）

**画面描述 Prompt**：
```text
Over-the-shoulder close-up shot inside the warm convenience store doorway, the black-haired woman in a beige trench coat reaching for the clear umbrella handle while a young man in a dark navy hoodie also reaches out at the exact same moment, both pausing in surprise, warm convenience store shelves softly blurred in background
```

**对白字幕 Dialogue**：
```text
啊——不好意思，这把伞……
```

---

### P05 · 结局定格（近景 · 仰拍 · 承接 P04）
- **分镜标题**：`共撑一把伞`
- **景别 / 机位**：`近景` / `仰拍`
- **承接上一格（CHAIN PREV）**：`ON`（承接 `P04` 两位角色服装与情绪）

**画面描述 Prompt**：
```text
Low-angle medium close-up outside the convenience store under the pouring rain, the young man in a dark navy hoodie and the black-haired woman in a beige trench coat standing close together beneath the same clear plastic umbrella, warm shop light behind them, gentle smiles, glowing raindrops frozen in mid-air
```

**对白字幕 Dialogue**：
```text
不介意的话，顺路一起走一段吧。
```

---

## 剧本二（3 格极速冒烟测试）：《屋顶天台的黄昏告白》

> 适用场景：页面默认新建故事就是 `3` 格（`P01`–`P03`），直接复制进默认 3 格即可零增删开跑，消耗配额最少。

- **故事标题**：
```text
屋顶天台的黄昏告白
```

- **全话共享画风前缀**：
```text
Studio anime key visual, golden hour sunset sky, warm rim lighting, clean cel shading with soft atmospheric bloom, 16:9 widescreen, no text
```

| 格号 | 标题 | 景别 / 机位 | CHAIN | 画面描述 Prompt（直接复制） | 对白字幕 Dialogue |
| --- | --- | --- | --- | --- | --- |
| **P01** | `天台铁门` | `全景` / `平视` | `OFF` | `Wide shot of a Japanese high school rooftop at golden hour sunset, chain-link fence glowing in orange sunlight, a teenage boy in a white summer school shirt standing near the railing holding a small paper envelope, breeze ruffling his hair, dramatic clouds` | `终于等到放学后的这个时间了。` |
| **P02** | `夕阳侧颜` | `中景` / `平视` | `ON` | `Medium shot of a teenage girl in a navy school sailor uniform stepping onto the sunlit rooftop, turning toward the boy as golden wind blows her hair across her face, warm lens flare, hopeful expression` | `你叫我来天台，是有什么事吗？` |
| **P03** | `递出的信` | `特写` / `仰拍` | `ON` | `Low-angle close-up framed between the two students silhouettes against a glowing orange-violet sunset sky, the boy extending the white envelope with both hands while the girl looks at it with wide surprised eyes, soft wind and warm rim light` | `这封信……其实我已经写好很久了。` |

---

## 推荐实测验证清单

1. **首格定调（Pilot First）**：开启 `Pilot First` 点右栏黄色主按钮 → 应只生成 `P01`，完成后批次自动 `PAUSED`。
2. **并发与 `chainPrev` 连贯**：取消 `Pilot First` 点继续执行 → `P02` 会等待 `P01` 完成后注入其成图作为参考；`P03`、`P04` 可独立推进。
3. **`SPLIT` 滑动对比**：在 `P02` 或 `P05` 顶部点击 `SPLIT`，拖动滑块对比与上一格的角色/色调一致性。
4. **增量 `DIRTY` 重绘**：任意修改已 `DONE` 的 `P02` 的 Prompt（会变为 `◐ DIRTY`），保持 `仅生成未完成与已修改格` 开启再点生成 → 只消耗 `1` 次配额重绘 `P02`。
5. **故事板与导出**：切到 `故事板总览` 查看 `3列网格 / 条漫竖排`，分别测试 `ZIP 下载`（包含图片与 `storyboard.json`）和 `批量入库`。
