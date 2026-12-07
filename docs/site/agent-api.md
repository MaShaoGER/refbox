# Agent API 快速入门

## 创建访问令牌

登录后打开[个人中心](https://refbox.mashao.top/profile)，在 **外部 AI Agent 访问令牌（PAT）** 区域创建令牌。只读取卡片时，选择 `prompts:read` 即可。把令牌保存到脚本的环境变量或密钥管理器。

## 查询当前身份

把访问令牌配置为环境变量 `REFBOX_TOKEN`，然后运行：

```bash
curl -H "Authorization: Bearer ${REFBOX_TOKEN}" \
  https://refbox.mashao.top/api/v1/me
```

有效令牌会返回所属用户、令牌相关信息和配额。收到 `401` 时，检查 Bearer 请求头和令牌有效期。收到 `403` 时，检查令牌允许的作用域。

## 查询参考卡片

```bash
curl -G -H "Authorization: Bearer ${REFBOX_TOKEN}" \
  --data-urlencode "q=逆光" \
  --data-urlencode "pageSize=10" \
  https://refbox.mashao.top/api/v1/prompts
```

## 批量生图（分镜批次）

确保令牌包含 `ai:generate` 作用域后，可通过 `/api/v1/ai/batches` 创建并启动多格批量生图任务（支持 `concurrency`、`chainPrev` 与 `autoRun`）：

```bash
curl -X POST -H "Authorization: Bearer ${REFBOX_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "雨夜便利店 3 格测试",
    "aspectRatio": "16:9",
    "concurrency": 2,
    "autoRun": true,
    "items": [
      { "title": "进门", "prompt": "Wide shot of a rainy Tokyo convenience store at night" },
      { "title": "回眸", "prompt": "Medium shot, the same woman looking through glass", "chainPrev": true },
      { "title": "伞架", "prompt": "Close-up of the last clear umbrella in the stand" }
    ]
  }' \
  https://refbox.mashao.top/api/v1/ai/batches
```

轮询批次进度与每格生成结果（`outputMediaId`、`outputMedia`）：

```bash
curl -H "Authorization: Bearer ${REFBOX_TOKEN}" \
  https://refbox.mashao.top/api/v1/ai/batches/{batchId}
```

[打开 API 参考](./api.html ':ignore') · [下载 OpenAPI JSON](https://refbox.mashao.top/api/openapi.json)
