# Shuai's Blog

奶油焦糖柔光玻璃个人博客：温暖治愈的秋日咖啡馆配色、半透明玻璃拟态卡片与缓慢漂移的焦糖光斑，配上文章、评论、留言板和一个够用的管理后台。

这是一个**零依赖 Node 全栈**项目：后端只用 Node.js 内置模块（`node:http` / `node:crypto` / `node:fs` 等），前端是原生 JavaScript 单页应用（hash 路由），**无构建步骤、无第三方依赖**，克隆下来 `npm start` 即可运行。数据保存在本地 JSON 文件中，适合个人博客、小型站点和自托管部署。

## 功能清单

### 前端页面

- **首页**（`#/`）：Hero 区（头像、标题、打字机副标题、站点统计）、标签筛选、搜索、文章瀑布流卡片、加载更多；侧栏含关于卡、标签云与热门文章。
- **文章详情**（`#/post/:slug`）：封面头图、Markdown 渲染、目录（TOC）滚动高亮、阅读进度条、点赞、嵌套评论、上一篇 / 下一篇与相关推荐。
- **归档**（`#/archive`）：按年月分组的时间线。
- **标签页**：按标签浏览文章，标签云展示各标签文章数。
- **搜索结果**：全文搜索（标题 / 摘要 / 正文 / 标签），带关键词高亮与防抖。
- **留言板**（`#/guestbook`）：留言表单、留言墙卡片、留言点赞。
- **关于**（`#/about`）：个人介绍、技能标签与联系方式。
- **404 页面**与空状态、骨架屏等完整状态反馈。

### 前端交互

- 打字机副标题、滚动淡入上移（IntersectionObserver）、导航滚动时玻璃加深、回到顶部。
- 阅读进度条、TOC 平滑滚动与高亮、代码块一键复制、图片 lightbox。
- 点赞心跳动画、评论 / 留言提交后即时插入 + toast 提示、表单校验。
- 深色 / 浅色主题切换（跟随系统 + 手动切换，`localStorage` 持久化）。
- 移动端单栏布局 + 抽屉菜单 / 底部导航；快捷键 `/` 聚焦搜索、`Esc` 关闭弹窗。
- 无障碍：键盘焦点可见、aria 标注，并尊重 `prefers-reduced-motion`。
- 相对时间、阅读时长估算、分享复制链接、RSS 入口、页脚运行天数与访客统计。

### 管理后台

- 管理员登录（`#/admin`），数据概览（文章 / 评论 / 留言数、总阅读量、总点赞、运行天数）。
- 文章新建 / 编辑 / 删除：Markdown 工具栏 + 实时预览分屏、字数统计、草稿本地自动保存、封面色选择、标签输入、slug 自动生成。
- 文章支持**草稿 / 发布**状态与**置顶**开关。
- 评论与留言管理（删除）。

### 后端 API 与安全

- 文章 CRUD，支持草稿 / 发布、置顶、阅读量统计、点赞（防重复）。
- 评论嵌套回复（一层）与评论点赞；留言板与留言点赞。
- 标签聚合、全文搜索、归档聚合、站点统计、健康检查。
- RSS 订阅（`/feed.xml`）与站点地图（`/sitemap.xml`）。
- 分页查询；统一 JSON 错误格式；请求日志；优雅关闭。
- 数据层：JSON 文件存储，原子写入（临时文件 + rename）并保留 `.bak` 备份；首次启动自动生成种子数据（示例文章与留言 / 评论），种子初始化幂等。
- 静态文件服务：路径穿越防护、MIME 白名单、ETag / Cache-Control 缓存头、gzip 压缩。

安全设计：

- 管理员密码通过环境变量 `ADMIN_PASSWORD` 注入，运行时以 scrypt 哈希比对，不落盘明文。
- Session 为随机 token + `httpOnly` cookie（`SameSite=Lax`），带过期时间，登出即失效；配合 Origin 检查做 CSRF 防护。
- 登录失败限流（同 IP 多次失败后暂时锁定）；评论 / 留言发表限流（同 IP 10 秒 1 条）。
- 输入校验：必填、字段长度上限、slug 格式；请求体 1 MB 上限。
- XSS 防护：所有用户内容输出前转义；Markdown 渲染先整体转义 HTML 再做语法替换，链接仅允许 `http` / `https` / `mailto` 与站内锚点。

## 快速开始

要求：Node.js **>= 20**。无需安装任何依赖。

```bash
git clone <仓库地址>
cd shuai-blog
npm start
```

