# RefBox 前端动效优化方案

> 状态：已实施（待验证走查）  
> 关联规范：[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) · [PLANNING.md](../PLANNING.md)

---

## 一、设计原则与约束

1. **契合瑞士工业风**：严格保持直角、`1px` 细线、无阴影/光晕的设计语言；动效追求**精密机械阻尼感**（快启动、长减速、干净落位），禁止弹性回弹（bounce）与过度漂浮。
2. **不做减弱动效适配**：按明确要求，全站不适配 `prefers-reduced-motion`，保证所有用户端都能完整呈现动效反馈；清理现有 CSS 与组件中的减弱动效降级逻辑。
3. **技术栈与分工（`motion` + Tailwind CSS v4 Token）**：
   - 引入 `motion`（通过 `motion/react` 导入），负责**共享元素平滑过渡（`layoutId`）**、**挂载/卸载编排（`AnimatePresence`）**与受控错峰。
   - 保留 Tailwind CSS v4 `@theme` Token 与关键帧，负责**高频基础控件状态切换**（hover、active、focus、浮层开关等，保持零 JS 开销）。
4. **合成层性能底线**：优先只动画 `transform`、`opacity`（以及低成本 `color`/`background-color`/`border-color`）；禁止使用 `transition-all`，避免触发布局重排（如 `width`、`height`、`top/left`）。

---

## 二、基础动效 Token 与基础设施

### 1. 新增依赖
- `package.json`：安装 `motion`（React 19 兼容版本，组件内统一使用 `import { motion, AnimatePresence } from "motion/react"`）。

### 2. 全局 CSS Token（`src/app/globals.css`）
- **移除减弱动效拦截**：删除第 98–107 行的 `@media (prefers-reduced-motion: reduce) { ... }` 全局强制降级规则。
- **新增缓动曲线与时长变量**（`@theme` 内）：
  - `--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);`（主力精密减速：弹窗、抽屉、菜单展开、滑块）
  - `--ease-out-quart: cubic-bezier(0.25, 1, 0.5, 1);`（快速退场与轻量切换）
  - `--ease-press: cubic-bezier(0.2, 0, 0, 1);`（按钮按压与状态落位）
- **升级关键帧与动画类**：
  - `panel-in` / `panel-out`：替代纯透明度 `fade-in/out`，采用 `opacity: 0 → 1` 配合极克制的 `scale(0.985 → 1)`（退场 `1 → 0.99`），避免机械闪现。
  - `popover-in` / `popover-out`：基于 Radix `data-[side]` 方向做 `4px` 方向位移揭开（`top`/`bottom`/`left`/`right` 对应轴向微移 + `opacity`），退场快速收敛。

### 3. 共享 Motion 配置（新建 `src/lib/motion.ts`）
集中维护全站统一的 JS 动效参数，避免各组件硬编码散落：
- `EASE_INDUSTRIAL = [0.16, 1, 0.3, 1] as const`
- `EASE_EXIT = [0.25, 1, 0.5, 1] as const`
- `SPRING_TACTILE = { type: "spring", stiffness: 520, damping: 38, mass: 0.8 } as const`（临界偏高阻尼，平滑无过冲抖动，用于导航指示条/Tab 滑块）
- `DURATION = { fast: 0.12, base: 0.18, panel: 0.22 } as const`

### 4. 清理组件内减弱动效前缀
- `src/components/ui/loading-image.tsx`（第 52、60–61 行）：移除 `motion-reduce:transition-none` 与 `motion-safe:` 前缀，使图片淡入和骨架动效无条件生效。

---

## 三、分模块优化清单（按优先级）

### P0 · 导航与结构指示
1. **顶栏导航激活指示条（`src/components/navbar.tsx`）**
   - 将当前静态条件渲染的底部 `3px` 强调色横条升级为 `motion.span`，配置 `layoutId="nav-active-bar"` 与 `SPRING_TACTILE`。
   - 切换「01 探索 / 02 工作台 / 03 素材 / 04 历史 / 05 管理」时，底线随当前板块平滑滑动并自然过渡强调色。
   - 移动端折叠菜单接入 `AnimatePresence` + 垂直展开收起过渡（`opacity` + 轻量 `y` 位移）。
2. **Tabs 与后台面板切换（`src/components/ui/tabs.tsx`、`src/app/admin/page.tsx`）**
   - `TabsContent` 与后台各子面板切换由纯 `animate-fade-in` 升级为 `opacity` + `4px` 纵向微切入（`160ms` `--ease-out-expo`），让内容切换更有空间层次。

### P0 · 浮层与弹出菜单
1. **Dialog 弹窗（`src/components/ui/dialog.tsx`）**
   - `DialogOverlay`：淡入 `180ms --ease-out-expo` / 淡出 `140ms --ease-out-quart`。
   - `DialogContent`：使用 `panel-in`（`200ms --ease-out-expo`）与 `panel-out`（`140ms --ease-out-quart`），保持居中锚点，无夸张缩放。
   - 右上角关闭按钮增加轻微图标微反馈（hover 时平稳过渡）。
