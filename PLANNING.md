# RefBox (`refbox`) 待办规划文档

> 更新日期：2026-12-03  
> 英文代号：`refbox` ｜ 默认站点名称：**RefBox** ｜ 默认副标题：**AI 参考库与视觉生成工作台**  
> 本文件仅记录**仍依赖外部环境或待联调的后续事项**；已完成阶段与历史交付记录已迁移至 [docs/COMPLETED.md](docs/COMPLETED.md) 与 [CHANGELOG.md](CHANGELOG.md)。

---

## P0 · 运维发布与外部联调

- **网站手动接受更新与记录（VPS 已接入）**：线上 `62c5723` 已启用宿主机更新器，后台已核对首次接入记录。后续候选由管理员在网站确认后切换。启动失败回滚已在隔离环境验证，首次日常网站更新待下一候选发布。详见 [deploy/UPDATE-DESIGN.md](deploy/UPDATE-DESIGN.md)。

## P1 · 故事分镜批量生图工作台（十字布局 + API）

- **交互原型定稿与路线规划已归档**：围绕「连续漫画 / 剧情分镜」场景，完成十字交叉布局（横条分镜序列 × 竖条可展开槽位）、L0–L4 五级菜单层级与省用量策略（Cost Guard）原型验证。详见规划与路线图 [docs/COMIC-BATCH-WORKBENCH-PLAN.md](docs/COMIC-BATCH-WORKBENCH-PLAN.md) 与交互原型 [prototypes/comic-batch-workbench-prototype.html](prototypes/comic-batch-workbench-prototype.html)。
  - **M1**：`generation_batches` / `generation_batch_items` 数据底座与有界并发/`chainPrev` 调度器 + 站内 `/api/ai/batches/*`。
  - **M2**：`/workbench` 接入十字分镜模式（L0–L4 层级、手风琴槽位、故事板总览、SPLIT 对比、ZIP 下载与批量入库）。
  - **M3**：`/api/v1/ai/batches/*`、`split_story` Assist、单图异步化与 OpenAPI 文档同步。
  - **M4**：收藏夹/参考库导入联动、Webhook 回调与断点续跑压测。

## P2 · 渠道参数补充

- **Seedream 能力补充（待核对）**：待渠道明确 `seedream-v5.5` 的尺寸、数量与参考图契约后补充预设 JSON（详见 [docs/POPGO-IMAGE-MODELS.md](docs/POPGO-IMAGE-MODELS.md)）。
