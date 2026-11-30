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
      { name: "Tags", description: "标签目录查询" },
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
          summary: "AI 提示词润色、翻译或参考图反推（需要 ai:generate）",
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
            "429": { description: "超出每日共享 AI 配额或并发上限" },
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
