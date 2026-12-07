# RefBox · 故事分镜批量生图工作台规划与路线图

> 创建日期：2026-12-06\
> 交互原型：[prototypes/comic-batch-workbench-prototype.html](../prototypes/comic-batch-workbench-prototype.html)\
> 视觉规范：[docs/DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)

---

## 1. 定位与目标

面向**连续漫画 / 剧情分镜小故事**的批量生图工作台，打通两条入口：
1. **UI 界面操作（`/workbench`）**：保留 RefBox 瑞士工业风与现有三栏骨架，升级为**十字交叉工作台（横条分镜序列 × 竖条参考与内容槽位）**，兼顾角色/画风一致性与低配额消耗。
2. **API / AI Agent 操作（`/api/v1/*`）**：外部脚本、工作流工具或 AI Agent 可通过 PAT 令牌完成「一句话拆解分镜 → 批量提交生成 → 查询状态 → 批量入库/导出」。

---

## 2. 界面与交互定稿规范（Cross-Axis 十字布局）

### 2.1 骨架比例与区域职责
- **顶栏与页头**：顶栏 `44px`（L0 最深底 `#090A0B`）+ 单行紧凑 Hero `50px`（含 `02` 编号、标题、`单图模式 / 十字分镜模式` 切换、Quota 读数、`清空`），避免与工作区主按钮抢焦点。
- **三栏两行十字骨架（`340px | 1fr | 280px` × `156px | 1fr`）**：
  - **左上交点（Cross Hub）**：故事标题、完成进度（`02 / 05 DONE`）、`单格精修 / 故事板总览` 视图切换、快捷键提示（`← / →` 切分镜、`↑ / ↓` 切槽位、`Enter` 展开）。
  - **顶横条（横向分镜序列）**：展示 `P01`–`P0N` 缩略图、景别、状态点（`● DONE` / `○ DRAFT` / `◐ DIRTY` / `▸ RUN`），支持移动顺序、复制、删除、新增及「✦ AI 拆解分镜」。
  - **左竖条（`340px` 统一手风琴槽位）**：
    - **组 A · 当前格 `P0X` 内容与参考**（置顶，零滚动编辑）：①「画面描述与镜头」槽（Prompt + AI 润色 + 景别/机位芯片 + 对白预览）；②「承接上一格（Chain Prev）」连贯锚点开关；③ 当前格专属参考图槽 + 快速追加条（`+ 主体 / 姿势 / 服装 / 场景 / 构图`）。
    - **组 B · 全话锁定参考与画风（GLOBAL）**（默认折叠）：①「全话共享画风前缀」；② 全局角色/画风参考图，支持**按格临时屏蔽**（例如纯特写空镜时单格屏蔽主角参考）。
  - **中画布（`1fr` 主视觉焦点）**：
    - `单格精修`：棋盘格画布 + 四角取景框 + 对白字幕叠加预览 + **对比上一格（SPLIT）** + 候选图切换 / 重绘本格 / 设为下格锚点 / 入库。
    - `故事板总览`：支持「分镜网格 3 列」与「条漫竖排阅读」，带对白检查整话节奏，点击任意格直达精修。
  - **右栏（`280px` 纯净全局控制台）**：仅放跨全话生效的全局参数（模型 / 画幅 / 分辨率 / 并发）、`COST GUARD` 省用量策略与粘性底部执行区。

### 2.2 L0–L4 五级菜单层级与视觉重点
| 层级 | 对象 | 视觉规则 |
| --- | --- | --- |
| **L0** | 全站顶栏 | `#090A0B` 最深底色 + `2px` 强底线 `#3B3E42` |
| **L1** | Hero 与四大主区域 | `#3B3E42` 强分隔线 + 方形索引徽标 + 粗体中文标题 + 弱化英文副标 |
| **L2** | 功能分组（当前格 vs 全话锁定 / 参数 vs 省流） | **`10px` 凹槽隔断（`#090A0B`）** + `6px` 实心色标（白/青/灰）+ 粗体分组名 |
| **L3** | 同组并列槽位 / 参数行 | 组内 `#1D1F21` 极细暗线分隔，有序灰阶递进 |
| **L4** | 展开抽屉（父子包含） | 父行高亮 `g2` + 左 `3px` 黄条；子抽屉下沉 `#0B0C0D` + 左侧缩进贯穿树形引导轨 + `1px` 强线收口 |

