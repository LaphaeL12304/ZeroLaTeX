# 词库流水线

编辑器用到的词库在仓库根目录的 `dict/` 下：

| 文件                       | 内容                       |
| ------------------------ | ------------------------ |
| `entries.json`           | 词条：模板、类别、常用度、命令名与别名、所需宏包 |
| `zh-Hans.json`、`en.json` | 每个词条在各语言下的显示名和关联词        |
| `groups.json`            | 选项集（矩阵、括号、字体……），手写       |
| `pinyin-overrides.json`  | 多音字等需要纠正的拼音读法            |

`npm run dev` / `npm run build` 会先用 `dict/build.ts` 把它们编译成 `dict/dist/dict.json`。**只是使用或修改编辑器，不需要这个文件夹里的任何东西。** 这里记录的是这些词库文件是怎么建出来的，以及以后扩充、重建时怎么做。

## 目录

| 位置 | 内容 | 是否公开 |
|---|---|---|
| `dict.ts` | 流水线入口，`npm run pipeline -- <步骤>` | 是 |
| `words.ts`、`combos.ts`、`corpus.ts`、`report.ts`、`band.ts` | 各阶段的实现 | 是 |
| `prompts.ts` | 发给模型的全部提示词 | 是 |
| `band-instructions.md` | 交给更强模型判定"线附近"词语时用的说明 | 是 |
| `lib/` | DeepSeek 客户端、按条目存储的答案存档、模板校验 | 是 |
| `manual/` | 人工决定：词条修正与删除、关联词保留/删除、显示名、拼音 | 是 |
| `review/` | 人工审阅页，`npm run review` | 是 |
| `data/` | 语料，见下文，需自行下载 | 否（git 忽略） |
| `work/` | 模型的回答存档、中间文件、评测和报告 | 否（git 忽略） |

`work/` 里的回答存档没有逐条经过人工审阅，所以不公开。没有它，重跑流水线会重新询问模型，结果会和现在的词库略有出入；词库本身（`dict/`）是审阅过的最终结果。

## 运行环境

- Node.js 22.18 以上的 22.x，或 24.2 及更高（直接运行 `.ts` 文件，并用到 `import.meta.main`）。
- 环境变量 `DEEPSEEK_API_KEY`，模型为 `deepseek-flash`。
- 每个模型回答都按条目存进 `work/`，并带提示词版本号：重跑只询问新增的条目，改了某一步的提示词就把那一步的版本号加一，该步会对全部条目重跑。

## 数据集

放在 `data/` 下对应的位置。仓库不分发这些数据，词库中也不包含它们的内容：用到的只是命令和写法的出现次数（换算成常用度），以及从朗读文本里统计出的少量读法短词（如"根号下""分之"，至少出现两次才采用）。

| 文件 | 来源 | 许可 | 用途 |
|---|---|---|---|
| `data/im2latex/im2latex_formulas.lst` | [im2latex-100k，Zenodo 56198](https://zenodo.org/records/56198)（公式取自 arXiv 论文） | CC0 1.0 | 命令和固定搭配的出现频率 |
| `data/wiki/en-wiki-formulae-good.json` | [LaTeX formulae from English Wikipedia，Zenodo 23421825](https://zenodo.org/records/23421825) | CC BY 4.0（数据集）；维基百科原文为 CC BY-SA 4.0 / GFDL | 命令和固定搭配的出现频率 |
| `data/sciformula/SciFormula.jsonl` | [FormulaSpeech，Hugging Face](https://huggingface.co/datasets/Stephen-Lee/FormulaSpeech_datasets) 中的 SciFormula | Apache 2.0（作者请求引用其 IJCAI 2026 论文） | 公式的中英文朗读读法 |

下载后运行 `npm run pipeline -- seed` 之前，先统计频率：

```bash
node pipeline/corpus.ts pipeline/data/wiki/en-wiki-formulae-good.json pipeline/data/im2latex/im2latex_formulas.lst
```

关于再分发：三个数据集都允许在注明来源的前提下使用；由于我们只发布统计结果和个别短词，而不发布数据本身，维基百科文本的"相同方式共享"条款不涉及本仓库。词库中的名称和关联词大部分由模型生成（DeepSeek 和 Claude），经过人工抽查；按 DeepSeek 开放平台服务条款，模型输出的权益归使用者，但需要向最终用户说明内容由 AI 生成。

## 流程

**词条**（有哪些符号和结构，插入什么模板）

| 步骤 | 做什么 |
|---|---|
| `seed` | 列出 MathLive 支持的命令与环境 |
| `gen` / `review` | 为每个命令生成名称、关键词、模板、常用度，再复审一遍 |
| `std` | 每个命令属于哪个宏包（或只有 MathLive 支持） |
| `generic` | 通用词（矩阵、箭头）各自的默认词条 |
| `readings` | 从 SciFormula 统计朗读读法 |
| `combos` | 固定搭配（ℒ、Tr、GL、δ_□）：从语料挖候选，再按领域补充 |
| `assemble` | 合并成 `dict/entries.json` 和候选词池 `work/pool.<语言>.json` |

**关联词**（`words.ts`）

| 步骤         | 做什么                                   |
| ---------- | ------------------------------------- |
| `dupes`    | 长得一样或同名的词条：真同义的合并，其余改成能区分的名字          |
| `profile`  | 每个词条的使用人群，以及他们能否叫出它的名字                |
| `wordgen`  | 补充这些人会打的词                             |
| `classify` | 每个词分为：名称 / 人体工学词 / 类别词 / 无关           |
| `variants` | 中文词的换序变体（构造集合 ↔ 集合构造）                 |
| `judge`    | 人体工学词逐词条判三遍，只在有明确理由时删；相关概念和共用名称另判归属   |
| `finalize` | 写出 `dict/zh-Hans.json`、`dict/en.json` |

名称直接保留；匹配器已经能找到的词去掉；三遍判断不一致的、"名称加了东西"的，交给更强的模型按 `band-instructions.md` 判定（`node pipeline/band.ts split` 分批，判完 `merge` 回来）；它也拿不准的进 `npm run review` 的审阅页给人看。`manual/` 里的人工决定优先于一切。

**之后**

| 步骤 | 做什么 |
|---|---|
| `pinyin` | 找出拼音库读错的词 → `dict/pinyin-overrides.json` |
| `build` | 编译 `dict/dist/dict.json` |
| `queries2` / `eval` | 让模型扮演各词条的使用人群写查询，评测排序 |
| `report` | 汇总成 `work/report.html` |

`npm run pipeline -- words` 依次跑完关联词各步和之后的步骤；`all` 还包括词条各步。
