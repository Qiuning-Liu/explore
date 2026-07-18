# 知识星图后端与上线路线

## 当前边界

当前已经有轻量账号层：用户可邮箱注册/登录，会话使用 HttpOnly Cookie，已保存图谱按 `ownerId` 写入服务端 JSON 数据库。未保存草稿仍不进入后端；用户必须明确点击“保存图谱”。

这仍是上线前的过渡方案，不是长期生产架构。JSON 文件适合个人验证和小流量试用；多人长期使用前应迁移到 SQLite/PostgreSQL，并加入数据库备份、限流、CSRF 防护、迁移脚本和审计日志。

## 推荐演进顺序

1. **GitHub 代码库**：建立私有仓库，保护 `main` 分支；提交源代码、锁文件和部署文档，不提交 `.env.local`。
2. **短期部署**：保留当前 Vite preview + API middleware 的一体化服务，用 Nginx/IIS 把 `https://www.edudatachat.com/explore/` 反向代理到本机端口，快速验证域名、HTTPS 和真实用户流程。主站首页继续由现有 Nginx 配置负责。
3. **数据库迁移**：从 JSON 文件迁移到 SQLite 或腾讯云托管 PostgreSQL。2 核 2GB 服务器负责 Web/API，数据库独立后更容易备份、升级和控制内存。
4. **账号系统加固**：保留 `HttpOnly + Secure + SameSite` Cookie；密码散列从当前 `scrypt` 可升级到 Argon2id；增加 CSRF token、邮箱验证、找回密码和登录限流。
5. **域名与 HTTPS**：域名解析到服务器公网 IP；Windows Server 可用 IIS 反向代理，Linux 可用 Nginx；证书使用腾讯云证书或 Let's Encrypt，并强制 HTTPS。
6. **持续部署**：GitHub Actions 执行构建与测试，再通过受限 SSH 账号部署；API Key、数据库密码和部署密钥放在 GitHub Secrets 与服务器环境变量中。

## 后端数据模型

- `users`：账号、邮箱、密码散列、状态和创建时间。
- `graphs`：所有者、标题、根概念、`draft/saved/archived` 状态、模型、版本号和时间戳。
- `concepts`：规范概念名、消歧信息和领域标签。
- `graph_nodes`：图谱、概念、用户自定义名称、位置、来源类型和展开状态。
- `graph_edges`：起点、终点、关系类型、解释和分支。
- `claims`：摘要、要点、历史事件、争议等最小事实单元。
- `sources`：作者、年份、题名、容器、出版社、DOI、URL、APA 文本和核验状态。
- `claim_sources`：事实单元与来源的多对多映射。
- `notes`：用户对节点的私人笔记。

`graphs.version` 用于乐观锁，避免用户在多个设备编辑时互相覆盖；所有读写接口必须按 `owner_id` 做权限校验。

## API 轮廓

- `POST /api/auth/register|login|logout`
- `GET /api/auth/me`
- `GET /api/atlases`
- `PUT /api/atlases/:id`：用户明确保存草稿后创建或更新云端图谱。
- `DELETE /api/atlases/:id`
- 部署在 `/explore/` 时，浏览器实际请求路径为 `/explore/api/...`；服务端会按 `APP_BASE_PATH` 去掉前缀后再路由。
- 生产拆分后可演进为：
- `GET/PATCH/DELETE /api/graphs/:id`
- `POST /api/graphs/:id/nodes`
- `POST /api/graphs/:id/expand`
- `GET /api/graphs/:id/references`

## 安全与运维底线

- DeepSeek Key、数据库凭据绝不进入浏览器包或 Git 仓库。
- 接口需要速率限制、请求体上限、输入校验、CSRF 防护和所有权检查。
- 数据库每日自动备份，部署前做恢复演练。
- Crossref 只负责书目元数据核验；“匹配成功”不等于来源支持某项具体结论，生产版仍需增加检索与引文内容核对。