- **三层焦点控制**：全屏仅右栏底部「`批量生成待生格 (N) ▸`」为实心 `#FFC400` 主按钮；其余选项（景别/机位/模式/复选框）统一为高对比黑白灰，避免强调色泛滥。

### 2.3 省用量策略（Cost Guard）
1. **先文本拆解再生图**：`AI 拆解分镜` 只消耗 1 次文本 Assist 生成分镜草稿与占位线框，确认镜头与台词后再出图。
2. **增量跳过已定稿**：`仅生成未完成与已修改格` 默认跳过 `DONE`；局部修改某格 Prompt 或参考时仅将该格标为 `DIRTY`。
3. **首格定调（Pilot First）**：开启后批量执行只跑第 1 张未完成格，确认角色与画风稳定后再一键跑完剩余格。
4. **同话锁 Seed 与单候选（`n=1`）**：默认关闭多候选抽卡，底部实时显示「预计消耗配额 & 跳过格数」。

---

## 3. 技术架构与数据模型

### 3.1 复用现有底座
- 单图生图执行与渠道驱动：`src/lib/ai/service.ts`、`generation_jobs`、`ai_providers`、`ai_usage`
- 后台任务与实时进度：`background_tasks`（`src/lib/runtime-logs.ts`）+ SSE 推送
- 外部认证与审计：`personal_access_tokens`（`src/lib/pat.ts`）+ `withV1ApiLogging`

### 3.2 新增数据库表（`src/db/schema.ts`）
1. **`generation_batches`（故事/批量批次表）**
   - 基础信息：`id`, `userId`, `title`（故事标题）, `source`（`UI_CROSS` / `UI_LIST` / `API`）, `status`（`DRAFT` / `RUNNING` / `PAUSED` / `SUCCEEDED` / `PARTIAL_FAILED` / `CANCELLED`）
   - 全局设定：`globalStylePrompt`, `globalRefsJson`（全局参考槽列表）, `providerId`, `modelId`, `aspectRatio`, `resolution`, `concurrency`, `costOptionsJson`（`onlyDirty`/`pilotFirst`/`reuseSeed`）
   - 统计与关联：`totalItems`, `doneItems`, `failedItems`, `backgroundTaskId`, `idempotencyKey`, `webhookUrl`, `createdAt`, `updatedAt`, `completedAt`
2. **`generation_batch_items`（分镜子任务表）**
   - 编排信息：`id`, `batchId`, `sortOrder`, `code`（`P01`…）, `title`, `shotSize`, `cameraAngle`
   - 内容与参考：`prompt`, `negativePrompt`, `dialogue`, `chainPrev`（是否承接上一格成图）, `mutedGlobalRefIdsJson`, `panelRefsJson`
   - 执行态：`status`（`DRAFT` / `DIRTY` / `PENDING` / `RUNNING` / `DONE` / `FAILED`）, `jobId`（关联 `generation_jobs.id`）, `retryCount`, `errorMessage`, `createdAt`, `updatedAt`

### 3.3 批量调度引擎（新增 `src/lib/ai/batch-generate.ts`）
- **有界并发池 + `chainPrev` 依赖解析**：
  - 未开启 `chainPrev` 的格可按 `concurrency`（默认 `2`）并行调用 `runGenerationJob`。
  - 开启 `chainPrev: true` 的格自动等待前一格（`sortOrder - 1`）达到 `DONE`，并将其 `outputMediaId` 注入本次生图的参考输入中，保证相邻格服装、光线连续。
