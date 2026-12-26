# Shuai's Blog 设计方案

## 定位
个人博客 + 留言板，零依赖全栈：Node 24 内置模块后端（node:http/crypto/fs），原生 JS SPA 前端，无构建步骤，`npm start` 即运行。

## 视觉：柔光玻璃 Soft Glassmorphism
- 背景：浅色基底上粉/紫/蓝多层 radial 光晕 blobs 缓慢漂移（CSS keyframes），叠加 SVG 噪点纹理。
- 卡片：backdrop-filter: blur(18px) saturate(160%)，半透明白底，1px 高光描边（linear-gradient border 模拟），圆角 24–28px，多层柔和阴影。
- 深色主题：深蓝紫底（#0d1026 系）+ 半透明深色玻璃，CSS 变量切换；支持跟随系统与手动切换，localStorage 持久化。
- 字体：系统字体栈 + 等宽代码字体；大标题字重 800、字距收紧。
- 动效：卡片入场上浮淡入、悬停上抬与光晕增强、页面切换淡入、打字机副标题、阅读进度条、按钮微缩放。尊重 prefers-reduced-motion。
- 图标：全部内联 SVG（stroke 风格），不用 emoji。favicon 为 SVG 渐变圆角方块 + S 字母。
- 响应式：桌面双栏（主内容 + 侧栏）、移动端单栏 + 底部导航。

## 页面（SPA 路由，hash 路由）
- `#/` 首页：Hero（头像渐变 S、标题、打字机副标题、GitHub 链接、统计数字）、标签筛选、搜索、文章卡片流、加载更多；侧栏：关于卡、标签云、热门文章。
- `#/post/:slug` 文章详情：封面渐变头图、Markdown 渲染、TOC 目录滚动高亮、阅读进度条、点赞、评论列表与发表、上一篇/下一篇。
- `#/archive` 归档：按年月分组时间线。
- `#/guestbook` 留言板：留言表单、留言墙卡片、点赞。
- `#/about` 关于：个人介绍、技能标签、联系方式。
- `#/admin` 后台：登录、数据概览、文章新建/编辑/删除（Markdown 编辑 + 实时预览）、评论/留言管理删除。

## 后端 API
见 README。数据存 data/db.json（原子写入：临时文件 + rename），首次启动从 src/seed.js 生成种子（4 篇中文示例文章 + 示例留言/评论）。

## 安全
- 管理员密码：环境变量 ADMIN_PASSWORD（默认 admin123，README 强提醒修改），运行时 scrypt 哈希比对，不落盘明文。
- Session：随机 32 字节 token，内存 Map + httpOnly cookie（SameSite=Lax），登出失效。
- 输入校验：字段长度上限、必填、slug 格式；请求体 1MB 上限。
- XSS：所有用户内容输出前转义；Markdown 渲染先整体转义 HTML 再做语法替换，链接仅允许 http/https/mailto 与站内锚点。
- 限流：同 IP 发表评论/留言 10 秒 1 条、登录失败退避计数。
- 静态文件：路径穿越防护、MIME 白名单、缓存头。

## 目录
```
server.js          入口（组装 src/*）
src/store.js       JSON 数据层（原子写、种子初始化）
src/seed.js        种子文章/留言
src/auth.js        密码哈希与 session
src/api.js         REST 路由
src/markdown.js    安全 Markdown 渲染（服务端也可复用；前端有一份同逻辑）
public/index.html  SPA 壳
public/css/style.css
public/js/app.js   路由与页面
public/js/markdown.js
public/favicon.svg
data/db.json       运行时数据（不提交）
```

## 配色定版：奶油焦糖暖色系（覆盖上文粉紫蓝）
温暖治愈秋日咖啡馆感。设计语言参考小红书爆款 UI 的瀑布流/纸感卡片与玻璃拟态共性（注：为设计参考参数，非小红书站内实测数据）。
- 背景奶油米白 #FFF8F0；光斑焦糖 #D9A05B / 杏 #F2C894 / 奶茶 / 浅陶土，blur(80px) 缓慢漂移。
- 主文字深棕 #3E2A1E；次文字 rgba(62,42,30,.6)；强调焦糖渐变 #E8A85C→#C97B3D，仅用于主按钮（胶囊 999px）/选中态/点赞激活，面积克制。
- 玻璃卡片 rgba(255,252,247,.55)，backdrop blur(18px) saturate(150%)，高光边 rgba(255,255,255,.7)，圆角 20–24px，暖影 0 8px 32px rgba(180,120,60,.15)。
- 文章封面纸色轮换：奶油黄 #FFF3D6、杏 #FDEBD3、浅焦糖 #F5DFC0、奶茶粉 #F9E2D0；深棕粗体大字标题、焦糖荧光笔高亮关键词、淡方格纹（14px、5% 墨色）。
- 瀑布流双列错落网格（CSS columns 或 grid row span，高度随内容）；悬浮胶囊玻璃导航；标签半透明小胶囊。
- 标题 700–800 字重 letter-spacing -0.02em；正文 15–16px 行高 1.75；数字圆润字体栈。
- 深色主题：深咖啡底 #211712 + 焦糖/琥珀光晕，玻璃卡片 rgba(255,240,225,.07)。
- 动效：卡片 hover 上浮 -4px + 封面微缩放、滚动淡入上移、光斑漂移、主题切换过渡；prefers-reduced-motion 降级；玻璃上文字对比度达标。

## 功能完整清单
前端页面：首页、文章列表（瀑布流）、文章详情、归档、标签页、留言板、关于、搜索结果、404、管理员登录、后台仪表盘/文章管理/编辑器/评论留言管理。
交互：打字机副标题、IntersectionObserver 滚动淡入、导航滚动玻璃加深、回到顶部、阅读进度条、TOC 滚动高亮+平滑滚动、代码块复制按钮、图片 lightbox、点赞心跳动画、提交即时插入+toast、表单校验、骨架屏、空状态、加载更多、搜索防抖+高亮、标签筛选、主题切换、移动端抽屉菜单、快捷键（/ 聚焦搜索、Esc 关弹窗）、无障碍焦点/aria。
编辑器：Markdown 工具栏、实时预览分屏、字数统计、草稿 localStorage 自动保存、封面色选择、标签输入、slug 自动生成、发布/草稿、置顶开关。
细节：相对时间、阅读时长、上一篇/下一篇、相关推荐、分享复制链接、RSS 入口、页脚运行天数、访客统计。
后端：文章 CRUD+草稿/发布+置顶+阅读量+点赞防重复（cookie/IP）、评论嵌套回复一层、留言板、标签聚合、全文搜索、归档聚合、统计、/feed.xml RSS、/sitemap.xml、/api/health；scrypt 密码、session 过期、登录限流、SameSite+Origin CSRF 防护；XSS 转义、校验、限流、统一错误、日志、原子写+.bak 备份、种子幂等、优雅关闭；静态 ETag/Cache-Control、gzip、分页。
