<p align="center"><img src="public/favicon.svg" width="72" height="72" alt=""></p>

<h1 align="center">ZeroLaTeX</h1>

<p align="center">用拼音或英文打出 LaTeX 公式：边打边出候选，所见即所得。<br>
<a href="README.md">English</a></p>

<h3 align="center">在线使用：<a href="https://zerolatex.com">zerolatex.com</a></h3>

<p align="center"><a href="https://zerolatex.com"><img src="docs/screenshot.zh-CN.png" width="800" alt="编辑器截图：在公式后打 jifen，弹出积分、分数、定积分等候选"></a></p>

LaTeX 是论文、作业和网页里写数学公式的通用方式，但写它得记住命令名：`\sqrt`、`\partial`、`\mathbb`、`\begin{pmatrix}`。ZeroLaTeX 让你直接打符号的名字（"根号""积分""矩阵"），从候选里选，公式边打边显示。写完复制 LaTeX 或 MathML 即可。

拼音可以直接打，不用切换输入法：全拼（`genhao`）、首字母（`gh`）或两者之间（`genh`）都行。

## 能做什么

- **模糊查找**：`genhao`、`gh`、`sqrt`、`root` 都能找到根号。拼音全拼、首字母、汉字、中英文名称、关联词和 LaTeX 命令名都能用，打错一个字母也能找到。常用的排在前面，你选得多的会慢慢往前调。词库约 1100 条。
- **套用到选中内容**：先选中一段，再选"根号"，它就进根号；选"平方"会在需要时自动加括号。
- **矩阵和多行公式**：悬浮按钮加删行列、换括号、换对齐方式；新行打出 `=` 等关系符时自动对齐。
- **格式**：字体、文字颜色、背景色；文本模式用来在公式里写普通文字（包括中文）。
- **源码双向同步**：下方的 LaTeX 可以直接改；光标所在的部分在两边联动高亮。源码排版可调（易读或紧凑、缩进、对齐各行的 `&`）。
- **复制**：复制 LaTeX（可选包上 `$…$`、`$$…$$` 或 `\[…\]`）或 MathML。没填的空位只在编辑时显示为方框，复制出去的内容里没有它们。
- 中文 / 英文界面（跟随浏览器语言），浅色 / 深色主题。当前公式、设置和调频记录只保存在浏览器里，不上传。

## 常用按键

| 按键 | 作用 |
|---|---|
| <kbd>空格</kbd> 或数字 | 选中候选 |
| <kbd>回车</kbd> | 已打的字母原样进入公式 |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>PgUp</kbd> <kbd>PgDn</kbd> | 切换候选、翻页 |
| <kbd>Esc</kbd> | 取消 |
| <kbd>Shift</kbd>+<kbd>Enter</kbd> | 换行（多行公式） |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> · <kbd>Ctrl</kbd>+<kbd>,</kbd> | 矩阵加一行 · 加一列 |
| <kbd>"</kbd> | 切换文本模式 |
| <kbd>Ctrl</kbd>+<kbd>'</kbd> | 开关候选框 |

完整说明在页面右上角的"使用说明"里。

## 已知限制

- 打拼音查找时请用英文输入状态：中文输入法开着时，字母会先交给输入法。要在公式里写中文，打开文本模式后照常用输入法。
- 先选字体（如"粗体"）再往空位里打字，打进去的字不会保留字体。先打字，再选中它设字体即可。
- 主要按桌面浏览器和实体键盘设计，手机上能用，但体验没有专门打磨过。

## 反馈手机输入法问题

手机输入法（特别是第三方输入法）发出的按键事件各不相同。如果遇到打一个字母出来两个、字母丢失之类的问题，请打开 [zerolatex.com/?keylog](https://zerolatex.com/?keylog)。页面底部会出现一个记录框，按顺序列出公式区收到的按键、输入和组字事件。复现一次问题，点"复制记录"，把内容连同输入法名称贴到一个[新的 issue](https://github.com/LaphaeL12304/ZeroLaTeX/issues) 里。记录里只有这些事件和浏览器标识（User-Agent），页面不会把它发到任何地方。

## 词库数据

常用度来自公开数据集中命令的出现次数；少量读法短词（如"分之""次方"）来自公式朗读数据集。仓库只包含统计结果和这些短词，不包含数据集本身。

| 数据集 | 许可 | 用途 |
|---|---|---|
| [im2latex-100k](https://zenodo.org/records/56198) | CC0 1.0 | 命令和固定搭配的出现频率 |
| [LaTeX formulae from English Wikipedia](https://zenodo.org/records/23421825) | CC BY 4.0 | 命令和固定搭配的出现频率 |
| [FormulaSpeech](https://huggingface.co/datasets/Stephen-Lee/FormulaSpeech_datasets) 中的 SciFormula | Apache 2.0 | 公式的中英文朗读读法 |

SciFormula 的作者请求引用：

```bibtex
@inproceedings{li2026improving,
  title     = {Improving Scientific Formula Verbalization in Large Speech Language Models for Accessible Learning},
  author    = {Li, Xueyi and Liu, Tianqiao and Liu, Zitao and Guo, Teng and Wu, Yongdong},
  booktitle = {Proceedings of the 35th International Joint Conference on Artificial Intelligence},
  month     = {August},
  year      = {2026},
  address   = {Bremen, Germany}
}
```

## 开发者文档（英文）

- [docs/development.md](docs/development.md)：本地运行、测试、目录结构。
- [docs/how-it-works.md](docs/how-it-works.md)：匹配、排序和编辑是怎么做的，以及排序效果怎么评测。
- [pipeline/README.md](pipeline/README.md)：词库是怎么建出来的。

## 致谢与许可

- 公式编辑基于 [MathLive](https://github.com/arnog/mathlive)（MIT），及随它分发的 KaTeX 字体（SIL OFL 1.1，许可写在字体文件内）。构建时会生成 `licenses.txt`，列出打包进去的依赖的许可，页脚有链接。
- 构建词库时用 [pinyin-pro](https://github.com/zh-lx/pinyin-pro)（MIT）生成拼音。
- 本项目的代码和词库以 [MIT 许可](LICENSE) 发布。

本项目有 AI 工具参与构建：大部分代码借助 Claude（Claude Code）编写，词库中的名称和关联词大部分由 DeepSeek 和 Claude 生成，经人工抽查。
