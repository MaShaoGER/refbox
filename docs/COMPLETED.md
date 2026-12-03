# RefBox 已完成规划归档

> 本文件用于归档从 [PLANNING.md](../PLANNING.md) 迁出的已完成阶段与交付项；版本发布记录详见 [CHANGELOG.md](../CHANGELOG.md)。

---

## 一、分阶段实施路线（Phase 1 – Phase 6 均已完成）

| 阶段 | 范围与核心交付物 | 状态 |
| :--- | :--- | :--- |
| **Phase 1** | 工程底座与数据库全量 Schema + 初始化向导 / 登录注册 / RBAC 访客隔离 + 探索画廊 + 基础管理后台 | 已完成 |
| **Phase 2** | S3 与 WebDAV 双存储驱动 + 多源管理后台 + `/api/media/[id]` 鉴权代理与 WebP 缩略图缓存 + 目录浏览批量导入 | 已完成 |
| **Phase 3** | 生图工作台（对话/多参考图融合/改图）+ Gemini/OpenAI 兼容驱动 + 前后对比滑块 + 应用内 AI 改图/反推/润色 | 已完成 |
| **Phase 4** | 外部 Agent REST API（`/api/v1/*` + PAT + OpenAPI）+ 自动化测试 + 单容器 `Dockerfile` / `docker-compose.yml` 与部署指南 | 已完成 |
| **Phase 5** | 动态分类与两层筛选 + 瑞士工业风与 Motion 动效体系 + 拖拽分栏 + 流式 AI 润色 + 外部免费图库采集 | 已完成 |
| **Phase 6** | 权限矩阵治理 + 独立批量暂存队列（`/workbench/batch`）+ `.refbox.json` 伴生同步 + 后台任务实时进度 + 运行日志三标签 + 生成链/多候选/JSON 模型配置 + 全站动效与站点图标 | 已完成 |

---

## 二、Phase 6 收尾交付重点

- **全站视觉与交互细节**：重构工业风入场加载器 `FullScreenLoader`、完成全站文案去冗余精简、修复按钮双加载图标与长表单弹窗滚动、补充站点 `icon.svg` / `apple-icon.tsx` 并全站推广统一 Motion 精密阻尼动效。
- **批量工作流与伴生元数据**：落地 `/workbench/batch` 暂存审核队列、`/api/v1/*` 接口补齐与反代适配、`tags` 分组/同义词扩展、存储源 `.refbox.json` 补写打标与自动扫描同步。
- **后台可观测与实时进度**：统一 `background_tasks`（SSE 实时进度面板覆盖同步/补写/导入/清理/生图）与 `api_call_logs`（脱敏记录 `/api/v1/*` 调用），在后台提供「API 调用 / 后台任务 / 审计日志」三合一运行日志查询。
- **工作台生成链、多候选与模型 JSON 配置**：支持同系列 `parentJobId` 分支追踪、多候选结果入库与主图切换、`sharp` 实测尺寸记录、参数回放变更确认弹窗，以及模型配置的 JSON 上传校验/预览/导出。

---

## 三、架构优化与已落地专项

- **核心底层优化**：完成 `syncMediaVisibility` 局部查询优化、`idx_media_sha256` 索引以及孤立媒体/缩略图清理工具。
- **审计日志查询面板**：已整合至管理后台「运行日志 → 审计日志」标签页。
- **安全加固与备份维护（2026-12-03）**：
  - 登录接口接入按 IP / 账号的滑动窗口防爆破限流（`429` + `Retry-After`）与失败/限流审计日志（[rate-limit.ts](../src/lib/rate-limit.ts)）。
  - 管理后台「站点设置 → 数据备份与存储维护」上线在线 SQLite 一致性快照下载（`VACUUM INTO`）、提示词库 JSON 导出与手动触发过期会话/缓存/日志清理。
- **全文检索与日志治理（2026-12-03）**：
  - 数据库升级至 Schema v14，新增 `prompts_fts`（SQLite `FTS5` `trigram` 全文索引 + `INSERT`/`UPDATE`/`DELETE` 自动同步触发器，短词自动降级 `LIKE`）。
  - 上线 `sessions`、`pixabay_search_cache`、`ai_usage`、`api_call_logs` 与 `background_tasks` 定期清理策略（后台 24h 周期自动触发 + 管理后台手动执行）。
- **工作台与历史体验补齐（2026-12-03）**：
  - 工作台支持本地工程上下文留存（提示词、多参考槽位、模型参数、当前系列与 AI 对话上下文），点击「历史生成」卡片或从历史页跳转可完整复原当时状态。
  - 生图历史页（`/workbench/history`）对齐探索画廊的卡片点击飞行过渡（`ReferenceCoverFlight`）、背景微缩、落地反馈与单轮大图灯箱。
  - 个人收藏夹 / 灵感合集闭环上线：提供 `/api/collections/*` 接口、详情页「收藏」选择器与 `/collections` 合集管理页面。
