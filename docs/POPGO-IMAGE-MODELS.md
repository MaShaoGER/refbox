# PopGo 渠道生图模型参数参考

> 更新日期：2026-12-03  
> 关联代码：[image-model-profiles.ts](../src/lib/ai/image-model-profiles.ts) · [image-model-profile-schema.ts](../src/lib/ai/image-model-profile-schema.ts)

本表记录 RefBox 内置接入的 PopGo 渠道（`https://api.popgo.site`）6 个生图模型的分辨率、画幅、质量、参考图上限与数量参数对照。实际线上参数如有变动，可在管理后台「AI 渠道」中导出 JSON 调整后重新导入覆盖。

| 模型 ID | 分辨率档位 · 画幅数 | 质量选项（粗体为默认值） | 参考图与提交方式 | 渠道 `n` |
| --- | --- | --- | --- | --- |
| `gpt-image-2.5-flare` | 1K／2K／4K · 7 种，默认 1K | `auto`、`low`、**`medium`**、`high`、`xhigh`、`max` | 最多 16 张，编辑接口文件表单 | 1–10 |
| `gpt-image-2.6-flare` | 1K／2K／4K · 7 种，默认 1K | `low`、**`medium`**、`high`、`xhigh`、`max` | 最多 16 张，编辑接口文件表单 | 1–10 |
| `gpt-image-2.6-sunburst 4K` | 1K／2K／4K · 7 种，默认 4K | `auto`、`low`、**`medium`**、`high` | 最多 16 张，编辑接口文件表单 | 1–10 |
| `nano-banana-pro` | 1K／2K／4K · 10 种，默认 1K | `low`、**`medium`**、`high` | 最多 14 张，编辑接口文件表单 | 1 |
| `Midjourney v8.2` | 1k／2k · 10 种，默认 1k | `0.25`、`0.5`、**`1`**、`2` | 最多 1 张，生成接口 JSON | 1–50，`n=1` 返回 4 张 |
| `seedream-v5.5` | 通用配置（待核对） | 待核对 | 待核对 | 待核对 |

## 扩展参数说明

- **默认画幅**：五个预设默认画幅均为 `1:1`。
- **GPT Image 2.6**：内置扩展参数 `complexity`（`auto`/`low`/`medium`/`high`）与 `output_format`（`png`/`jpeg`/`webp`）。
- **Midjourney v8.2**：使用独立 `negative_prompt` 字段；支持 `style`（`raw`/`standard`）、`stylize`（`0–1000`）、`chaos`（`0–100`）、`seed`。
- **参考文档**：
  - [GPT Image 参数](https://docs.popgo.site/media-generation/image-models#gpt-image-series)
  - [GPT Image 2.6 扩展参数](https://docs.popgo.site/media-generation/image-models#gpt-image-26-新增参数)
  - [Nano Banana Pro 参数](https://docs.popgo.site/media-generation/image-models#nano-banana-pro)
  - [Midjourney v8.2 参数](https://docs.popgo.site/media-generation/image-models#midjourney-v8-2)
  - [Seedream v5.5 参数](https://docs.popgo.site/media-generation/image-models#seedream-v5-5)
