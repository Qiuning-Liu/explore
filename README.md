# 知识星图样例

## 配置 DeepSeek

1. 在本目录复制 `.env.example`，将副本命名为 `.env.local`。
2. 打开 `.env.local`，只替换这一行：

   ```env
   DEEPSEEK_API_KEY=sk-你的真实密钥
   ```

3. `DEEPSEEK_MODEL` 只决定服务端兜底模型。实际使用时，可以在搜索框旁直接切换 Flash / Pro。

4. 学术检索默认使用 Semantic Scholar、arXiv 与 Crossref。它们不要求你先填写 key；正式部署时可选填 `SEMANTIC_SCHOLAR_API_KEY`。如需增加 OpenAlex 覆盖，在 `.env.local` 添加：

   ```env
   OPENALEX_API_KEY=你的 OpenAlex key
   OPENALEX_POLITE_EMAIL=站点管理员邮箱
   ```

5. 账号系统默认把用户、会话和已保存图谱写到 `.data/knowledge-atlas-db.json`。本地开发可保持：

   ```env
   APP_BASE_PATH=/explore/
   ACCOUNT_DATA_DIR=.data
   ACCOUNT_COOKIE_SECURE=false
   ```

   部署到 `https://www.edudatachat.com/explore/` 时保留 `APP_BASE_PATH=/explore/`。HTTPS 正常后，把 `ACCOUNT_COOKIE_SECURE=true`，并把 `ACCOUNT_DATA_DIR` 指向服务器上的持久化目录。

6. 修改环境变量后，重新启动本地开发服务器。

密钥只由本地 Vite 服务端读取。前端本地通过 `/api/concepts` 请求，部署到 `/explore/` 后会自动请求 `/explore/api/concepts`，不会把密钥打进浏览器代码。

## 本地运行

```bash
npm install
npm run dev
```

## 使用方式

- 首页默认不打开任何图谱。
- 顶部可登录或注册账号；“我的图谱”只读取当前账号的数据，退出后会清空当前页面里的账号图谱。
- 搜索框默认开启“学术检索”：先由模型生成跨数据库检索词，再从 Semantic Scholar、arXiv、Crossref（以及可选 OpenAlex）取回论文，筛出系统综述、奠基经典、近期权威研究、预印本和主题内高影响来源，最后才交给 DeepSeek 组织图谱。
- 搜索一个新概念后，结果会直接成为一张可探索草稿；只有点击“保存图谱”后才会写入账号空间并进入“我的图谱”。未保存草稿不会进后端。
- 点击暗淡节点会继续调用当前选择的模型，把下一圈概念合并到同一张图里。
- 根概念默认按“理论与谱系、构念与机制、证据与方法、情境与实践”生成 12–16 个研究入口；节点大小表示学术重要度与直接关联强度，连线粗细表示关联强度。
- 在阅读层点击“自己添加子节点”，可以只添加一个用户定义的概念名称，再决定是否让 DeepSeek 延伸。
- 理论、关键人物、历史与研究结论会显示行内作者—年份引用；参考文献页提供 APA 7 格式、检索数据库、类别、引文信号，并区分“摘要证据”和“仅元数据”。
- 点击“收起图谱”返回首页；从“我的图谱”可恢复任一过往根概念。
- 节点可以拖拽。登录后，已保存图谱的位置、笔记、收藏和探索轨迹会同步到账号数据；未登录时只暂存在当前浏览器。

不配置 DeepSeek 密钥时仍可打开首页、登录和查看已保存图谱，但无法生成或继续延伸节点。

## 账号与数据隔离

- 认证接口：`POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`。
- 图谱接口：`GET /api/atlases`、`PUT /api/atlases/:id`、`DELETE /api/atlases/:id`。
- 会话 Cookie 是 `HttpOnly + SameSite=Lax`；生产 HTTPS 下启用 `Secure`。
- 密码使用 Node `crypto.scrypt` 加盐散列；服务端只保存 session token 的 SHA-256 散列。
- 所有图谱读写都会按当前登录用户的 `ownerId` 过滤。即使两个用户有相同图谱 id，也只能访问自己的记录。
- 当前数据库是 JSON 文件，适合原型和小规模自用验证；多人正式使用前应迁移到 SQLite/PostgreSQL，并加入备份、限流、CSRF 保护和迁移脚本。

## 学术边界

- Crossref 核验的是 DOI 与书目身份，不代表论文一定支持某条具体陈述。
- 摘要可以支持初步概念建模，但不能替代阅读全文、研究质量评价或严格系统综述。
- “领域核心来源”是根据当前主题检索结果中的出现频率和引文信号形成的透明启发式，不冒充 JCR、CSSCI 或其他付费核心期刊名单。
- arXiv 提供最新预印本及摘要，但预印本不等于同行评议成果；若检索到同一研究的正式 DOI 版本，系统优先合并到正式版本。

## 腾讯云上线最短路径

1. 把项目 push 到 GitHub 私有仓库，确认 `.env.local` 与 `.data/` 没有提交。
2. 在腾讯云服务器安装 Node.js 20+，拉取仓库后执行 `npm ci && npm run build`。
3. 在服务器创建 `.env.local`，填入 DeepSeek、OpenAlex、Semantic Scholar 等 key，并设置：

   ```env
   APP_BASE_PATH=/explore/
   ACCOUNT_DATA_DIR=/var/lib/knowledge-atlas
   ACCOUNT_COOKIE_SECURE=true
   ```

4. 用 `npm run start` 启动服务，监听 `0.0.0.0:5173`。建议用 `pm2` 或系统服务守护进程。
5. 当前 `edudatachat.com` 和 `www.edudatachat.com` 都解析到服务器公网 IP，可在现有 Nginx 站点里增加 `/explore/` 反向代理，不动主站首页：

   ```nginx
   location = /explore {
       return 301 /explore/;
   }

   location /explore/ {
       proxy_pass http://127.0.0.1:5173;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

   这里 `proxy_pass` 末尾不要加 `/`，这样 `/explore/` 前缀会原样传给 Vite preview，静态资源和 `/explore/api/...` 才能对齐。

6. 重新加载 Nginx 后访问 `https://www.edudatachat.com/explore/`。如果主站也有 `/assets`，不要把知识星图构建成根路径部署；本项目生产构建默认使用 `/explore/`，就是为了避免这个冲突。

更完整的数据库拆分、CI/CD、备份和安全加固路线见 [`docs/backend-roadmap.md`](docs/backend-roadmap.md)。

## 一键部署脚本

本仓库提供了部署辅助文件：

- `deploy/nginx-explore.conf`：放进现有 Nginx HTTPS server block 的 `/explore/` 反向代理片段。
- `deploy/knowledge-atlas.service`：systemd 服务模板。
- `deploy/knowledge-atlas.env.example`：服务器环境变量模板，不包含真实密钥。
- `scripts/deploy_tencent.sh`：本地打包、上传、服务器安装脚本。

拿到 SSH 权限后，可在本机执行：

```bash
./scripts/deploy_tencent.sh ubuntu@62.234.72.143 22
```

如果服务器使用 `root` 登录，则把 `ubuntu@...` 改成 `root@...`。首次运行如果服务器还没有 `/etc/knowledge-atlas/knowledge-atlas.env`，脚本会创建模板并停止；填入真实密钥后再运行一次即可启动服务。