启动后访问 <http://localhost:3210> 即可。默认端口为 `3210`，可用环境变量 `PORT` 修改：

```bash
PORT=8080 npm start
```

首次启动时会在 `data/db.json` 生成种子数据（示例文章、留言与评论），之后所有数据都保存在该文件中。

> [!WARNING]
> **管理员默认密码是 `admin123`，上线前必须修改！**
>
> 请务必通过环境变量 `ADMIN_PASSWORD` 设置你自己的强密码后再对外开放访问，例如：
>
> ```bash
> ADMIN_PASSWORD='换成你的强密码' npm start
> ```
>
> 使用默认密码部署到公网，等于把后台拱手让人。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3210` | 服务监听端口 |
| `ADMIN_PASSWORD` | `admin123` | 管理员登录密码，**部署前必须修改**（见上方醒目提醒） |
| `DATA_FILE` | `data/db.json` | 数据文件路径，可指向项目目录外的持久化位置 |
| `SITE_URL` | `http://localhost:3210` | 站点对外访问地址（不带末尾斜杠），用于生成 RSS 与 sitemap 中的绝对链接 |

示例：

```bash
PORT=3210 \
ADMIN_PASSWORD='换成你的强密码' \
DATA_FILE=/var/lib/shuai-blog/db.json \
SITE_URL=https://blog.example.com \
npm start
```

## API 接口

所有接口返回 JSON（`feed.xml` / `sitemap.xml` 除外）；错误响应为统一格式，包含错误信息与对应 HTTP 状态码。标注「管理员」的接口需要先登录（携带 session cookie），未登录返回 `401`。

### 文章

| 方法 | 路径 | 说明 | 需管理员 |
| --- | --- | --- | --- |
| GET | `/api/posts` | 文章列表（分页 `page` / `pageSize`，可按 `tag`、`q` 筛选；置顶优先。未登录仅返回已发布文章，管理员可查看草稿） | 否 |
| POST | `/api/posts` | 新建文章（可设草稿状态与置顶） | 是 |
| GET | `/api/posts/:slug` | 文章详情（含渲染后的 HTML 与目录，阅读量 +1） | 否 |
| PUT | `/api/posts/:slug` | 更新文章（含发布 / 转草稿、置顶 / 取消置顶） | 是 |
| DELETE | `/api/posts/:slug` | 删除文章（同时删除其评论） | 是 |
| POST | `/api/posts/:slug/like` | 文章点赞（防重复） | 否 |

### 评论

| 方法 | 路径 | 说明 | 需管理员 |
| --- | --- | --- | --- |
| GET | `/api/posts/:slug/comments` | 某篇文章的评论列表（含嵌套回复） | 否 |
| POST | `/api/posts/:slug/comments` | 发表评论；带 `parentId` 时为回复（一层嵌套） | 否 |
| POST | `/api/comments/:id/like` | 评论点赞 | 否 |
| DELETE | `/api/comments/:id` | 删除评论 | 是 |

### 留言

| 方法 | 路径 | 说明 | 需管理员 |
| --- | --- | --- | --- |
| GET | `/api/messages` | 留言列表（按时间倒序） | 否 |
| POST | `/api/messages` | 发表留言 | 否 |
| POST | `/api/messages/:id/like` | 留言点赞 | 否 |
| DELETE | `/api/messages/:id` | 删除留言 | 是 |

### 站点与检索

| 方法 | 路径 | 说明 | 需管理员 |
| --- | --- | --- | --- |
| GET | `/api/tags` | 标签聚合（标签名与文章数） | 否 |
| GET | `/api/archive` | 归档聚合（按年月分组） | 否 |
| GET | `/api/search?q=关键词` | 全文搜索（标题 / 摘要 / 正文 / 标签） | 否 |
| GET | `/api/stats` | 站点统计（文章 / 评论 / 留言数、总阅读、总点赞、运行天数、标签） | 否 |
| GET | `/api/health` | 健康检查 | 否 |
| GET | `/feed.xml` | RSS 订阅源 | 否 |
| GET | `/sitemap.xml` | 站点地图 | 否 |

### 认证

| 方法 | 路径 | 说明 | 需管理员 |
| --- | --- | --- | --- |
| POST | `/api/login` | 管理员登录（请求体 `{ "password": "..." }`，成功后下发 session cookie） | 否 |
| POST | `/api/logout` | 登出并使 session 失效 | 否 |
| GET | `/api/me` | 查询当前登录状态（`{ "admin": true/false }`） | 否 |

