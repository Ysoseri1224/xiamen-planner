# xiamen-planner

厦门双人行程排期器，部署在 `travel.ysoseri.us/xiamen`。需求见 [docs/requirements.md](docs/requirements.md)。

## 结构

| 路径 | 作用 |
|---|---|
| `public/` | 前端静态页面 |
| `functions/api/` | Pages Functions：`plan`（排期读写）、`route`（高德路径代理）、`health` |
| `lib/` | 后端共享代码 |
| `migrations/` | D1 建表脚本 |
| `router/` | 把 `travel.ysoseri.us/xiamen/*` 转发到本 Pages 项目的 Worker |
| `.github/workflows/deploy.yml` | push 到 main 后自动部署 |

## 部署

push 到 `main` 即自动部署，无需在 Cloudflare 控制台操作。依赖以下 GitHub Secrets：

- `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
- `AMAP_KEY`：高德 Web 服务 key
- `PASSCODE`（可选）：设置后，保存排期需要输入口令

密钥只存在 GitHub Secrets 和 Cloudflare secrets 中，不进入仓库。
