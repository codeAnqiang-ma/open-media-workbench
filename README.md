# 自媒体工作台

一个人做视频，文稿、素材、成片、封面和发布资料会散在很多文件夹里。自媒体工作台把它们放到一个网页里：打开就能看到每条视频做到哪一步、下一步该做什么。

工作台在自己的电脑上运行，视频文件都留在本机。需要动手剪辑、做封面或者填写发布页面时，它会写好要求，复制给 WorkBuddy 这类 AI 助手就能继续做。

## 能做什么

| 页面 | 用来做什么 |
|---|---|
| 全部视频 | 按文件夹里的内容，显示每条视频的文稿、素材、剪辑、检查、封面、发布、复盘进度 |
| 素材库 | 把每条视频用过的素材集中到一起，按画面内容搜索 |
| 特效库 | 直接播放文件夹里的 HyperFrames 特效，按动作和类别查找，选中以后写好使用要求交给 AI 助手 |
| 成片检查 | 找出黑屏、白屏、静止画面、没有声音的地方、破音，以及字幕里的错别字和违禁词 |
| 封面 | 查看封面在抖音、小红书、B 站等平台上的显示效果，提示还缺哪种比例 |
| 发布 | 为每个平台准备标题、简介、话题、视频和封面，核对字数，记录发布结果 |
| 数据复盘 | 导入抖音导出的作品数据，查看观众离开那一秒的画面，记下经验供下一条视频使用 |

已经有 HyperFrames 动画工程的视频，可以直接在工作台里打开时间线继续修改。

## 安装

### 交给 WorkBuddy 安装

把下面这句话发给 WorkBuddy：

> 帮我安装这个开源的自媒体工作台，https://github.com/codeAnqiang-ma/open-media-workbench ，按 README 里的一键安装来做，装好以后打开。

AI 助手运行安装脚本时，脚本只安装，不打开。安装完成后，用后台任务运行 `omw workbench open --workspace <视频文件夹>` 并保持运行，再打开 http://localhost:3031/?mode=workbench 。

### 一键安装

macOS 打开“终端”，运行：

```bash
curl -fsSL https://raw.githubusercontent.com/codeAnqiang-ma/open-media-workbench/main/install.sh | bash
```

Windows 打开 PowerShell，运行：

```powershell
irm https://raw.githubusercontent.com/codeAnqiang-ma/open-media-workbench/main/install.ps1 | iex
```

脚本会检查 Node.js 和 FFmpeg，缺少时用 Homebrew 或 winget 安装，再安装工作台。在终端中运行时，安装完会在浏览器中打开。视频默认放在 `~/Movies/AI剪辑项目`（Windows 是 `视频\AI剪辑项目`），文件夹不存在时会自动新建。

### 再次打开

```bash
omw workbench open --workspace ~/Movies/AI剪辑项目
```

`--workspace` 后面是存放所有视频的文件夹，可以换成自己的位置。工作台的地址是 http://localhost:3031/?mode=workbench 。需要更新时，再运行一次一键安装。

## 文件夹怎么放

每条视频一个文件夹，里面按用途分开：

```
AI剪辑项目/
├── 空气炸锅为什么没有油也能炸/
│   ├── 01_原始素材/      文稿、拍摄的视频、图片
│   ├── 02_过程文件/
│   ├── 03_动画工程/      HyperFrames 工程
│   ├── 04_导出成片/      成片、字幕、封面
│   └── 视频信息.json     标题、类型和各平台的发布资料
├── 素材库/               几条视频共用的素材
├── 特效库/               下载的特效库和自己做的特效
└── 工作台数据/           剪辑规范、复盘经验、素材说明、设置
```

在工作台里新建视频时，这些文件夹会自动建好。以前做的视频，把整个文件夹放进来就能识别。工作台不会修改、移动或删除已有的素材和成片。

## 大模型（可以不填）

在“设置”里填写大模型的接口地址、模型名称和密钥以后，可以直接在工作台里检查字幕错别字、写各平台的发布资料、给素材写画面说明。默认填的是 DeepSeek，其他兼容 OpenAI 接口的服务也可以使用。看画面需要支持图片的模型。

使用这三项功能时，字幕、文稿或素材画面会发给所填的服务。密钥只保存在本机的 `~/.config/open-media-workbench/model.json`，不会写进视频文件夹。不填写时，把要求复制给 WorkBuddy 也能完成同样的工作。

## 发布

工作台不会替人发布作品。它准备好资料和要求，由 WorkBuddy 操作浏览器填写发布页面，填完停下来，核对和单击“发布”由本人完成。各平台对自动化操作有自己的规则，使用前先了解，不要用它批量发布或回复评论。

## 命令

```bash
omw workbench open --workspace <文件夹>      # 打开工作台
omw workbench status --json                  # 查看每条视频的进度
omw assets scan --json                       # 更新素材库
omw assets search "海边" --json              # 按画面搜索素材
omw audit 成片.mp4 --srt 字幕.srt --json     # 检查一条成片
```

除 `open` 以外，都可以加上 `--json` 供 AI 助手读取。没有写 `--workspace` 时，使用当前文件夹。

## 修改工作台

工作台的代码在 `packages/studio-server/src/workbench/`（读取文件、检查视频）、`packages/studio/src/components/workbench/`（页面）和 `packages/cli/src/commands/`（命令）。需要 [Bun](https://bun.sh/)。

```bash
bun install
bun run build              # 第一次完整编译
bun run workbench:build    # 之后只编译工作台
bun run workbench:test
bun run workbench:pack     # 生成安装包 release/open-media-workbench.tgz
```

## 许可

采用 [Apache License 2.0](./LICENSE)。工作台基于 HeyGen 开源的 [HyperFrames](https://github.com/heygen-com/hyperframes) 改造，保留了它的时间线编辑器和渲染功能，默认关闭了它的使用统计和自动更新。改动说明见 [NOTICE](./NOTICE)，第三方组件见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

本项目与 HeyGen、抖音、小红书、腾讯等公司没有隶属关系。