2. **DropdownMenu 与 Select（`src/components/ui/dropdown-menu.tsx`、`src/components/ui/select.tsx`）**
   - 结合 Radix `data-[side=bottom|top|left|right]` 与 `transform-origin`（如 `var(--radix-dropdown-menu-content-transform-origin)` / `var(--radix-select-content-transform-origin)`），实现贴合触发源方向的 `4px` 位移揭开（打开 `160ms --ease-out-expo`，关闭 `110ms --ease-out-quart`）。
   - `SelectTrigger` 箭头旋转（第 26 行）改用 `duration-180` + `--ease-out-expo`，展开收起更利落。

### P1 · 高频按钮、开关与卡片微交互
1. **Button 按压与状态反馈（`src/components/ui/button.tsx`）**
   - 将第 8 行的 `transition-opacity duration-150` 升级为 `transition-[color,background-color,border-color,opacity,transform] duration-150 ease-[var(--ease-press)]`。
   - 为非禁用态按钮统一增加轻微机械按压回馈：`active:scale-[0.98]`（`link` 变体除外）。
2. **Switch 开关（`src/components/ui/switch.tsx`）**
   - Thumb（第 19 行）过渡升级为 `duration-180 ease-[var(--ease-out-expo)]`，轨道颜色同步过渡，拨动阻尼感更明确。
3. **画廊参考卡片（`src/components/gallery/reference-card.tsx`）**
   - 保留 `hover:outline-accent` `2px` 轮廓线的零延迟即时响应（符合高频浏览直觉，不做慢过渡）。
   - 底部快捷复制栏（第 137 行）由单纯 `opacity` 淡入改为贴边上滑揭开（`translate-y-1.5 → translate-y-0` + `opacity`，`180ms --ease-out-expo`）。
   - `Copy ↔ Check` 图标切换增加轻量化缩放/淡入过渡，提升复制成功反馈确认感。

### P1 · 工作台与列表编排
1. **工作台进度条 GPU 合成化（`src/components/workbench/workbench-view.tsx`）**
   - 第 1554 行进度条由 `transition-[width] duration-300` 改为 `origin-left` + `transform: scaleX(...)` 配合 `transition-transform duration-300 ease-[var(--ease-out-expo)]`，消除宽度变化引发的重排。
2. **参考槽卡片增删过渡（`src/components/workbench/slot-card.tsx`）**
   - 槽位列表增删或切换激活态时增加柔和的进入/退场与边框过渡，保持操作连续性。
3. **画廊首屏短错峰（`src/components/gallery/masonry-grid.tsx` / `explore-gallery.tsx`）**
   - 筛选或首次加载切换时，仅对首屏前 8–12 张卡片做极短错峰入场（每项递增 `18ms`，整体不超过 `180ms`），滚动后续分页加载不做延迟，避免拖沓。

### P2 · 性能与细节收敛
1. **清理 `transition-all`**：排查并收敛 `src/components/ai/ai-provider-dialog.tsx`（第 941 行）等处的 `transition-all` 为明确的 `transition-[color,background-color,border-color]`。
2. **统一高频列表 hover 响应**：检查工作台模型选择、后台菜单等高频列表项，确保仅对颜色和边框做 `120ms–150ms` 快速响应。

---

## 四、与其他待办项的边界说明

本方案专注**交互与转场动效体系升级**，以下已在 [PLANNING.md](../PLANNING.md) 登记的独立需求保持解耦、不在本方案中混改：
- **图片加载动画现代化改造（扫光 Shimmer 与左右对比遮挡优化）**：见 `PLANNING.md` 四-6（本方案仅先移除 `loading-image.tsx` 中的 `motion-reduce:`/`motion-safe:` 限制）。
- **探索页侧边栏接入标签系统**：见 `PLANNING.md` 四-7。
- **桌面端网格布局拖拽调节宽高（带边角提示）**：见 `PLANNING.md` 四-8。

---

## 五、实施顺序与验收清单

### 实施顺序
1. **基础设施**：安装 `motion` → 更新 `src/app/globals.css` Token 与关键帧 → 新建 `src/lib/motion.ts` → 清理 `loading-image.tsx` 减弱动效前缀。
2. **基础 UI 组件**：更新 `dialog.tsx`、`dropdown-menu.tsx`、`select.tsx`、`tabs.tsx`、`button.tsx`、`switch.tsx`。
3. **核心业务视图**：升级 `navbar.tsx` 共享指示条、探索画廊卡片与短错峰、工作台进度条与槽位反馈、清理 `transition-all`。
4. **整体验证**：运行 `pnpm typecheck` 与 `pnpm build`，并进行桌面端/移动端手感走查。

### 验收清单
- [x] 全站已移除 `prefers-reduced-motion` 与 `motion-safe:`/`motion-reduce:`，即使系统开启“减弱动态效果”也完整展示动效。
- [ ] 顶栏切换 5 个板块时，底部 3px 强调色条平滑滑动跟随，无跳变或过冲抖动。
- [ ] Dialog、Dropdown、Select 打开/关闭均有方向感与精密减速阻尼，连续快速开关可打断且不卡死。
- [ ] 按钮按压反馈干脆，画廊卡片底部快捷条贴边揭开顺滑，工作台进度条无重排卡顿。
- [ ] 全站仍严格保持直角、1px 细线与瑞士工业风质感，无多余阴影或弹跳效果。
- [x] `pnpm typecheck` 与 `pnpm build` 通过。