- **配额保护**：启动前预检 `dailyQuota`；执行中按子任务扣减；配额耗尽时将批次状态置为 `PAUSED` 而非全部置为失败。
- **故障恢复**：服务重启时自动扫描卡在 `RUNNING` 的批次与子任务并回退为可重试状态；支持 `pause` / `resume` / `cancel` / `retry_failed`。

---

## 4. API / AI Agent 自动化契约（`/api/v1/*`）

1. **单图接口对齐**
   - 为 `POST /api/v1/ai/generate` 补齐 `async: true`，新增 `GET /api/v1/ai/jobs/[id]` 查询单任务结果。
2. **故事拆解辅助接口**
   - 在 `POST /api/ai/assist` 与 `POST /api/v1/ai/assist` 新增 `action: "split_story"`：传入 1 句话梗概与期望格数，返回结构化分镜列表（`title`, `shotSize`, `cameraAngle`, `prompt`, `dialogue`, `chainPrev`）。
3. **批量分镜批次接口**（PAT 作用域沿用 `ai:generate` 或拆分 `ai:batch`）
   - `POST /api/v1/ai/batches`：创建或提交批次（支持 `idempotencyKey` 防重放、`pilotFirst`、可选 `webhookUrl`）。
   - `GET /api/v1/ai/batches` & `GET /api/v1/ai/batches/[id]`：分页查询批次列表、进度汇总与各格 `outputMediaId` / 图片 URL。
   - `POST /api/v1/ai/batches/[id]/actions`：执行 `run` / `pause` / `resume` / `cancel` / `retry_failed`。
   - `POST /api/v1/ai/batches/[id]/publish`：将已完成分镜批量发布为参考卡片或加入指定收藏夹。
4. **文档同步**：更新 `src/lib/openapi.ts` 与 `docs/site/agent-api.md`。

---

## 5. 分阶段路线规划图

```mermaid
flowchart LR
  M1["M1 · 数据底座与调度引擎<br/>Schema + batch-generate + 站内 API"]
  M2["M2 · 十字分镜工作台 UI<br/>L0-L4 层级 + 手风琴槽位 + 故事板"]
  M3["M3 · Agent API 与 AI 拆解<br/>v1 批量接口 + split_story + OpenAPI"]
  M4["M4 · 库内联动与进阶能力<br/>收藏夹导入 + Webhook + 断点续跑压测"]
  M1 --> M2 --> M3 --> M4
```

| 里程碑 | 核心交付 | 验收标准 |
| --- | --- | --- |
| **M1 · 数据底座与调度引擎** | `generation_batches` / `generation_batch_items` 表与迁移；`src/lib/ai/batch-generate.ts`（有界并发、`chainPrev` 串联、配额保护、孤儿回收）；站内 `/api/ai/batches/*` | 支持创建 5 格测试批次，模拟并发执行与 `chainPrev` 前置依赖生效，断点暂停/恢复与仅重跑 `DIRTY`/`FAILED` 通过单测 |
| **M2 · 十字分镜工作台 UI** | `/workbench` 接入「单图 / 十字分镜」切换；按原型落地 L0–L4 层级、左栏手风琴槽位、右栏全局参数与 Cost Guard、故事板网格/条漫视图、SPLIT 对比、ZIP 导出与批量入库 | 桌面端 `1440px` 与 `1200px` 首屏布局不溢出；键盘 `←/→/↑/↓/Enter` 畅通；切换分镜与全局参考屏蔽可持久化并准确触发真实生图 |
| **M3 · Agent API 与 AI 拆解** | `v1/ai/generate` 异步化 + `GET /api/v1/ai/jobs/[id]`；`split_story` Assist；`/api/v1/ai/batches/*` 全套接口；`openapi.ts` 与 `agent-api.md` 更新 | 外部脚本仅凭 PAT Token 可完成「拆解故事 → 提交批次 → 轮询完成 → 发布入库」全链路 |
| **M4 · 库内联动与进阶能力** | 参考库 / 收藏夹多选导入为分镜序列；`webhookUrl` 批次完成回调；高并发/配额耗尽边界压测 | 收藏夹一键转为分镜序列并锁定公共参考；Webhook 签名与重试可靠 |
