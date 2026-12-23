# Blog Agent 指南

## 技术栈

| Category   | Technology                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------ |
| Framework  | [Astro](https://astro.build/)                                                              |
| Styling    | [Tailwind](https://tailwindcss.com)                                                        |
| Components | Astro components, local UI variants, local Lucide icon sprite                              |
| Content    | [MDX](https://mdxjs.com/)                                                                  |
| Codeblocks | [Expressive Code](https://expressive-code.com/), [Shiki](https://github.com/shikijs/shiki) |

## 常用命令

```bash
pnpm install        # 安装依赖
pnpm dev            # 启动开发服务器 (localhost:1234)
pnpm build          # 类型检查并构建项目
pnpm preview        # 预览构建后的项目
pnpm test:search    # 构建后验证真实 Pagefind 索引的搜索相关性
pnpm prettier       # 格式化所有文件
```

升级 Astro 时，同步检查 `@astrojs/markdown-remark` 是否满足其 peer dependency 范围，并验证内部类型兼容；当前固定为与 Astro 7.3.3 同批发布的 7.3.1。
`pnpm-workspace.yaml` 统一固定 `@types/hast` 为 3.0.4，避免 Astro 与 rehype 插件使用不兼容的 HAST 类型。

## 项目结构

- `src/consts.ts` - 站点配置、导航链接、社交链接
- `src/styles/global.css` - 全局样式，颜色定义（OKLCH 格式，兼容 shadcn/ui token 约定）
- `src/content/blog/` - 博客文章（MDX 格式）
- `src/content/references.bib` - 全局 BibTeX 文献库，博客文中引用统一从这里读取
- `src/content/authors/` - 作者信息
- `src/content/projects/` - 项目信息
- `src/components/` - Astro 组件，本地图标与基础 UI 变体
- `src/pages/` - 页面路由

## 顶部导航

- 顶部保留书单、流觞杯盏图标入口（`/tags`），并提供 RSS、GitHub、LinkedIn 图标入口；首页承担文章列表入口，不再显示“文章”导航。窄屏隐藏站点名称、使用搜索图标，保留社交入口与主题切换。社交地址复用 `SOCIAL_LINKS`。页尾仅保留居中的版权文字，不再重复展示社交图标。

## 环境光影特效

- 由 `src/components/DappledLight.astro`、`src/styles/dappled-light.css` 和 `src/lib/dappled-canopy.ts` 提供，挂载在 `Layout.astro` 并拆分为底层环境光（`.dappled-light`，`z-0`，`transition:persist="dappled-light"`）与前景投影层（`.dappled-cast`，`z-55`，`pointer-events: none`，`transition:persist="dappled-cast"`，位于预览弹窗 `z-60` 与搜索弹窗之下），使近景影自然落过封面与顶栏右上角而无硬切边；仅渲染当前 `data-theme` 对应的场景，响应 `prefers-reduced-motion: reduce`、后台标签页休眠与打印隐藏。
- 顶栏 `.site-header::before` 使用底部与宽屏两侧羽化的磨砂层替代全宽硬边背景，避免在顶部截断树影与枯枝。
- 浅色模式为日漫晴朗蓝灰午后树影：远景使用预烘焙的 `public/static/ambient/canopy-light-far.webp` 并配静态阅读保护层（`.dappled-reading-veil`）；近景由 Canvas 2D 引擎（`dappled-canopy.ts`，双离屏缓冲融合重叠叶影，前景 `mix-blend-mode: multiply`）驱动每片叶子独立弹簧-阻尼拍动与局部微风团，主枝仅在偶发阵风波前掠过时小幅轻摆，前景层在居中 `max-w-3xl` 边界内柔和淡出以保护正文阅读。
- 深色模式为雪夜明月枯枝投影与轻雪飘落，使用预烘焙柔焦的 `public/static/ambient/branches-dark-{near,far,cast}.webp`；枯枝平时静止，仅在偶发泊松间隔冬风时通过 Web Animations API 做纯 GPU `transform` 小幅慢摆，落雪用径向渐变柔和度替代运行时 `filter: blur()`。

## 路由行为

- `/` 首批展示 5 篇父文章（`SITE.recentPostCount`），距离底部约 1.5 屏（至少 800px）时按同样数量追加；后续卡片存于 HTML template，插入列表后懒加载封面。列表使用固定间距，避免追加时改变已有文章的位置；站内返回首页时恢复已展开的列表，供路由恢复滚动位置；无 JavaScript 时提供文章归档入口。

- `/blog` 不分页，按年份列出全部父文章。
- 子文章保留独立 URL，但阅读页会连续渲染同一父文章下的父文和全部子文章，并在滚动时同步 URL。

## 搜索说明

- 桌面和手机统一使用 Pagefind 官方 Component UI 搜索弹窗，入口在 `NavSearch.astro`，弹窗和 Astro 页面切换适配在 `SearchModal.astro`。支持 ⌘K / Ctrl+K；手机入口仅显示图标。`src/styles/search.css` 将官方 CSS 变量映射到站点主题，随 `data-theme` 切换。搜索结果按文章分组，以细分隔线区分文章；章节使用缩进、左侧细线和较小字号，不使用独立卡片边框或装饰图标，保留键盘焦点提示与至少 44px 的章节点击区域。
- `/search?q=关键词` 保留为兼容入口，进入后自动打开同一弹窗并同步输入框与搜索结果；结果不截断，首屏结果同帧即时渲染，其余结果按需懒加载。
- 构建时由 `src/plugins/search-index.ts` 遍历启用 `pagefind`（无 `data-pagefind-ignore`）的页面，提取标题、日期与章节正文生成单文件索引 `dist/search/index.json`（开发模式同步从 `dist/search/index.json` 提供）。`src/lib/search-engine.ts` 随 `SearchModal.astro` 直接打入带内容哈希的 Vite bundle，通过带构建版本号的 `/search/index.json?v=...` 单次拉取索引并常驻内存，彻底避免未哈希外部脚本的浏览器/CDN 缓存失配；在页面空闲及触发按钮悬停/按下时提前预加载。
- `src/lib/search-engine.ts` 在内存中同步完成完整词匹配、排序、章节匹配与 `<mark>` 摘要高亮：连续中文作为一个词组，中英文交界、空格和标点分开，所有词都须出现在标题或正文中；标题包含全部查询词的结果优先，英文忽略大小写。
- `pnpm build && pnpm test:search` （CI 同样执行）使用构建后的真实索引验证中文短词、长词、中英混合、不存在词、英文、空查询、摘要高亮、章节锚点以及毫秒级输入响应。
- Component UI 固定为 1.6.0，使用其输入法按键保护和组件卸载清理；额外拦截组合输入期间的中间 input 事件，选字结束或普通输入时跳过防抖直接同步触发内存搜索，索引就绪后不触发 `loading` 清屏与骨架屏闪烁，实现随输入毫秒级更新。搜索结果链接使用 Astro 的站内导航，切页前关闭弹窗。

## 博客文章 Frontmatter

```yml
---
title: 'Your Post Title'        # 必填，≤60 字符
description: 'A brief desc'     # 必填，≤155 字符
date: 2024-01-01               # 必填，YYYY-MM-DD 格式
tags: ['tag1', 'tag2']         # 可选
imageWithText: 'images/cover.png'    # 可选，带标题的封面图（用于社交分享 OG image）
imageWithoutText: 'images/cover.png' # 可选，纯图片封面（用于博客卡片显示）
imageDark: 'images/cover-literary-dark.webp' # 可选，深色主题下的展示封面
authors: ['author-id']         # 必填，对应 authors/ 下的文件名
draft: false                   # 可选，默认 false
order: 0                       # 可选，同日期子文章排序
---
```

> **双封面图片说明：** 可以只提供其中一个字段。博客卡片优先显示 `imageWithoutText`，社交分享优先使用 `imageWithText`。

封面使用浅色背景、无标题文字的原创插画，横向构图接近 1200:630。逐篇从正文的独特细节、原理或矛盾确定意象，并选择合适的媒介、构图和配色，避免统一的几何图标模板。优先保留作品的文学艺术气质，不强制转换为 SVG。

封面存放在文章目录下的 `images/`，通过 `imageWithoutText` 引用；新生成的封面通常使用 `cover-literary.webp`，选定的 PNG 原图也可保留。若同时配置 `imageWithText`，应同步确认社交分享使用的封面。正文中的原有图片保留。每篇封面的构思和 imagegen 提示词记录在 `docs/cover-art-direction.json`。

深色封面通过 `imageDark` 引用，与原封面保持主体、构图和媒介质感一致，逐篇调整背景、配色与光照，避免大面积高亮。文件使用 `images/cover-literary-dark.webp`；构思、提示词和源文件记录在 `docs/cover-art-direction.json` 对应条目的 `dark` 中。`CoverImage.astro` 在列表和阅读页按 `data-theme` 切换封面，未配置时沿用原封面；社交分享仍使用原有浅色封面优先级。

### 标签体系

博客标签保持收缩、低心智负担。当前可用标签为：

`AI`、`统计学`、`编程`、`开源`、`项目`、`文学`、`论文`、`书评`、`菜谱`、`随笔`

每篇文章通常使用 1-2 个标签，优先描述文章主题；不要重新引入 `生活`、`笔记`、`工程`、`教程`、`回忆` 等过泛标签。

## 代码展示

代码块在 `astro.config.ts` 中统一配置 Expressive Code：使用Shiki 内置的 `gruvbox-light-medium` 和 `gruvbox-dark-medium` 主题、14px 等宽字体、1.65 行高，默认隐藏行号与终端窗口装饰，保留文件名标题、复制、折叠和自动换行。需要行号的代码块可显式添加 `showLineNumbers`。`src/styles/global.css` 设置上下细分隔线并重置代码字距；行内代码仍使用 Shiki 的 GitHub 主题。

代码块默认不限制高度，长代码随文章完整展开，不产生内部纵向滚动。完整实现、日志或长输出可按需显式配置折叠。

## 论文伪代码

论文伪代码直接写入文章的 `latex-algorithm` fenced code block，内容使用 `algorithmic` 语法；完整算法可加 `algorithm` 环境和 `\caption`，需要指定编号时使用 `\setcounter{algorithm}{1}`。截图转录保持原文语言、措辞、符号不变。

`src/plugins/rehype-latex-algorithm.ts` 在代码高亮之前将代码块通过 Tectonic → PDF → Poppler 编译为内联 SVG。无需维护独立 `.tex` / `.svg` 文件；临时目录始终清理，仅有进程内缓存。统一使用 12pt Times 排版、17px 显示字号，完整算法固定宽度，片段使用 `varwidth` 收紧画布。整体居中，小屏横向滚动，深色模式反色。SVG 字形 ID 按文章和出现位置隔离。

本地开发和构建需安装 Tectonic 与 Poppler（`pdftocairo`），也可通过 `TECTONIC`、`PDFTOCAIRO` 环境变量指定路径。首次编译可能下载 TeX 宏包；CI 与部署通过 `.github/actions/setup-latex` 安装工具。编译失败会阻止构建。`pnpm test:latex` 验证编译、字形隔离、内存缓存和临时文件清理。原截图保留用于核对。

## 数学公式渲染

正文行内和块级公式统一通过官方 `rehype-mathjax/svg` 使用 MathJax 3，在开发和构建时生成内联 SVG。仍用 `$...$` 和 `$$...$$` 编写，公式源码保持不变；AMS 环境自动编号。SVG 不使用共享字形 ID，避免父子文章连续阅读时发生引用冲突。无需浏览器加载 MathJax、KaTeX 样式或本地 TeX 编译工具，也不产生独立公式 SVG 文件。伪代码继续使用上面的 LaTeX → SVG 工作流。


## 文献引用

博客文章支持使用 Pandoc 风格的 citation 语法来引用全局 BibTeX 文献库中的条目：

```md
这是一个引用 [@cite_key]。
```

这类引用会直接按脚注（footnote）形式渲染到文章末尾。


## 作者 Frontmatter

```yml
---
name: 'Author Name'           # 必填
pronouns: 'he/him'            # 可选
avatar: 'url or /path'        # 必填，URL 或/开头的路径
bio: 'Short bio'              # 可选
mail: 'email@example.com'     # 可选
website: 'https://...'        # 可选
github: 'https://github.com/...'  # 可选
twitter: 'https://twitter.com/...' # 可选
linkedin: 'https://...'       # 可选
discord: 'https://...'        # 可选
---
```

## 图片规范

### 图片引用

博客文章中的图片必须使用 **Markdown 语法**，不能使用 HTML `<img>` 标签（Astro content 目录中 HTML 标签无法正确解析本地相对路径）。

```markdown
<!-- ✅ 正确 -->
![图片描述](./images/example.png)

<!-- ❌ 错误 - 图片无法显示 -->
<img src="./images/example.png" alt="图片描述" />
```

### 图片存放位置

图片应存放在对应博客文章目录下的 `images/` 文件夹中：

```
src/content/blog/2024/my-post/
├── index.md
└── images/
    └── example.png
```

### 图片说明（Caption）

图片说明使用 **紧跟图片的斜体文字** 格式，CSS 会自动将其渲染为居中、小字号、淡色的说明文字样式。

**格式要求：**

1. 图片说明必须紧跟在图片后的下一行
2. 使用 Markdown 斜体语法 `*说明文字*`
3. 说明文字独占一行

**示例：**

```markdown
![GPT 模型的内部构造](./images/nano_gpt_viz_qkv.png)
*From [bbycroft.net/llm](https://bbycroft.net/llm)*

![大脑与人工神经网络](./images/brain_and_ann.png)
*人工神经网络是受大脑工作方式激发的模型 - From [Super Study Guide](https://superstudy.guide/)*
```

**渲染效果：** 图片说明会自动居中显示，字体变小，颜色变淡，与正文形成视觉区分。


### 图片尺寸限制

CSS 已设置图片的最大尺寸限制：
- 最大宽度：`min(100%, 500px)`
- 最大高度：`600px`

图片会自动缩放并保持比例（`object-fit: contain`）。

## Git 提交规范

使用 [Conventional Commits](https://www.conventionalcommits.org/) 格式：

```
<type>: <description>

[optional body]
```

### 常用 type

| Type       | 用途               |
| ---------- | ------------------ |
| `feat`     | 新功能             |
| `fix`      | 修复 Bug           |
| `docs`     | 文档变更           |
| `style`    | 样式调整（非逻辑） |
| `refactor` | 重构               |
| `chore`    | 构建/工具链变更     |
| `content`  | 博客文章内容变更    |

### 示例

```bash
git commit -m "feat: add footnote tooltip on hover"
git commit -m "fix: correct image path in blog post"
git commit -m "content: add new blog post about KV cache"
git commit -m "style: adjust footnote badge sizing"
```

## PR 工作流

使用 `gh` CLI 创建 PR：

```bash
# 1. 创建分支
git checkout -b feat/my-feature

# 2. 提交变更
git add .
git commit -m "feat: description of changes"

# 3. 推送分支
git push --set-upstream origin feat/my-feature

# 4. 创建 PR
gh pr create --title "feat: description of changes" --body "## Changes
- Change 1
- Change 2" --base master
```

### 分支命名

- `feat/xxx` — 新功能
- `fix/xxx` — Bug 修复
- `docs/xxx` — 文档
- `style/xxx` — 样式
- `content/xxx` — 博客内容

## 注意事项

⚠️ **保持 AGENTS.md 同步：** 当项目结构、配置、规范等发生变更时，请及时更新本文件，以确保文档始终反映项目的最新状态。
