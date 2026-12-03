# RefBox (`refbox`)

**RefBox** 是一个面向 AI 视觉创作的结构化参考库与图像生成工作台。支持人像、姿势、服装、场景与完整中英双语提示词管理，内置 S3 / WebDAV 多存储源、三槽位融合生图工作台，以及面向外部 AI Agent 的标准化 REST API（PAT + OpenAPI 3.1）。

[使用文档](https://refbox-docs.mashao.top/) · [API 参考](https://refbox-docs.mashao.top/api.html)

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

如果本机代理的 Fake-IP 导致 AI 渠道解析到 `198.18.0.0/15`，可在 `.env.development.local` 中设置 `REFBOX_AI_DEV_DOH=true` 后重启开发服务。RefBox 会通过 Cloudflare DNS over HTTPS 查询真实地址，并校验连接目标为公网地址。此设置仅在开发模式生效。

---

## Docker / VPS 部署

容器以 UID/GID `1000:1000` 运行，宿主机只在 `127.0.0.1:3000` 开放应用端口。公网入口使用 [Nginx 配置模板](deploy/nginx.conf.example)。

### 首次部署

1. **在 VPS 创建数据目录并设置属主。** 旧实例升级前先停服并备份；已有数据仍使用原主密钥。以下命令适用于 VPS 上专用的 RefBox 项目目录。

   ```bash
   mkdir -p ./data
   sudo chown -R 1000:1000 ./data
   sudo chmod 700 ./data
   ```

2. **空库首次启动前创建 `.env`。** 如果文件已存在，在原文件中补齐配置，保留原主密钥。新实例可用以下命令一次性生成初始化令牌。

   ```bash
   (umask 077; set -C; printf 'REFBOX_SETUP_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env)
   docker compose up -d --build
   docker compose ps
   ```

3. **在本机通过 SSH 隧道初始化。** 执行 `ssh -L 3000:127.0.0.1:3000 -N 用户名@VPS`，访问 `http://localhost:3000/setup`，填写 `.env` 中的初始化令牌和至少 12 位的管理员密码。初始化后可从 `.env` 移除令牌并重新执行 `docker compose up -d`。
4. **配置域名、证书和 Nginx。** 按模板替换域名、证书路径和端口，执行 `sudo nginx -t` 通过后加载配置。模板配置了 HTTPS、登录和注册限流、上传请求体上限，并在公网封锁初始化接口。防火墙只需对公网开放应用入口 `80/443`，保留你现有的 SSH 管理规则。

| 变量名 | 默认值 | 用途 |
| :--- | :--- | :--- |
| `REFBOX_SETUP_TOKEN` | 空 | 生产环境首次初始化必须填写，至少 32 字符 |
| `REFBOX_SECRET_KEY` | 自动生成于挂载目录 `./data/.secret` | 配置加密主密钥。已设环境变量的实例继续使用同一值 |
| `REFBOX_COOKIE_SECURE` | `true` | 公网部署保持开启 |
| `REFBOX_PORT` | `3000` | 宿主机回环端口；修改后同步更新隧道和 Nginx |
| `REFBOX_AI_ALLOWED_ORIGINS` | 空 | 追加允许的 HTTPS Origin，逗号分隔，如 `https://ai.example.net`。默认允许 OpenAI 和 Google 官方地址 |
| `REFBOX_AI_DAILY_LIMIT` | `100` | 全站共享 AI 每日发起次数上限，使用正整数 |
| `REFBOX_PIXABAY_API_KEY` | 空 | 管理后台 Pixabay 照片搜索使用的服务端密钥 |

### Pixabay 搜索

登录 [Pixabay API 文档](https://pixabay.com/api/docs/) 查看自己的 Key。在 **管理后台 → 外部素材采集 → Pixabay** 保存或更换 Key，RefBox 将加密保存并立即使用。已有的 `REFBOX_PIXABAY_API_KEY` 环境变量可作为默认值，面板保存的 Key 优先。

管理员在 **外部素材采集 → Pixabay** 搜索照片、查看缩略图并跳转原页。搜索结果在服务端缓存 24 小时。

### 升级与备份

- 已保存的站点设置保持原值。自用时在管理后台核对游客浏览、注册方式和默认可见性。新站点默认关闭游客浏览、管理员开通账号、新内容私有。
- 共享 AI 的生图、辅助、自动打标按发起次数共用每日配额，`0` 表示使用默认值 **20 次/日**。日界线按容器时区计算，默认 UTC。个人渠道使用个人密钥，同样受出站策略和并发限制。
- 在升级前停服，备份整个 `./data`（包含 SQLite、原图、缩略图和自动生成的主密钥），再启动服务。使用环境变量主密钥或远端存储时，一并备份原密钥和远端原图。备份存到 VPS 之外，在独立数据目录做一次恢复验证。需要在线备份时，使用 SQLite 的一致性快照，并同步备份图片。
- 公网 VPS 上建议监控数据盘余量，在 AI 提供商账号设置支出上限。当前生图和导入会等待响应，批量导入建议分批操作。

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
| `GET /api/v1/me` | 任意有效 PAT | 查询所属用户、Token 信息与每日共享 AI 配额 |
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
