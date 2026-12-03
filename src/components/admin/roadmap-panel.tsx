"use client";

import * as React from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  HardDriveUpload,
  Layers,
  Sparkles,
  Workflow,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PanelHeader } from "./shared";

const ROADMAP = [
  {
    phase: "Phase 2",
    status: "done" as const,
    title: "S3 / WebDAV 多存储源",
    subtitle: "多对象存储并行挂载 · 目录扫描与伴生同步",
    icon: HardDriveUpload,
    bullets: [
      "接入 Cloudflare R2 / AWS S3 / MinIO 等 S3 兼容存储与 WebDAV",
      "支持目录浏览批量导入、.refbox.json 伴生元数据补写与自动增量同步",
      "凭证 AES-256-GCM 落库加密，支持孤立媒体扫描与实时进度追踪",
    ],
    footer: "已在「存储源」面板上线可用",
  },
  {
    phase: "Phase 3",
    status: "done" as const,
    title: "AI 生图工作台与多模型",
    subtitle: "Gemini / OpenAI 兼容渠道 · 生成链与多候选",
    icon: Sparkles,
    bullets: [
      "支持纯文生图、多维参考融合与原图精修，内置前后对比滑块",
      "支持生成链分支切换、多候选筛选主图、参数回放确认与对话式辅助",
      "支持模型参数 JSON 导入预览导出与长耗时异步生图任务",
    ],
    footer: "已在「AI 渠道」与「生图工作台」上线可用",
  },
  {
    phase: "Phase 4",
    status: "done" as const,
    title: "Agent PAT 与开放 API",
    subtitle: "/api/v1/* 标准化接口 · OpenAPI 3.1 描述",
    icon: Bot,
    bullets: [
      "按用户签发 Personal Access Token（PAT），细粒度作用域控制",
      "暴露 /api/openapi.json，方便外部 AI Agent 读写参考库与发起生图",
      "统一记录外部调用与后台任务日志，支持脱敏查询与请求关联追踪",
    ],
    footer: "已在「个人中心 / PAT」与「运行日志」上线可用",
  },
  {
    phase: "Phase 5",
    status: "done" as const,
    title: "瑞士工业风与动效体系",
    subtitle: "Motion 精密阻尼动效 · 动态分类与标签矩阵",
    icon: Layers,
    bullets: [
      "全局瑞士工业风直角 1px 网格重构，统一 Motion 入场与指示条过渡",
      "支持动态分类管理、标签命名空间/同义词归一与快捷标签配置",
      "支持桌面端可拖拽分栏调节、流式 AI 润色与外部图库采集",
    ],
    footer: "已全面融入全站界面",
  },
  {
    phase: "Phase 6",
    status: "done" as const,
    title: "权限治理、批量队列与可观测",
    subtitle: "RBAC 权限矩阵 · /workbench/batch · 运行日志",
    icon: Workflow,
    bullets: [
      "后台权限矩阵与会话/PAT 治理，精细控制访客边界与 AI 配额",
      "独立暂存审核队列 /workbench/batch，支持文件夹批量上传与 AI 识图",
      "统一后台任务 SSE 实时进度面板与三标签「运行日志」审计检索",
    ],
    footer: "已在「权限管理」「批量导入」与「运行日志」上线可用",
  },
  {
    phase: "Next",
    status: "planned" as const,
    title: "在线更新与渠道参数对齐",
    subtitle: "宿主机更新器 · GHCR 候选发布 · 模型参数核对",
    icon: Activity,
    bullets: [
      "登录限流、FTS5 全文检索、在线快照备份、日志清理与个人收藏夹已上线",
      "待宿主机联调：GitHub Actions 候选镜像 + 独立更新器一键切换与自动回滚",
      "待上游渠道明确后补齐 seedream-v5.5 尺寸与参考图契约",
    ],
    footer: "详见项目 PLANNING.md 与 deploy/UPDATE-DESIGN.md",
  },
] as const;

export function RoadmapPanel() {
  return (
    <div>
      <PanelHeader
        title="路线预览"
        description="各阶段交付状态与后续架构规划。"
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
                  ? "flex flex-col justify-between border-emerald-400/20 bg-g1 p-5"
                  : "flex flex-col justify-between border-dashed border-line bg-g1 p-5"
              }
            >
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <span
                    className={
                      isDone
                        ? "flex size-10 items-center justify-center rounded-none border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                        : "flex size-10 items-center justify-center rounded-none border border-line bg-g0 text-accent"
                    }
                  >
                    <Icon className="size-5" />
                  </span>
                  <Badge variant={isDone ? "success" : "amber"} size="sm">
                    {isDone && <CheckCircle2 />}
                    {item.phase} · {isDone ? "已完成" : "规划中"}
                  </Badge>
                </div>
                <h3 className="text-[15px] font-semibold text-fg">{item.title}</h3>
                <p className="mt-1 text-xs text-muted">{item.subtitle}</p>
                <ul className="mt-4 flex flex-col gap-2 text-xs leading-relaxed text-muted">
                  {item.bullets.map((b) => (
                    <li key={b} className="flex gap-2">
                      <span
                        className={
                          isDone
                            ? "mt-1.5 size-1 shrink-0 rounded-none bg-emerald-300/70"
                            : "mt-1.5 size-1 shrink-0 rounded-none bg-accent"
                        }
                      />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-5 border-t border-line pt-3 text-[11px] text-subtle">
                {item.footer}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
