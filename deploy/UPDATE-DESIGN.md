# RefBox 后台更新与发布回滚构想

截至 2026-12-03，候选镜像工作流已完成首次 GitHub 联调。日常流程为「推送代码到 GitHub → 自动构建候选 → 网站后台显示有可用更新 → 管理员点击『接受更新』并确认 → VPS 开始更新」。第一版优先保障本次发布失败时能回到发布前的可用版本。

## 候选镜像工作流

[Build RefBox candidate](../.github/workflows/build-candidate.yml) 在 `main` 收到推送后运行类型检查和测试，用现有 Dockerfile 构建 `linux/amd64` 镜像，再启动临时容器检查 `/api/setup/status` 能读取新建的 SQLite 数据库。也可在 Actions 手动运行同样的检查和构建。镜像推送与候选发布仅对 `main` 的推送事件启用。

首次推送 `43feb62` 的云端流水线通过了类型检查、44 项测试、`linux/amd64` 镜像构建和空库启动检查。已核对候选附件的镜像摘要与 GHCR 推送结果一致。首次推送没有可比较的远端基线，SQLite 和存储均标记为 `review-required`。[构建记录](https://github.com/MaShaoGER/refbox/actions/runs/47060740120) · [候选版本](https://github.com/MaShaoGER/refbox/releases/tag/refbox-candidate-43feb6244d8133f25bc93894e061ffe1a41d13ce)

工作流用仓库的 `GITHUB_TOKEN` 推到 `ghcr.io/<小写 owner>/<小写 repo>`。首个候选的镜像摘要可匿名查询。如果将镜像设为私有，宿主机须使用有读取权限的账号拉取。若同名包已存在且当前仓库缺少写权限，可在包的 **Manage Actions access** 中授权。详见 [GitHub Packages 访问权限](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)。

GHCR 可查询到镜像摘要后，工作流发布 `refbox-candidate-<完整提交 SHA>` 预发布，并附带 `refbox-candidate.json`。JSON 记录完整提交说明、带摘要的镜像地址、平台和数据影响。后续更新器从已发布的候选读取这个附件，按摘要拉取。每次构建有独立的镜像标签，同一提交重跑时会复用已发布的候选记录。

数据影响按本次推送前的提交到候选提交的差异初筛。数据库变更在提交说明末尾加 `RefBox-Migration: sqlite`，存储变更加 `RefBox-Migration: storage`，同时涉及两者时各写一行。声明映射为 `migration-declared`，涉及数据库或存储代码、或者缺少有效比较基线时标记为 `review-required`，其余为 `no-signal`。管理员从线上旧版本跨多个候选更新时，需要按实际运行提交和目标提交重新核对完整差异。

## 在网站手动接受更新

网站后台在「系统更新」中显示有可用更新、当前运行版本和候选版本的变更说明。管理员可以稍后处理，也可以点击「接受更新」，查看目标版本和影响后确认。确认前，VPS 只查询候选信息，继续提供当前版本的服务。确认后，宿主机更新器才下载该候选的镜像、备份数据和切换容器。

确认前，以 VPS 实际运行的镜像和提交为基准，重新核对到目标版本的 SQLite 和存储变更，并展示需要的备份。当前提交未知、迁移影响待确认或当前版本与目标版本缺少可靠的比较基线时，先核对再允许切换。历史版本的恢复走回滚流程，并核对数据兼容性。候选从已发布的 [GitHub Releases](https://docs.github.com/en/rest/releases/releases#list-releases) 读取，宿主机按附件里的镜像摘要固定目标。

## 更新记录

「系统更新」下新增「更新记录」。每次发起更新或回滚都生成一条记录，显示发起人、开始和结束时间、原版本、目标版本、操作结果及最终运行版本。记录详情显示失败发生的阶段、原因和关联备份。更新失败后若成功回滚，结果显示「已回滚」，并保留原更新失败的原因。

进行中的任务显示排队、预检、拉取、备份、切换或健康检查阶段。最终结果区分成功、失败、已回滚和需要宿主机介入。管理员可查看最近 50 条记录，应用重启后可继续查询进行中的任务和历史结果。

更新器在 VPS 上将记录写入独立于 RefBox 容器和业务 SQLite 的持久化存储。这样即使业务库从快照恢复，本次更新失败、回滚过程和最终运行版本仍可查询。更新器重启时按实际运行容器核对未完成任务，再记录核对结果。

## 构建与更新流程

1. 推送到 `main` 后，GitHub Actions 跑测试和类型检查，按 VPS 的 `linux/amd64` 架构复用现有 Dockerfile 构建镜像。镜像推到 GHCR 后才发布候选版本记录，包含提交标识、提交说明、镜像摘要和数据变更信息。
2. 管理员打开「系统更新」后查看当前运行版本和可用候选版本。跳过多个版本时，按当前提交到目标提交的完整差异判断数据库和存储影响。发布时显式标记迁移，影响未确认时先完成核对。
3. 管理员在网站后台点击「接受更新」并确认后，由 VPS 上独立于 RefBox 容器的更新程序接手。一次只执行一个更新任务，并把状态保存在容器外。更新程序先记录当前镜像、检查空间，再按镜像摘要拉取候选镜像。浏览器关闭或应用重启后仍可查询结果。
4. 当前有生图或后台任务时，更新器结束本次尝试，管理员可在任务完成后重试。没有运行任务时，更新器在切换前做 SQLite 快照，再通过现有 Compose 切换单个 RefBox 容器，沿用已有数据挂载。验证候选容器能启动、能读到已初始化的业务库，并记录实际运行版本。

## 回滚与备份

- 切换前保留当前已验收镜像，作为本次回滚目标。切换后健康检查失败且数据库兼容时，自动切回该镜像，复查容器健康和读库，并记录失败原因。
- 改动 SQLite 结构前，暂停相关写入并创建一致性快照。涉及原图、存储路径或密钥时，再把受影响的数据纳入备份。
- 涉及不兼容迁移时，数据库恢复先经人工确认。已恢复对外服务的版本如需回滚，先说明快照之后哪些新增数据可能受影响，再执行恢复。
- 验收通过后按保留策略清理更早的镜像。日常保留当前版本和上一个已验收的版本，回滚入口指向本次更新前的版本。

## 接入 VPS

2026-12-03 16:21（Asia/Shanghai），生产实例已从 `9223a3a` 手动切换到 `62c5723`。现有 Compose 覆盖文件仍生效，宿主机更新器已启用开机启动。生产 SQLite 结构和关键表计数在切换前后相同。已用线上管理员会话核对当前版本和「宿主机手动接入」成功记录。[系统更新](https://refbox.mashao.top/admin?tab=system-update) · [候选发布](https://github.com/MaShaoGER/refbox/releases/tag/refbox-candidate-62c572327a70d6267a2b2b5594bc8efc6ff5d73f)

接入一次后，日常更新可在网站后台完成。当前实现支持前向更新和启动失败自动回滚，涉及数据库、存储或 Compose 变更的候选会提示在宿主机核对。更新前对 SQLite 做快照，回滚只在业务库结构与快照一致时切回原镜像。结构已变化时保留快照和现场数据，交由管理员恢复。第一版没有后台手动降级入口。

1. 使用包含「系统更新」和 `io.refbox.update-protocol=1` 镜像标签的候选作为首个受管版本。接入会重建容器，先按现有部署流程备份数据，保留原容器镜像和本机 `.env`。之前的首个演练候选没有这个入口。
2. 在 VPS 上放置当前 Compose 文件、更新覆盖文件和 `deploy/refbox-updater.py`。服务文件默认项目目录是 `/opt/refbox`，实际目录不同时调整 `WorkingDirectory` 和 `ExecStart`。使用 Linux 上的 Docker Compose 和 Python 3.10 或以上版本。
3. 在项目目录创建仅 root 可访问的 `.refbox-update`，写入 `.refbox-update/image.env`，其中 `REFBOX_UPDATE_IMAGE` 等于首个受管候选附件内的完整镜像摘要引用。安装 `deploy/refbox-updater.service` 作为 systemd 服务并启动。容器通过只读绑定挂载访问 Unix socket，控制套接字默认允许容器进程的 GID `1000` 访问。
4. 在宿主机拉取该候选并用覆盖文件启动已有服务。以下命令从项目目录执行，沿用现有 `.env` 和 `./data`；实例没有 `.env` 时省略对应的 `--env-file .env`。已有 `docker-compose.override.yml` 的实例要在两个命令中都保留它，放在主 Compose 文件和更新覆盖文件之间。

   ```bash
   docker compose --env-file .env --env-file .refbox-update/image.env \
     -f docker-compose.yml -f deploy/compose.updates.yml pull --policy always refbox
   docker compose --env-file .env --env-file .refbox-update/image.env \
     -f docker-compose.yml -f deploy/compose.updates.yml up -d --no-build --pull never --wait refbox
   ```

5. 打开 `/admin?tab=system-update`，核对当前版本和更新记录。后续宿主机操作继续使用上述 Compose 文件及环境文件。更新记录存放在 `.refbox-update/updates.sqlite`，SQLite 快照存放在 `.refbox-update/backups/`，生产备份和镜像保留沿用宿主机的备份策略。

## VPS 资源评估

以下为 2026-12-03 的只读采样。机器可承载第一版，主要关注候选镜像与备份同时落盘时的空间余量。

| 项目 | 实测 |
| --- | --- |
| CPU | 2 核，短时采样空闲 93%–96% |
| 内存 | 总计约 3.83 GiB，可用约 1.54 GiB，RefBox 约 264 MiB |
| Swap | 已使用约 1.4 GiB，短时采样未见持续换页 |
| 根分区 | 45 GiB，使用率 80%，可用约 8.9 GiB |
| RefBox 镜像 | 当前镜像约 413 MiB |
| RefBox 数据 | SQLite 主文件约 18 MiB，整个数据目录约 627 MiB |
| 历史发布目录 | 约 2.4 GiB |
| 整机 Docker 构建缓存 | 约 10.7 GB，Docker 报告约 9.6 GB 可回收，涉及多项服务 |

按当前体量估算，候选镜像完全没有复用层时约需 413 MiB，若同时备份整个数据目录，两者合计约 1 GiB。空间检查还要给镜像下载和解包留余量，实际峰值以首次隔离演练为准。平时只运行现有 RefBox 容器，更新程序按需执行，编译负载由 GitHub Actions 承担。

## 第一版验收

- GitHub 构建完成后，后台显示可用更新。验证在点击「接受更新」并确认前，VPS 没有下载镜像、生成更新任务或切换容器。跨版本检查覆盖当前运行提交到目标提交之间的全部数据影响。
- 手动发起更新后，即使刷新页面或遇到应用重启，也能看到进度、最终结果和正在运行的版本。业务 SQLite 从快照恢复后，该次更新和回滚记录仍可查看。
- 制造一次候选镜像启动失败，验证能切回上一个镜像并读到原有数据。使用隔离数据目录演练一次涉及 SQLite 迁移的备份和恢复。
- 验证空间不足、镜像下载失败或已有更新任务时，当前实例能继续提供服务。
