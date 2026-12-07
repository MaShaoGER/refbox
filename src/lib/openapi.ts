export function resolvePublicOrigin(request: Request): string {
  const configured = process.env.REFBOX_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (configured) {
    return configured;
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host =
    forwardedHost || request.headers.get("host")?.split(",")[0]?.trim();

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    ?.toLowerCase();

  if (host) {
    const proto =
      forwardedProto === "http" || forwardedProto === "https"
        ? forwardedProto
        : new URL(request.url).protocol.replace(/:$/, "") || "https";
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}

export function buildOpenApiSpec(serverUrl: string) {
  return {
    openapi: "3.1.0",
    info: {
      title: "RefBox Agent API",
      version: "1.0.0",
      description:
        "RefBox 外部 AI Agent 标准化 REST 接口。使用个人中心签发的 Personal Access Token (PAT) 通过 Authorization: Bearer <token> 鉴权。",
    },
    servers: [{ url: serverUrl }],
    security: [{ bearerAuth: [] }],
    tags: [
      { name: "Identity", description: "当前 Token 身份与配额查询" },
      { name: "Prompts", description: "提示词与参考卡片读写" },
      { name: "Media", description: "媒体上传与鉴权读取" },
      { name: "Batch", description: "批量暂存审核队列" },
      { name: "Tags", description: "标签与分类目录查询" },
      { name: "AI", description: "AI 生图任务与提示词辅助" },
      { name: "Storage", description: "S3 / WebDAV 批量导入（管理员）" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "PAT",
          description: "在个人中心生成的 rfb_ 开头 Personal Access Token",
        },
      },
      schemas: {
        ErrorResponse: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string" },
            code: { type: "string" },
            details: {},
          },
        },
        PromptCategory: {
          type: "string",
          enum: ["POSE", "OUTFIT", "SUBJECT", "EXPRESSION", "HAIR", "SCENE", "FULL"],
        },
        Visibility: {
          type: "string",
          enum: ["PUBLIC", "AUTH_ONLY", "PRIVATE"],
        },
        CreatePromptBody: {
          type: "object",
          required: ["title"],
          properties: {
            title: { type: "string", maxLength: 120 },
            category: { $ref: "#/components/schemas/PromptCategory" },
            visibility: { $ref: "#/components/schemas/Visibility" },
            promptZh: { type: "string" },
            promptEn: { type: "string" },
            negativePrompt: { type: "string" },
            notes: { type: "string" },
            modelHint: { type: ["string", "null"] },
            aspectRatio: { type: ["string", "null"] },
            coverMediaId: { type: ["string", "null"] },
            extraMediaIds: { type: "array", items: { type: "string" } },
            tags: { type: "array", items: { type: "string" } },
            isFeatured: { type: "boolean" },
            isNsfw: { type: "boolean" },
          },
        },
        UpdatePromptBody: {
          type: "object",
          properties: {
            title: { type: "string", maxLength: 120 },
            category: { $ref: "#/components/schemas/PromptCategory" },
            visibility: { $ref: "#/components/schemas/Visibility" },
            promptZh: { type: "string" },
            promptEn: { type: "string" },
            negativePrompt: { type: "string" },
            notes: { type: "string" },
            modelHint: { type: ["string", "null"] },
            aspectRatio: { type: ["string", "null"] },
            coverMediaId: { type: ["string", "null"] },
            extraMediaIds: { type: "array", items: { type: "string" } },
            tags: { type: "array", items: { type: "string" } },
            isFeatured: { type: "boolean" },
            isNsfw: { type: "boolean" },
          },
        },
        BatchItemInput: {
          type: "object",
          required: ["mediaId"],
          properties: {
            mediaId: { type: "string" },
            filename: { type: "string" },
            relativePath: { type: ["string", "null"] },
            batchId: { type: "string" },
            batchName: { type: "string" },
            category: { type: "string" },
            visibility: { $ref: "#/components/schemas/Visibility" },
            title: { type: "string" },
            promptZh: { type: "string" },
            promptEn: { type: "string" },
            negativePrompt: { type: "string" },
            notes: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            isNsfw: { type: "boolean" },
            extractMode: { type: "string", enum: ["FULL", "PERSON", "OBJECT"] },
            skipDuplicate: { type: "boolean", default: true },
          },
        },
        GenerateImageBody: {
          type: "object",
          required: ["prompt"],
          properties: {
            providerId: { type: "string" },
            modelId: { type: "string" },
            mode: { type: "string", enum: ["COMPOSE", "TEXT2IMG", "EDIT"] },
            prompt: { type: "string" },
            negativePrompt: { type: "string" },
            aspectRatio: { type: ["string", "null"] },
            imageSettings: {
              type: "object",
              description: "仅用于已配置生图参数的渠道模型，可用选项随模型变化",
              additionalProperties: false,
              properties: {
                resolution: { type: "string", maxLength: 24 },
                quality: { type: "string", maxLength: 32 },
              },
            },
            subjectMediaId: { type: ["string", "null"] },
            poseMediaId: { type: ["string", "null"] },
            outfitMediaId: { type: ["string", "null"] },
            sourceMediaId: { type: ["string", "null"] },
          },
        },
        AiAssistBody: {
          type: "object",
          required: ["action"],
          properties: {
            action: { type: "string", enum: ["enhance", "translate", "caption", "prepare"] },
            providerId: { type: "string" },
            modelId: { type: "string" },
            prompt: { type: "string" },
            promptZh: { type: "string" },
            promptEn: { type: "string" },
            category: { $ref: "#/components/schemas/PromptCategory" },
            mediaId: { type: "string" },
            batchWorkbench: {
              type: "object",
              description: "分镜批量工作台上下文，用于润色单格、跨格批量改写或拆解故事分镜（返回 result.batchSuggestion）",
              required: ["batchId", "messages"],
              properties: {
                batchId: { type: "string" },
                scope: { type: "string", enum: ["panel", "batch"] },
                activeItemId: { type: "string" },
                inspectItemId: { type: "string" },
                messages: {
                  type: "array",
                  maxItems: 8,
                  items: {
                    type: "object",
                    required: ["role", "text"],
                    properties: {
                      role: { type: "string", enum: ["user", "assistant"] },
                      text: { type: "string" },
                    },
                  },
                },
              },
            },
          },
        },
        CreateGenerationBatchBody: {
          type: "object",
          properties: {
            title: { type: "string", maxLength: 200 },
            source: { type: "string", enum: ["UI_CROSS", "UI_LIST", "API"] },
            globalStylePrompt: { type: "string" },
            globalBubbleStyle: { type: "string" },
            globalRefs: { type: "array", items: { type: "object" } },
            providerId: { type: ["string", "null"] },
            modelId: { type: ["string", "null"] },
            aspectRatio: { type: ["string", "null"] },
            resolution: { type: ["string", "null"] },
            concurrency: { type: "integer", minimum: 1, maximum: 4 },
            costOptions: {
              type: "object",
              properties: {
                onlyDirty: { type: "boolean" },
                pilotFirst: { type: "boolean" },
                reuseSeed: { type: "boolean" },
                seed: { type: ["integer", "null"] },
                n: { type: "integer", minimum: 1, maximum: 4 },
              },
            },
            idempotencyKey: { type: "string", maxLength: 160 },
            webhookUrl: { type: ["string", "null"], maxLength: 1000 },
            items: {
              type: "array",
              maxItems: 100,
              items: {
                type: "object",
                properties: {
                  code: { type: "string" },
                  title: { type: "string" },
                  shotSize: { type: "string" },
                  cameraAngle: { type: "string" },
                  prompt: { type: "string" },
                  negativePrompt: { type: "string" },
                  dialogue: { type: "string" },
                  bubbleStyle: { type: "string" },
                  chainPrev: { type: "boolean" },
                  mutedGlobalRefIds: { type: "array", items: { type: "string" } },
                  panelRefs: { type: "array", items: { type: "object" } },
                },
              },
            },
            autoRun: { type: "boolean" },
          },
        },
        BatchActionBody: {
          type: "object",
          required: ["action"],
          properties: {
            action: {
              type: "string",
              enum: ["run", "pause", "resume", "cancel", "retry_failed", "run_item"],
            },
            itemId: { type: "string" },
            pilotFirst: { type: "boolean" },
            onlyDirty: { type: "boolean" },
          },
        },
        StorageImportBody: {
          type: "object",
          required: ["storageSourceId", "paths"],
          properties: {
            storageSourceId: { type: "string" },
            paths: { type: "array", items: { type: "string" } },
            recursive: { type: "boolean", default: true },
            category: { $ref: "#/components/schemas/PromptCategory" },
            visibility: { $ref: "#/components/schemas/Visibility" },
            tags: { type: "array", items: { type: "string" } },
            skipExisting: { type: "boolean", default: true },
            generateThumbs: { type: "boolean", default: true },
            autoCaption: { type: "boolean", default: false },
            maxFiles: { type: "integer", minimum: 1, maximum: 200 },
          },
        },
      },
    },
    paths: {
      "/api/v1/me": {
        get: {
          tags: ["Identity"],
          summary: "获取当前 Token 所属用户信息、权限与配额",
          responses: {
            "200": { description: "用户信息、Token 元数据与每日共享 AI 配额" },
            "401": { description: "未授权或 Token 无效" },
          },
        },
      },
      "/api/v1/prompts": {
        get: {
          tags: ["Prompts"],
          summary: "查询提示词参考卡片列表（需要 prompts:read）",
          parameters: [
            { name: "q", in: "query", schema: { type: "string" } },
            {
              name: "category",
              in: "query",
              schema: {
                type: "string",
                enum: ["ALL", "POSE", "OUTFIT", "SUBJECT", "EXPRESSION", "HAIR", "SCENE", "FULL"],
              },
            },
            { name: "tag", in: "query", schema: { type: "string" } },
            {
              name: "tags",
              in: "query",
              description: "逗号分隔的标签名或标识，素材需同时匹配所有标签。",
              schema: { type: "string" },
            },
            {
              name: "visibility",
              in: "query",
              schema: { $ref: "#/components/schemas/Visibility" },
            },
            { name: "mine", in: "query", schema: { type: "boolean" } },
            { name: "includeNsfw", in: "query", schema: { type: "string", enum: ["0", "1"] } },
            { name: "nsfwOnly", in: "query", schema: { type: "string", enum: ["0", "1"] } },
            {
              name: "sort",
              in: "query",
              schema: {
                type: "string",
                enum: ["latest", "popular", "featured", "oldest"],
              },
            },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            {
              name: "pageSize",
              in: "query",
              schema: { type: "integer", default: 24 },
            },
          ],
          responses: {
            "200": { description: "分页参考卡片列表" },
            "401": { description: "未授权" },
            "403": { description: "缺少 prompts:read 作用域" },
          },
        },
        post: {
          tags: ["Prompts"],
          summary: "新建提示词参考卡片（需要 prompts:write）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreatePromptBody" },
              },
            },
          },
          responses: {
            "201": { description: "创建成功" },
            "400": { description: "请求参数校验失败" },
            "403": { description: "缺少 prompts:write 作用域" },
          },
        },
      },
      "/api/v1/prompts/{id}": {
        get: {
          tags: ["Prompts"],
          summary: "获取单张参考卡片详情（需要 prompts:read）",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { description: "参考卡片详情" },
            "403": { description: "无权查看或缺少作用域" },
            "404": { description: "卡片不存在" },
          },
        },
        patch: {
          tags: ["Prompts"],
          summary: "更新参考卡片（需要 prompts:write）",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UpdatePromptBody" },
              },
            },
          },
          responses: {
            "200": { description: "更新成功" },
            "403": { description: "无权编辑或缺少作用域" },
            "404": { description: "卡片不存在" },
          },
        },
        delete: {
          tags: ["Prompts"],
          summary: "删除参考卡片（需要 prompts:write）",
          parameters: [
            {
              name: "id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { description: "删除成功" },
            "403": { description: "无权删除或缺少作用域" },
            "404": { description: "卡片不存在" },
          },
        },
      },
      "/api/v1/tags": {
        get: {
          tags: ["Tags"],
          summary: "获取可见范围内的标签统计列表（需要 prompts:read）",
          parameters: [
            {
              name: "category",
              in: "query",
              schema: { $ref: "#/components/schemas/PromptCategory" },
            },
          ],
          responses: {
            "200": { description: "标签列表" },
          },
        },
      },
      "/api/v1/ai/generate": {
        post: {
          tags: ["AI"],
          summary: "发起 AI 图像生成任务（需要 ai:generate）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/GenerateImageBody" },
              },
            },
          },
          responses: {
            "201": { description: "生图任务完成并返回结果" },
            "400": { description: "参数错误" },
            "403": { description: "缺少 ai:generate 作用域" },
            "429": { description: "超出每日共享 AI 配额" },
          },
        },
      },
      "/api/v1/ai/jobs": {
        get: {
          tags: ["AI"],
          summary: "查询当前用户的 AI 生图历史记录（需要 ai:generate）",
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            {
              name: "pageSize",
              in: "query",
              schema: { type: "integer", default: 16 },
            },
            {
              name: "mode",
              in: "query",
              schema: { type: "string", enum: ["COMPOSE", "TEXT2IMG", "EDIT"] },
            },
          ],
          responses: {
            "200": { description: "分页生图任务列表" },
          },
        },
      },
      "/api/v1/ai/assist": {
        post: {
          tags: ["AI"],
          summary: "AI 提示词润色、翻译或参考图反推（需要 ai:assist）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AiAssistBody" },
              },
            },
          },
          responses: {
            "200": { description: "AI 辅助结果" },
            "403": { description: "缺少 ai:assist 作用域或对应权限" },
            "429": { description: "超出每日共享 AI 配额或并发上限" },
          },
        },
      },
      "/api/v1/ai/batches": {
        get: {
          tags: ["AI"],
          summary: "分页查询当前用户的分镜批量生图批次（需要 ai:generate）",
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "pageSize", in: "query", schema: { type: "integer", default: 20 } },
            {
              name: "status",
              in: "query",
              schema: {
                type: "string",
                enum: ["DRAFT", "RUNNING", "PAUSED", "SUCCEEDED", "PARTIAL_FAILED", "CANCELLED"],
              },
            },
          ],
          responses: {
            "200": { description: "分镜批次分页列表" },
          },
        },
        post: {
          tags: ["AI"],
          summary: "创建分镜批量生图批次，可选 autoRun 立即执行（需要 ai:generate）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateGenerationBatchBody" },
              },
            },
          },
          responses: {
            "201": { description: "批次已创建" },
            "202": { description: "批次已创建并异步启动执行" },
            "403": { description: "缺少 ai:generate 作用域或生图权限" },
          },
        },
      },
      "/api/v1/ai/batches/{id}": {
        get: {
          tags: ["AI"],
          summary: "获取分镜批次详情、进度与各格出图结果（需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "分镜批次详情" },
            "404": { description: "批次不存在" },
          },
        },
        patch: {
          tags: ["AI"],
          summary: "更新分镜批次全局配置（需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "更新后的批次详情" },
          },
        },
        delete: {
          tags: ["AI"],
          summary: "删除分镜批次（需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "删除成功" },
          },
        },
      },
      "/api/v1/ai/batches/{id}/actions": {
        post: {
          tags: ["AI"],
          summary: "执行批次控制动作（run / pause / resume / cancel / retry_failed / run_item，需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/BatchActionBody" },
              },
            },
          },
          responses: {
            "200": { description: "控制动作已生效" },
            "202": { description: "批次已异步启动执行" },
          },
        },
      },
      "/api/v1/ai/batches/{id}/items": {
        post: {
          tags: ["AI"],
          summary: "向分镜批次追加或插入单格（需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "201": { description: "添加成功并返回最新批次详情" },
          },
        },
        put: {
          tags: ["AI"],
          summary: "重排分镜批次内各格顺序（需要 ai:generate）",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "重排成功并返回最新批次详情" },
          },
        },
      },
      "/api/v1/ai/batches/{id}/items/{itemId}": {
        patch: {
          tags: ["AI"],
          summary: "修改分镜批次内指定格的参数或提示词（需要 ai:generate）",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "itemId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "更新后的批次详情" },
          },
        },
        delete: {
          tags: ["AI"],
          summary: "删除分镜批次内指定格（需要 ai:generate）",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "itemId", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "删除后的批次详情" },
          },
        },
      },
      "/api/v1/categories": {
        get: {
          tags: ["Tags"],
          summary: "获取动态分类、热门标签与快捷标签目录（需要 prompts:read）",
          responses: {
            "200": { description: "分类与标签目录" },
          },
        },
      },
      "/api/v1/media/upload": {
        post: {
          tags: ["Media"],
          summary: "上传单张图片并返回 mediaId（需要 media:write，支持 SHA-256 去重）",
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  required: ["file"],
                  properties: {
                    file: { type: "string", format: "binary" },
                    visibility: { $ref: "#/components/schemas/Visibility" },
                    deduplicate: { type: "boolean", default: true },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "命中去重返回已有媒体资源" },
            "201": { description: "上传成功" },
          },
        },
      },
      "/api/media/{id}": {
        get: {
          tags: ["Media"],
          summary: "读取原图或缩略图（支持 Cookie 会话或 Bearer PAT media:read）",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            {
              name: "variant",
              in: "query",
              schema: { type: "string", enum: ["original", "thumb"], default: "original" },
            },
          ],
          responses: {
            "200": { description: "图片二进制流" },
            "401": { description: "未授权" },
            "403": { description: "无权访问或缺少 media:read 作用域" },
          },
        },
      },
      "/api/v1/batch/items": {
        get: {
          tags: ["Batch"],
          summary: "查询当前用户的暂存审核队列（需要 batch:write）",
          parameters: [
            {
              name: "status",
              in: "query",
              schema: {
                type: "string",
                enum: ["ALL", "PENDING", "GENERATING", "READY", "FAILED", "PUBLISHED"],
              },
            },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "pageSize", in: "query", schema: { type: "integer", default: 60 } },
          ],
          responses: {
            "200": { description: "暂存队列条目列表" },
          },
        },
        post: {
          tags: ["Batch"],
          summary: "推送单条或小批次（<=20）图片/草稿至暂存审核队列（需要 batch:write）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { $ref: "#/components/schemas/BatchItemInput" },
                    {
                      type: "object",
                      required: ["items"],
                      properties: {
                        items: {
                          type: "array",
                          maxItems: 20,
                          items: { $ref: "#/components/schemas/BatchItemInput" },
                        },
                      },
                    },
                  ],
                },
              },
            },
          },
          responses: {
            "201": { description: "写入暂存队列成功" },
            "403": { description: "缺少 batch:write 作用域" },
          },
        },
      },
      "/api/v1/storage/import": {
        post: {
          tags: ["Storage"],
          summary: "触发 S3 / WebDAV 批量扫描导入（仅管理员 + storage:import）",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/StorageImportBody" },
              },
            },
          },
          responses: {
            "200": { description: "导入汇总结果" },
            "403": { description: "仅管理员或缺少 storage:import 作用域" },
            "404": { description: "存储源不存在" },
          },
        },
      },
    },
  };
}
