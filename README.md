# E2B Mini Dashboard

只读的轻量面板，按 team（API key）查看 sandbox 和模板状态。直接调你自托管 E2B 后端的 `GET /sandboxes` 和 `GET /templates`（用 `X-API-Key`），零依赖、零 infra 改动、不碰你正在跑评测的 `api` 服务。

## 为什么不是官方 dashboard

官方 dashboard 强制走 Ory OAuth（RS256 JWT），而你后端是 `legacy HMAC + 共享密钥`、没配 OIDC，两边对不上。要让官方版跑起来得改 `api` 的 `AUTH_PROVIDER_CONFIG` + 重部署 + 搭 Ory，风险大。这个轻量版用你现成的 API key 就够。

## 运行（在能直连内网 API 的机器上，比如 cpu-nat-346）

需要 Node 18+（自带 `fetch`，无需 npm install）。

```bash
# 把这个目录拷到服务器，例如：
scp -r e2b-mini-dashboard root@cpu-nat-346:/home/ops/

# 在服务器上：
cd /home/ops/e2b-mini-dashboard
node server.js
# → http://0.0.0.0:8088
```

浏览器打开 `http://<服务器IP>:8088`。

## 配置 team / API key

编辑 `teams.json`：

```json
{
  "api_url": "http://10.254.72.8:3000",
  "teams": {
    "eval-team": "e2b_a25f39...",
    "team-b": "e2b_另一个key"
  }
}
```

- `api_url`：后端地址（你的 `E2B_API_URL`）。
- `teams`：`team 名称 → API key` 的映射。**每个 team 一个 key，就实现了按 team 隔离**——前端只发 team 名称，key 永远留在服务端。

也可以用环境变量覆盖：

```bash
E2B_API_URL=http://10.254.72.8:3000 \
TEAMS='{"eval-team":"e2b_xxx"}' \
PORT=8088 node server.js
```

## 功能

- 顶部切换 team、设置自动刷新（5/15/30s 或关闭）、手动刷新。
- Sandboxes 表：ID、alias、状态、模板、CPU/内存/磁盘、启动/结束时间、envd 版本。
- Templates 表：ID、名称、**build 状态**、是否 public、CPU/内存、spawn/build 次数、最近使用、更新时间。
- 单个端点出错只在对应表格内提示，不影响另一个。
