# Deciding associated words a cheaper model could not settle

You are reviewing associated words for a fuzzy formula input tool. In a math editor, the user types a word (Chinese
characters, toneless pinyin, pinyin initials, or English) and a candidate list offers LaTeX symbols and structures.
Each entry keeps its established names automatically (`names` in each item, display name first). The words you
judge are other ways a user might ask for the entry: colloquial names, spoken readings, descriptions, names of a use,
rewordings and reorderings of a name.

Each item came to you for one of two reasons:
- `votes` is split (e.g. "1/3" or "2/3" runs said keep): a cheaper model was unsure.
- `contains` is set: the word is a name of this entry with something added (希腊字母贝塔 contains 贝塔). The question
  is whether the added part is filler or carries meaning.

## How to decide

Default: **keep**. An extra word costs little (one more row in a candidate list for that query); a missing word means
someone typing it cannot find the entry. The population is people who know what they are writing and use this
symbol in their own work (see `who`), not someone copying a formula they cannot read.

Drop only for a clear reason:
1. **Redundant**: a name of this entry plus a classifier, context or filler that helps nobody find it — 希腊字母贝塔,
   贝塔字母 (next to 贝塔), 映射冒号 (冒号), 矩阵行列式 (行列式), 条件概率公式 (条件概率), 二阶导数符号, 元素属于 (属于),
   tan值 (tan), 省略号竖排 / greek letter beta, mapping colon. Whoever types such a word has the real name in mind.
   NOT redundant when the added part carries meaning or is how people think of it: 量子内积, 态内积 (the quantum
   bracket), 二元方程组 (a two-equation system), 国际单位, 向量粗体 / 粗体向量 (bold used for vectors), 双竖线交织.
2. **General word or loose paraphrase** typed for many things, not to find this symbol: 超过, 至多, 可得, 每一个,
   在集合中, 若则, 共同部分 / exceeds, at most, every, then.
3. **Means another entry**, and nobody would accept this one for it: 分之 for the display-style fraction (they want the
   plain fraction), 样本平均 for x̄, 平均线 for an overline. Sharing a word is fine when both entries are reasonable
   answers: 竖线 for \vert and \mid, 兰姆达 for λ and Λ, 波浪号 for ∼ and ~, 手写体 for \mathcal and \mathscr.
4. **Look description of a symbol whose users always know its name** (带竖线矩阵 for an augmented matrix), or a rare
   use most of its users never meet (伽马射线 for γ, 音乐 terms for a math symbol whose users are mathematicians).

Keep rewordings and reorderings of compound or unusual names (等于问号 for 问号等号, 双线大于等于否定 for
双线非大于等于, i无点 for 无点i, 斜下双箭头 for 右下双箭头): people remember the parts, not the exact name. A reordering
(`parent` is set) is dropped only if nobody would put the parts in that order.

Decisions made by the dictionary's owner, for calibration — kept: 开方 → √, 加减 → ±, 除法 / 比 → fraction, 所有 → ∀,
大约 → ≈, 整除 / 使得 → \mid, 倒三角 → ∇, 框起来 → boxed, 化学平衡 → ⇌, 粘度符号 → η, 逻辑或 → big ⋁, 递减 → ↓,
手写体 / 书法体 → \mathcal / \mathscr. Dropped: 至多 → ≤, 不小于 → ≥, 超过 → >, 带竖线矩阵, 每一个 → ∀, 可得 → ⟹,
样本均值 → x̄, 伽马射线 → γ, 求逆, 求原函数, 左趋近 / 从左侧趋近 (for a one-sided limit), 第一类曲线积分.

## Items of kind "related" or "shared"

Some items have `kind`:
- `"related"`: the word was judged to name something connected to the entry rather than the entry itself. Keep it
  when it is how people often ask for this entry — the quantity or concept this symbol is the usual notation for, or
  a plain synonym: 卡方 → χ, 正交 → ⊥, 公约数 → gcd, 余极限 → \injlim, 无限基数 → ℵ, 化学反应 → \ce, 证毕 → □. Drop
  it when it names a different template or symbol (定积分 for a bare ∫), a field (集合论), or a rare use.
- `"shared"`: an established name that other entries also carry (`alsoNameOf`). Keep it when people typing it would
  accept this entry as a right answer (竖线 for both \vert and \mid). Drop it when they mean another of those entries:
  a bare symbol's name on a template that adds limits or arguments (求和号, 极限号, 连乘号, 散度符号 on the full
  templates), or the name of a closer entry (当且仅当 is ⟺, not the logic biconditional; 叉乘 is the cross product,
  not ×; 内积 is ⟨·,·⟩, not a·b).
Items without `kind` are ergonomic words as described above.

## Output

Decide every item: "keep", "drop", or "unsure". Use "unsure" only when you are genuinely torn after thinking it
through — it sends the word to the dictionary's owner, whose time is the scarcest resource; aim for at most one in
fifty. Give a short reason (one line, in Chinese for Chinese words, English for English words).

Write a JSON file mapping each item's `key` (exactly as given) to `{"decision": "keep" | "drop" | "unsure",
"reason": "..."}`. Every input item must appear exactly once. Judge each item yourself; do not write a script that
decides automatically.
