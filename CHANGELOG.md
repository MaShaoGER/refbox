# 更新日志（Changelog）

本项目按 Phase 阶段化演进并记录版本历史。

## [v1.0.0] - 2026-12-01

### 新增与改进

- 更新探索画廊界面，支持可调列宽、快速标签、多标签筛选与 NSFW 内容开关。
- 扩展素材工作台、独立生图历史、流式 AI 辅助和外部素材采集。
- 改进参考详情的键盘焦点、图片与提示词同步切换、拖拽关闭和封面回飞。减少飞行期间的布局计算和无关卡片的重渲染。

## [v0.4.0] - 2026-11-29 (Phase 4)
### 新增
- **Personal Access Token (PAT) 体系**：新增 `src/lib/pat.ts` 与 `/api/auth/tokens` 管理接口，支持 `prompts:read`、`prompts:write`、`ai:generate`、`storage:import` 作用域、有效期配置与吊销审计。
- **外部 AI Agent REST API (`/api/v1/*`)**：新增 `/api/v1/me`、`/api/v1/prompts`、`POST/GET/PATCH/DELETE /api/v1/prompts/[id]`、`/api/v1/tags`、`/api/v1/ai/generate`、`/api/v1/ai/jobs`、`/api/v1/ai/assist` 与 `/api/v1/storage/import`。
- **OpenAPI 3.1.0 规范**：新增 `src/lib/openapi.ts` 与 `GET /api/openapi.json`。
- **个人中心与后台路线同步**：在 `/profile` 新增 PAT 令牌管理面板，在 `/admin` 路线预览面板将 Phase 4 更新为已完成。
- **容器化部署与测试**：新增 `.dockerignore`、`Dockerfile`、`docker-compose.yml`、`scripts/test-phase4.ts`（`pnpm test`）、`README.md` 与 `CHANGELOG.md`。

## [v0.3.0] - 2026-11-29 (Phase 3)
### 新增
- **AI 生图工作台 (`/workbench`)**：支持「人物 + 姿势 + 服装」三槽位参考融合生图、纯文生图与原图二次编辑，内置 Before/After 对比滑块与历史回溯。
- **AI 渠道管理**：接入 Google Gemini / Imagen 与 OpenAI 兼容协议驱动，支持管理后台全局渠道与个人中心专属渠道配置、连通性测试及每日配额控制。
- **应用内 AI 辅助**：提供提示词润色、中英互译、参考图反推打标与生成参数一键回填收录入库。

## [v0.2.0] - 2026-11-29 (Phase 2)
### 新增
- **S3 与 WebDAV 多存储源**：支持 Cloudflare R2 / AWS S3 / MinIO / 阿里云 OSS 与 WebDAV 存储驱动，支持连通性测试、默认上传源切换与凭证加密落库。
- **WebDAV / 存储目录浏览器与批量导入**：后台可视化浏览远程目录，支持递归扫描批量导入提示词库与可选 AI 自动打标。
- **鉴权媒体代理与缩略图缓存**：升级 `/api/media/[id]` 权限校验与防路径穿越，并使用 `sharp` 自动生成缓存本地 WebP 缩略图。

## [v0.1.0] - 2026-11-29 (Phase 1)
### 新增
- **工程底座与全量数据库 Schema**：Next.js 15 + SQLite (`better-sqlite3` WAL) + Drizzle ORM。
- **账号与权限体系**：首次初始化向导（`/setup`）、登录注册（支持开放/邀请码/仅管理员三种模式）、三层资源可见性隔离与管理后台。
- **探索画廊**：Posewear 风格瀑布流参考库展示、多维筛选与参考卡片编辑详情弹窗。