## 目录结构

```text
shuai-blog/
├── server.js            # 入口：组装 src/*，启动 HTTP 服务
├── package.json
├── LICENSE
├── README.md
├── docs/
│   └── DESIGN.md        # 设计方案
├── src/
│   ├── store.js         # JSON 数据层（原子写入、.bak 备份、种子初始化）
│   ├── seed.js          # 种子文章 / 留言 / 评论
│   ├── auth.js          # 密码哈希（scrypt）与 session
│   ├── api.js           # REST 路由
│   └── markdown.js      # 安全 Markdown 渲染
├── public/
│   ├── index.html       # SPA 壳
│   ├── favicon.svg
│   ├── css/
│   │   └── style.css
│   └── js/
│       ├── app.js       # 路由与页面
│       └── markdown.js  # 前端 Markdown 渲染（与服务端同逻辑）
└── data/
    └── db.json          # 运行时数据（不提交到仓库，见 .gitignore）
```

## 部署说明

任意能运行 Node.js >= 20 的服务器即可部署，无需数据库与构建工具：

```bash
git clone <仓库地址>
cd shuai-blog
ADMIN_PASSWORD='换成你的强密码' SITE_URL=https://blog.example.com npm start
```

建议：

- **进程守护**：用 systemd、pm2 或容器等方式托管进程，崩溃自动重启；环境变量通过服务配置注入，不要把密码写进代码或提交到仓库。
- **反向代理与 HTTPS**：生产环境建议在前面放 Nginx / Caddy 等反向代理，由代理终止 TLS 并转发到本机 `PORT`；同时把 `SITE_URL` 设为对外 HTTPS 地址，保证 RSS 与 sitemap 链接正确。注意登录 cookie 在 HTTPS 下更安全，不要在公网以明文 HTTP 暴露后台。
- **数据备份**：全部数据都在 `data/db.json`（或 `DATA_FILE` 指向的文件），备份就是拷贝这一个文件；写入时还会生成 `.bak` 备份。建议用定时任务把该文件同步到异地（如对象存储或另一台机器），恢复时放回原路径重启即可。若用容器部署，记得把数据目录挂载为持久卷。
- **端口与防火墙**：只对外开放反向代理的 80 / 443，Node 端口仅监听本机或内网。

## 设计说明

视觉语言为「奶油焦糖柔光玻璃」（Soft Glassmorphism 暖色版），营造秋日咖啡馆般的温暖治愈感：

- **底色与光斑**：背景奶油米白 `#FFF8F0`，其上焦糖 `#D9A05B` / 杏 `#F2C894` / 奶茶 / 浅陶土色光斑以 `blur(80px)` 缓慢漂移，叠加细腻噪点纹理。
- **文字与强调色**：主文字深棕 `#3E2A1E`，次文字为其 60% 透明度；强调色为焦糖渐变 `#E8A85C → #C97B3D`，克制地用于主按钮（胶囊形）、选中态与点赞激活。
- **玻璃卡片**：`rgba(255,252,247,.55)` 半透底 + `backdrop-filter: blur(18px) saturate(150%)`，1px 高光描边，圆角 20–24px，暖色柔影 `0 8px 32px rgba(180,120,60,.15)`。
- **文章封面**：纸色轮换（奶油黄 `#FFF3D6`、杏 `#FDEBD3`、浅焦糖 `#F5DFC0`、奶茶粉 `#F9E2D0`），深棕粗体大字标题、焦糖荧光笔高亮关键词、淡方格纹理。
- **布局**：瀑布流双列错落网格、悬浮胶囊玻璃导航、标签半透明小胶囊；移动端单栏 + 底部导航。
- **字体排版**：标题 700–800 字重、字距 `-0.02em`；正文 15–16px、行高 1.75；图标全部为内联 SVG（stroke 风格），不用 emoji。
- **深色主题**：深咖啡底 `#211712` + 焦糖 / 琥珀光晕，玻璃卡片 `rgba(255,240,225,.07)`，通过 CSS 变量切换并带过渡动画。
- **动效**：卡片入场上浮淡入、悬停上抬 -4px 与封面微缩放、页面切换淡入；`prefers-reduced-motion` 时自动降级。

更完整的设计方案见 [docs/DESIGN.md](docs/DESIGN.md)。

## 开源协议

本项目以 [MIT License](LICENSE) 开源，版权归 1253gege 所有（2026）。你可以自由使用、修改与分发，只需保留版权与许可声明。
