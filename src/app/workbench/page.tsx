import * as React from "react";
import { FullScreenLoader } from "@/components/auth-provider";
import { WorkbenchView } from "@/components/workbench/workbench-view";

export default function WorkbenchPage() {
  return (
    <React.Suspense fallback={<FullScreenLoader label="加载生图工作台…" />}>
      <WorkbenchView />
    </React.Suspense>
  );
}
