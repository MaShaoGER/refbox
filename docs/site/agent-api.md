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

[打开 API 参考](./api.html ':ignore') · [下载 OpenAPI JSON](https://refbox.mashao.top/api/openapi.json)
