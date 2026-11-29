# RefBox (`refbox`)

**RefBox** 是一个面向 AI 视觉创作的结构化参考库与图像生成工作台。支持人像、姿势、服装、场景与完整中英双语提示词管理，内置 S3 / WebDAV 多存储源、三槽位融合生图工作台，以及面向外部 AI Agent 的标准化 REST API（PAT + OpenAPI 3.1）。

---

## 核心特性

### 1. 结构化参考库与权限体系（Phase 1）
- **分类管理**：支持 `POSE（姿势）` / `OUTFIT（服装）` / `SUBJECT（人物）` / `SCENE（场景）` / `FULL（完整提示词）` 分类、标签检索与中英双语提示词管理。
- **三层可见性（Visibility）**：`PUBLIC`（访客免登录浏览）、`AUTH_ONLY`（仅登录用户可见）、`PRIVATE`（仅创建者与管理员可见）。
- **注册与初始化**：首次访问自动进入初始化向导；管理员可在后台随时切换 `OPEN` / `INVITE_ONLY` / `ADMIN_ONLY` 注册模式，并管理用户配额与审计日志。

### 2. S3 与 WebDAV 多存储源管理（Phase 2）
- **多源挂载**：并行配置多个 S3 兼容对象存储（R2 / AWS S3 / MinIO / OSS）与 WebDAV（NAS / Alist / Nextcloud），密钥经 `AES-256-GCM` 加密落库。
- **目录浏览与批量导入**：后台内置远程目录浏览器，支持递归扫描、跳过已导入资源，并可联动 AI 自动反推提示词与标签。
- **鉴权媒体代理**：`/api/media/[id]` 统一校验权限与路径安全，使用 `sharp` 自动生成并缓存本地 WebP 缩略图。

### 3. AI 生图渠道与三槽位工作台（Phase 3）
- **双协议驱动**：支持 **Google Gemini / Imagen** 与 **OpenAI / OpenAI 兼容中转站**（自定义 Base URL 与模型清单），支持全局默认渠道与用户个人专属渠道。
- **三槽位组合生图**：支持从参考库选取或本地上传「人物 + 姿势 + 服装」进行融合生图、纯文生图与原图二次编辑。
- **对比与 AI 辅助**：生成前后 Before/After 对比滑块、历史记录回溯、提示词润色/中英互译/参考图反推打标，以及一键回填参数收录入库。

### 4. 外部 AI Agent 开放 API（Phase 4）
- **Personal Access Token (PAT)**：用户在个人中心签发 `rfb_` 开头令牌，支持细粒度作用域（`prompts:read`、`prompts:write`、`ai:generate`、`storage:import`）、有效期控制与一键吊销。
- **标准化 REST 接口**：提供 `/api/v1/*` 系列端点与 `/api/openapi.json`（OpenAPI 3.1.0 规范），便于外部 AI Agent 或脚本直接读写参考库、触发导入或发起生图。

---

## 技术栈

- **全栈框架**：Next.js 15（App Router + TypeScript，`standalone` 输出）
- **UI 组件**：Tailwind CSS v4 + Radix UI + Lucide Icons + Sonner
- **数据库**：SQLite（`better-sqlite3` WAL 模式）+ Drizzle ORM
- **安全与图像**：Node `crypto`（`AES-256-GCM` + `scrypt`）+ `sharp`（WebP 缩略图）

---

## 本地开发

```bash
# 1. 安装依赖
pnpm install

# 2. 启动开发服务器（默认数据目录为 ./data）
pnpm dev

# 3. 类型检查、自动化测试与生产构建
pnpm typecheck
pnpm test
pnpm build
```

首次启动后访问 `http://localhost:3000` 即可进入初始化向导创建管理员账号。

---

## Docker / VPS 一键部署

RefBox 采用单容器 + 本地 `./data` 目录持久化（SQLite 数据库、上传原图、WebP 缩略图与主密钥 `.secret` 均在 `./data` 中），1C1G/1C2G 轻量 VPS 即可稳定运行。

```bash
# 1. 配置随机主密钥（推荐显式固定，便于跨容器迁移密钥解密）
export REFBOX_SECRET_KEY=$(openssl rand -hex 32)

# 2. 构建并后台启动
docker compose up -d --build

# 3. 查看健康状态与日志
docker compose ps
docker compose logs -f refbox
```

### 环境变量说明

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `REFBOX_DATA_DIR` | `./data`（容器内 `/app/data`） | 数据持久化根目录 |
| `REFBOX_DB_PATH` | `<REFBOX_DATA_DIR>/refbox.db` | SQLite 数据库文件路径 |
| `REFBOX_SECRET_KEY` | 自动生成于 `<DATA_DIR>/.secret` | 渠道密钥与配置加密主密钥 |
| `REFBOX_COOKIE_SECURE` | 自动识别 HTTPS | 反向代理 HTTPS 部署时可设为 `true` |
| `REFBOX_PORT` | `3000` | `docker-compose.yml` 宿主机映射端口 |

---

## 外部 Agent API 快速上手

1. 登录 RefBox 后进入 **个人中心（`/profile`）**，在 **外部 AI Agent 访问令牌（PAT）** 区域生成令牌并勾选所需作用域。
2. 查看完整接口描述文件：`GET /api/openapi.json`。
3. 使用 Bearer Token 调用 `/api/v1/*`：

```bash
# 查询当前 Token 身份与每日配额
curl -H "Authorization: Bearer rfb_your_token_here" \
  http://localhost:3000/api/v1/me

# 搜索参考卡片
curl -H "Authorization: Bearer rfb_your_token_here" \
  "http://localhost:3000/api/v1/prompts?q=portrait&category=POSE&pageSize=10"

# 新建一条提示词卡片
curl -X POST http://localhost:3000/api/v1/prompts \
  -H "Authorization: Bearer rfb_your_token_here" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "逆光侧脸人像",
    "category": "POSE",
    "promptZh": "黄金时刻逆光，浅景深胶片人像",
    "promptEn": "golden hour backlit portrait, shallow depth of field, 35mm film",
    "tags": ["逆光", "人像"]
  }'
```

### 可用 API 端点一览

| 方法与路径 | 所需作用域 | 说明 |
| :--- | :--- | :--- |
| `GET /api/openapi.json` | 公开 | 返回 OpenAPI 3.1.0 规范 JSON |
| `GET /api/v1/me` | 任意有效 PAT | 查询所属用户、Token 信息与每日生图配额 |
| `GET /api/v1/prompts` | `prompts:read` | 分页检索可见范围内的参考卡片 |
| `POST /api/v1/prompts` | `prompts:write` | 创建提示词参考卡片（标记为 `API` 来源） |
| `GET /api/v1/prompts/:id` | `prompts:read` | 获取单张参考卡片详情 |
| `PATCH /api/v1/prompts/:id` | `prompts:write` | 更新参考卡片内容与标签 |
| `DELETE /api/v1/prompts/:id` | `prompts:write` | 删除参考卡片 |
| `GET /api/v1/tags` | `prompts:read` | 获取可见标签目录及统计 |
| `POST /api/v1/ai/generate` | `ai:generate` | 发起组合生图 / 文生图 / 改图任务 |
| `GET /api/v1/ai/jobs` | `ai:generate` | 分页查询生图历史任务 |
| `POST /api/v1/ai/assist` | `ai:generate` | 执行润色（`enhance`）、互译（`translate`）或反推（`caption`） |
| `POST /api/v1/storage/import` | `storage:import`（仅管理员） | 触发指定存储源路径批量扫描导入 |
