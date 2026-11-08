# xiamen-planner

港厦双人行程排期器（11.20–11.26），部署在 `travel.ysoseri.us/plan/hk-xm-2026`（旧地址 `/xiamen` 已停用）。需求见 [docs/requirements.md](docs/requirements.md)。

## 结构

| 路径 | 作用 |
|---|---|
| `src/index.html` | 前端页面源码（单文件） |
| `public/` | 构建输出，`scripts/build.mjs` 把高德数据嵌进页面后写到这里 |
| `data/` | 节点清单与高德坐标、交通时长矩阵（`amap-matrix` 工作流生成） |
| `functions/api/` | Pages Functions：`plan`（共享排期读写）、`route`（高德路径，D1 缓存）、`poi`（高德地名搜索）、`health` |
| `lib/` | 后端共享代码 |
| `migrations/` | D1 建表脚本 |
| `router/` | 把 `travel.ysoseri.us/plan/hk-xm-2026/*` 转发到本 Pages 项目的 Worker |
| `.github/workflows/deploy.yml` | push 到 main 后自动部署 |

## 部署

push 到 `main` 即自动部署，无需在 Cloudflare 控制台操作。依赖以下 GitHub Secrets：

- `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
- `AMAP_KEY`：高德 Web 服务 key
- `PASSCODE`（强烈建议）：设置后，保存排期、搜地名、查新路线都需要口令；浏览不需要

密钥只存在 GitHub Secrets 和 Cloudflare secrets 中，不进入仓库。

## 刷新高德数据

在 Actions 里手动运行 `amap-matrix`：
- 不填参数：重查全部地点坐标和交通矩阵（约 1000 次调用，20 分钟）
- `only_nodes=hotel,rent`：只重查列出的地点（`rent` 会顺便重新搜租衣店）
