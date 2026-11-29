"use client";

import * as React from "react";
import { Bot, CheckCircle2, HardDriveUpload, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PanelHeader } from "./shared";

const ROADMAP = [
  {
    phase: "Phase 2",
    status: "done" as const,
    title: "S3 / WebDAV 多存储源",
    subtitle: "多对象存储并行挂载 · 目录扫描批量导入",
    icon: HardDriveUpload,
    bullets: [
      "接入 Cloudflare R2 / AWS S3 / MinIO / 阿里云 OSS 等 S3 兼容存储",
      "挂载 NAS / Alist / Nextcloud WebDAV，支持内置目录浏览器与批量导入",
      "凭证 AES-256-GCM 落库加密，连通性一键测试与本地 WebP 缩略图缓存",
    ],
  },
  {
    phase: "Phase 3",
    status: "done" as const,
    title: "AI 生图渠道与三槽位工作台",
    subtitle: "Google Gemini / Imagen · OpenAI 兼容中转站",
    icon: Sparkles,
    bullets: [
      "三槽位「人物 + 姿势 + 服装」参考融合生图与 Before/After 对比滑块",
      "支持站点全局默认渠道 + 用户个人专属渠道配置",
      "内置自然语言连续改图、提示词润色互译与参考图反推打标",
    ],
  },
  {
    phase: "Phase 4",
    status: "done" as const,
    title: "Agent PAT 与开放 API",
    subtitle: "/api/v1/* 标准化接口 · OpenAPI 3.1 描述",
    icon: Bot,
    bullets: [
      "按用户签发 Personal Access Token（PAT），细粒度作用域控制",
      "暴露 /api/openapi.json，方便外部 AI Agent 直接读写与整理参考库",
      "支持从 Agent 触发 WebDAV 扫描导入或发起异步生图任务",
    ],
  },
] as const;

export function RoadmapPanel() {
  return (
    <div>
      <PanelHeader
        title="路线预览"
        description="Phase 2–4 已全部交付：多存储源、三槽位生图工作台与外部 Agent REST API 均已上线。"
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {ROADMAP.map((item) => {
          const Icon = item.icon;
          const isDone = item.status === "done";
          return (
            <Card
              key={item.phase}
              className={
                isDone
                  ? "flex flex-col justify-between border-emerald-400/20 bg-surface/80 p-5"
                  : "flex flex-col justify-between border-dashed border-white/[0.1] bg-surface/60 p-5"
              }
            >
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <span
                    className={
                      isDone
                        ? "flex size-10 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                        : "flex size-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-amber/80"
                    }
                  >
                    <Icon className="size-5" />
                  </span>
                  <Badge variant={isDone ? "success" : "amber"} size="sm">
                    {isDone && <CheckCircle2 />}
                    {item.phase} · {isDone ? "已完成" : "即将推出"}
                  </Badge>
                </div>
                <h3 className="text-[15px] font-semibold text-ivory">{item.title}</h3>
                <p className="mt-1 text-xs text-muted">{item.subtitle}</p>
                <ul className="mt-4 flex flex-col gap-2 text-xs leading-relaxed text-muted">
                  {item.bullets.map((b) => (
                    <li key={b} className="flex gap-2">
                      <span
                        className={
                          isDone
                            ? "mt-1.5 size-1 shrink-0 rounded-full bg-emerald-300/70"
                            : "mt-1.5 size-1 shrink-0 rounded-full bg-amber/60"
                        }
                      />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-5 border-t border-white/[0.06] pt-3 text-[11px] text-subtle">
                {item.phase === "Phase 2"
                  ? "已在「存储源」面板上线可用"
                  : item.phase === "Phase 3"
                    ? "已在「AI 渠道」与「生图工作台」上线可用"
                    : "已在「个人中心 / PAT」与 /api/openapi.json 上线可用"}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
