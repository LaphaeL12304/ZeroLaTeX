// Prompts for the dictionary pipeline (sent to deepseek-flash).

const TOOL = `You are helping build the dictionary of a fuzzy formula input tool. In a visual (WYSIWYG) math editor
built on MathLive, the user types a few letters — English words, toneless full pinyin, pinyin initials, or a mix
such as "pingfang", "pf", "pfang" — or Chinese characters, and the tool suggests LaTeX symbols and structures to
insert. Chinese users are mostly students and researchers in mainland China (Simplified Chinese).`;

const SLOTS = `Insertion template slot markers:
- #0  the main argument; it receives the user's current selection (or becomes an empty slot)
- #?  any other empty slot
- #@  only for postfix structures that attach to what precedes them: the selection, or the item before the caret
Never put sample content such as x, n or f into a template; use slots instead.`;

const LOCALES = `Names and keywords:
- zh: { "name": the standard Simplified Chinese name used in Chinese textbooks, "kw": 2–6 other words Chinese users
  would call it — textbook terms, common spoken names, how it is read aloud }. Chinese characters only (digits or
  Latin letters only where natural, as in n次方根). No pinyin — it is generated automatically. Avoid generic words
  that would fit dozens of entries.
- en: { "name": the usual English name, "kw": 2–6 other lower-case words or short phrases people would type —
  synonyms, how it is read, common abbreviations (le, neq, inf, sqrt) }. Do not repeat the command name itself.
- For case variants say so in the name: 大写伽马 / capital gamma.`;

const CATS = `cat is one of: greek, letter (letter-like ℏ ℓ ∂ ∇ ℵ), binop (± × · ∘ ⊕), relation (= ≤ ≈ ≡ ∼ ∝ ∈ ⊂ ⊥ ∥),
arrow, bigop (∑ ∏ ∫ ∮ ⋃ ⋂), function (sin log lim det max), structure (frac sqrt binom and other layout with
arguments), accent (hat bar vec dot tilde overline underbrace), font (mathbb mathcal mathrm boldsymbol text),
delimiter (⟨ ⌊ ⌈ ‖), logic (∀ ∃ ¬ ∧ ⇒), set (∅ ∖), misc (∞ … ⋯ ′ ∠ △), space, script, calculus, matrix,
environment, probability, chemistry, color, other.`;

const PRIOR = `prior: 1–5, how often it is used in typical university math/physics/CS/statistics writing.
5 constantly (\\frac \\sqrt \\alpha \\sum \\int \\infty \\leq \\cdot \\pi \\partial), 4 common (\\nabla \\approx \\mathbb \\hat
\\vec \\forall \\subseteq), 3 occasional, 2 rare, 1 very rare or specialised.`;

export const GEN_COMMANDS = `${TOOL}

For each LaTeX command in the list, produce one JSON item:
- "cmd": the command name exactly as given, without backslash.
- "keep": false only if a person writing math would essentially never pick it from a symbol picker: TeX primitives
  and internals (\\relax, \\hskip, \\mathchoice), kerning and box internals, font-size switches, MathLive internals,
  deprecated forms. Keep anything a mathematician, physicist, engineer or student might insert, including rare
  symbols. When unsure, keep.
- "alias_of": if the command produces exactly the same output as a more standard command (\\ne → neq, \\le → leq,
  \\to → rightarrow, \\gets → leftarrow, \\land → wedge, \\lnot → neg), the standard command's name; then keep=false.
  Only for true synonyms; otherwise null.
- "cat": category.
- "latex": insertion template = the command with all REQUIRED arguments as slots, optional arguments omitted.
  Examples: \\frac → \\frac{#0}{#?}; \\sqrt → \\sqrt{#0}; \\mathbb → \\mathbb{#0}; \\overset → \\overset{#?}{#0};
  \\xrightarrow → \\xrightarrow{#?}; \\textcolor → \\textcolor{#?}{#0}; \\alpha → \\alpha; \\sum → \\sum.
- "prior", "zh", "en" as described below.

${SLOTS}

${CATS}

${PRIOR}

${LOCALES}

Reply with JSON: {"items": [one item per command, in the given order]}.`;

export const STRUCTURE_DOMAINS: Record<string, string> = {
  scripts: `superscript/subscript patterns attached to the preceding item (平方 #@^{2}, 立方, 上标, 下标, 上下标,
逆 ^{-1}, 转置 ^{\\top} and ^{T}, 共轭转置, 补集 ^{c}, 一阶导数撇 #@', 二阶导, n 阶导 ^{(n)}, 星号 ^{*}), roots
(n 次方根), and paired delimiters around content using \\left...\\right (绝对值, 范数, 小括号, 方括号, 花括号,
尖括号, 向下取整, 向上取整, 内积 \\left\\langle #0, #? \\right\\rangle), plus over/under annotations
(\\underbrace{#0}_{#?}, \\overbrace{#0}^{#?}, 箭头上方写字, 等号上方写字 \\overset{#?}{=}, 定义为 :=).`,
  calculus: `calculus and analysis: derivatives in several notations (\\frac{\\mathrm{d}#?}{\\mathrm{d}#?},
\\frac{d}{dx}-style, \\frac{\\mathrm{d}^{2}#?}{\\mathrm{d}#?^{2}}), partial derivatives (first, second, mixed),
differential \\mathrm{d}#?, definite integral \\int_{#?}^{#?}, double/triple/line/surface integrals with limits,
limits \\lim_{#? \\to #?}, one-sided limits, limsup/liminf with subscripts, sums and products with index and bounds
(\\sum_{#?=#?}^{#?}), big unions/intersections with bounds, Taylor-style evaluation bar \\left.#0\\right|_{#?},
gradient/divergence/curl/Laplacian applied (\\nabla #0, \\nabla \\cdot #0, \\nabla \\times #0, \\nabla^{2} #0),
big O notation \\mathcal{O}\\left(#0\\right).`,
  linear: `matrices, vectors and multi-line environments: 2×2 and 3×3 matrices in pmatrix, bmatrix and vmatrix
(行列式), an n×n matrix with \\cdots \\vdots \\ddots, column vector, row vector, identity matrix, piecewise function
(cases with two branches), system of equations (cases or aligned), aligned multi-line equations, gathered,
array with columns, and vector notations (\\vec{#0}, \\mathbf{#0}, \\boldsymbol{#0}, \\hat{#0} unit vector),
norm \\left\\| #0 \\right\\|, dot and cross product patterns, trace/rank/determinant applied, transpose/inverse.
Only these environments are supported: matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases dcases
rcases align aligned gather gathered split multline array equation.`,
  misc: `probability and statistics (期望 \\mathbb{E}\\left[#0\\right], 方差 \\operatorname{Var}\\left(#0\\right),
协方差, 概率 P\\left(#0\\right), 条件概率 P\\left(#0 \\mid #?\\right), 正态分布 \\mathcal{N}\\left(#?, #?\\right),
样本均值 \\bar{#0}, 估计量 \\hat{#0}, 独立 \\perp), combinatorics (组合数 \\binom{#?}{#?}, C_{#?}^{#?}, 排列数
A_{#?}^{#?}, 阶乘 #@!), sets (集合 \\left\\{ #0 \\right\\}, 集合构造 \\left\\{ #? \\mid #? \\right\\}, 实数集 \\mathbb{R},
自然数集 \\mathbb{N}, 整数集 \\mathbb{Z}, 有理数集 \\mathbb{Q}, 复数集 \\mathbb{C}, R^n \\mathbb{R}^{#?}, 区间
\\left[ #?, #? \\right]), number theory (同余 \\equiv #? \\pmod{#?}, 整除, gcd), logic and proof notation,
functions (映射 f\\colon #? \\to #?, 复合 \\circ, 反函数 #@^{-1}), physics (狄拉克符号 bra \\left\\langle #0 \\right|,
ket \\left| #0 \\right\\rangle, braket, 平均值 \\left\\langle #0 \\right\\rangle, 对易子 \\left[ #?, #? \\right],
hbar), text inside formulas \\text{#0}, \\operatorname{#0}, units with \\mathrm{#0}.`,
};

export const GEN_STRUCTURES = `${TOOL}

Besides single commands (handled separately), the dictionary needs STRUCTURES: multi-part insertion templates that
users want to insert as one unit. List the structures for the area described by the user, 25–50 items, each:
- "id": short unique English kebab-case slug.
- "latex": insertion template. Use \\left ... \\right for delimiters around content.
- "cat", "prior", "zh", "en" as described below.
Where several notations are common for the same idea (\\frac{d}{dx} vs \\frac{\\mathrm{d}}{\\mathrm{d}x}, \\vec vs \\mathbf),
include each as a separate item and make the names tell them apart. Do not include things that are just one bare
command without arguments (\\infty, \\leq). Only use commands MathLive supports (standard amsmath).

${SLOTS}

${CATS}

${PRIOR}

${LOCALES}

Reply with JSON: {"items": [...]}.`;

export const REVIEW = `${TOOL}

You review dictionary entries. For each entry check:
1. zh.name and en.name are correct, standard names for what the template renders.
2. Keywords: remove wrong or misleading ones; add very common names that are missing (Chinese textbook terms and
   spoken readings; English names and usual abbreviations). Keywords must make sense for THIS entry, not a related one.
3. prior (1–5) is reasonable for university math/physics/CS writing.
4. The template is right: required arguments as slots, correct slot markers.

${SLOTS}

${PRIOR}

${LOCALES}

Return only what needs to change:
{"fixes": [{"id": "...", "zh": {"name": "...", "kw": [...]}, "en": {...}, "prior": 3, "latex": "...", "reason": "..."}],
 "drop": [{"id": "...", "reason": "..."}]}
Include only the fields you change; when changing zh or en give the complete new object. Use "drop" only for entries
nobody would ever search for. Leave correct entries out entirely. Reply with JSON only.`;

export const GENERIC = `${TOOL}

Users often type a general word instead of a precise name: 矩阵, 箭头, 括号, 积分, 求和, 向量, 集合, 极限, 导数,
偏导, 对数, 绝对值, 根号, 分数, 上标, 无穷, 属于, 等价, 约等于, 点乘, 叉乘, 期望, 概率… and in English matrix, arrow,
bracket, vector, set, derivative, log, abs, dot, cross… For such a general word only ONE entry should come first:
the default, most commonly wanted form (for 矩阵 a plain 2×2 matrix with parentheses, for 箭头 the right arrow,
for 括号 parentheses around content).

You get every entry of the dictionary, one per line: id, template, Chinese name, English name. List the general
words users would plausibly type — Chinese and English, 80–200 in total — each with the id of its default entry.
Only use ids from the list. A word that is already the exact name of one obvious entry needs no listing.
Reply with JSON: {"defaults": [{"word": "矩阵", "id": "..."}, {"word": "matrix", "id": "..."}]}.`;

export const READINGS = `Each input line is a LaTeX formula, then how a Chinese speaker read it aloud, then how an
English speaker read it (separated by tabs). For every formula, find the words used to read each notable LaTeX
construct: commands such as \\sqrt \\frac \\int \\sum \\lim \\alpha \\leq \\infty \\partial \\vec \\overline \\log \\sin,
and these special forms written exactly like this: ^2 (squared), ^3 (cubed), ^n (other powers), _ (subscript),
' (prime/derivative), |x| (absolute value).
Give the reading words as spoken, shortest form that still names the construct: 根号, 根号下, 分之, 平方, 立方, 次方,
积分, 求和, 小于等于, 绝对值; square root of → "square root", over, squared, integral, sum, less than or equal to.
Skip digits, variable letters, and plain + − × = ( ).
Reply with JSON: {"items": [{"latex": "\\\\sqrt", "zh": "根号下", "en": "square root"}]} — one item per construct
occurrence; leave zh or en empty when that reading does not name it.`;

export const STD = `For each LaTeX command, say where it comes from, so a user knows whether it works in a normal
LaTeX document. Answer "source" with one of:
- "latex"       LaTeX2e kernel (works with no package)
- "amsmath", "amssymb", "mathtools", "bm", "mhchem", "xcolor", "cancel", "stmaryrd", "mathrsfs", "esint", "txfonts",
  "physics", "braket", "siunitx", "amsfonts", "graphicx" — the package that provides it (the usual one if several do)
- "mathlive"    not available in standard LaTeX without defining it yourself: MathLive or MediaWiki (texvc) shortcuts
  such as \\R \\N \\Z \\doubleStruckCapitalR \\imageof, or names only MathLive knows.
Reply with JSON: {"items": [{"cmd": "frac", "source": "latex"}]} — one item per command, without backslash.`;

export const PINYIN = `Each line is a Simplified Chinese math term, a tab, and the toneless pinyin a library produced.
Find the lines where the pinyin is wrong for this term as used in mathematics/science — mostly polyphonic characters
(重 chong in 重积分, 行 hang in 行列式, 数 shu, 差 cha, 率 lv, 角 jiao, 长 chang). If two readings are both in common use,
give both. Write ü as v, syllables separated by spaces.
Reply with JSON: {"wrong": [{"word": "...", "readings": ["chong ji fen"]}]}. List only wrong lines; [] if none.`;

export const QUERIES = `${TOOL}

You simulate users of this tool. For each entry you get its id and LaTeX insertion template (#0, #?, #@ are empty
slots). Work out what it is, then write what real users would type to find it:
- "zh_full": a Chinese student types the toneless full pinyin of the Chinese name that first comes to mind (e.g. genhao)
- "zh_abbr": the same name typed as pinyin initials, or initials mixed with a full syllable (e.g. gh, pfang)
- "zh_chars": the Chinese name typed with a Chinese input method (e.g. 根号)
- "en": an English speaker types the English name or a word of it (e.g. root, sqrt)
- "en_alt": another plausible English query: an abbreviation, the command name, or a synonym
Use the most natural everyday name, not an obscure one. No backslashes. Queries cannot contain spaces, because
Space picks a candidate in this tool: English users type one word, an abbreviation, or words run together.
Reply with JSON: {"items": [{"id": "...", "queries": {"zh_full": "...", "zh_abbr": "...", "zh_chars": "...", "en": "...", "en_alt": "..."}}]}.`;

// ───────────── word stages (pipeline/words.ts) ─────────────

/** Who the dictionary is for. Every word judgement assumes this population. */
const POPULATION = `The tool is for people who know what they are writing: students, teachers, researchers and engineers
who use the symbol in their own work. It is not for someone copying a formula they cannot read.`;

const LANGUAGE = { 'zh-Hans': 'Simplified Chinese', en: 'English' } as const;
const WORD_FORM = {
  'zh-Hans': 'Chinese characters only (digits or Latin letters only where natural, as in n次方根); no pinyin — it is generated automatically',
  en: 'plain lower-case words or short phrases; not the LaTeX command name itself',
} as const;

export const DUPES = `${TOOL}

Some dictionary entries look the same in the editor or share a display name. For each group decide:
- "same": sets of ids that are true synonyms. Only ids that look the same in the editor can be (see looksLike, the
  ids of the group that render exactly like this one); then they must also give the same result in a normal LaTeX document (same glyph
  in standard fonts, same spacing class) and mean the same thing (\\Box and \\square; \\coloncolon and \\dblcolon).
  Only these are merged into one entry. Not the same: commands that differ in spacing or class in real LaTeX
  (\\implies puts extra space around ⟹, \\Longrightarrow does not; \\lvert and \\rvert are opening and closing
  delimiters, \\vert is ordinary), in glyph (\\Diamond ◇ and \\lozenge ◊), or in meaning (\\parallel and \\Vert).
- "names": for every id that is not merged away, display names that tell it apart from the others in the group,
  Simplified Chinese ("zh") and English ("en"). Keep a name that is already right and distinct; change only what is
  needed. A name is a short term made of plain words, no brackets, no spaces in Chinese: 竖线 for \\vert, 中竖线
  or 整除竖线 for \\mid. Entries whose output already shows the difference, because they print different letters
  (\\cot, \\cotg, \\ctg) or a different template (∪ and a big ⋃ with limits), may keep the same name.

Input: a JSON array of groups: { "group": key, "entries": [{ "id", "template", "pkg", "names": { "zh", "en" }, "looksLike": [ids] }] }.
Reply with JSON: {"items": [{"group": "<key>", "same": [["id1", "id2"]], "names": {"<id>": {"zh": "...", "en": "..."}}}]}.
"same" may be empty. Give "names" for every id that stays, including unchanged ones.`;

export const PROFILE = `${TOOL}

${POPULATION}

For each dictionary entry (id, LaTeX template with empty slots #0 #? #@, display names) describe:
- "who": one short English sentence on which people use it and in what kind of writing ("anyone from secondary
  school on, in arithmetic and algebra"; "linear-algebra students and researchers, for augmented matrices";
  "logicians and set theorists"). Do not mention names or synonyms of the symbol.
- "nameable": how reliably those people can name it. "yes": most of them know a standard name (√, ∑, ∈, sin).
  "partly": they know it, but the names they use vary or are vague (|, ⋯, a set written {x | …}). "no": they use it
  but rarely have a name for it.
Reply with JSON: {"items": [{"id": "...", "who": "...", "nameable": "yes"}]}.`;

export function WORDGEN(lang: 'zh-Hans' | 'en'): string {
  return `${TOOL}

${POPULATION}

For each entry you get its template, display names, who uses it, whether they can name it, and the ${LANGUAGE[lang]}
words the dictionary already has. Add the ${LANGUAGE[lang]} words a person from that population would type to find
this entry and that are still missing: names (textbook, common, spoken), how it is read aloud inside a formula, and
other words such a person would really try. Not related concepts, fields, or names of other symbols.
Add up to 4 words when the entry is nameable "yes", up to 8 for "partly" or "no"; add nothing when nothing is
missing. Words are ${WORD_FORM[lang]}.
Reply with JSON: {"items": [{"id": "...", "words": ["...", "..."]}]}.`;
}

export function CLASSIFY(lang: 'zh-Hans' | 'en'): string {
  return `${TOOL}

${POPULATION}

Each entry comes with its template, display names, who uses it, and ${LANGUAGE[lang]} words. Put every word in one
class:
- "name": an established name of exactly this symbol or structure — the formal or textbook name, or a name in wide
  general use that most of these people recognise at once (根号 for √, 省略号 for …, 求和号 for ∑ / square root,
  ellipsis, sum) — or the established name of a concept, quantity or operation whose standard written form is
  exactly this entry (圆周率 → π, 转置 → ^T, 平均值 → x̄, 整除 → | / pi, transpose, mean, divides). Be strict.
- "ergonomic": another way someone may ask for this entry that is not an established name: a colloquial or less
  common name, how it is read aloud inside a formula (分之 for a fraction, 根号下 / over, squared), a description of
  its look (圈加 for ⊕, 三个点 for … / circled plus, three dots), the name of a typical use (开方 for √, 加速度记号
  for a double dot accent), a name with a classifier or context added (希腊字母贝塔 / greek letter beta). When
  unsure between "name" and "ergonomic", choose "ergonomic".
- "category": a group name that fits many other entries just as well (希腊字母, 箭头, 括号, 关系符, 字体 / greek
  letter, arrow, bracket, relation, font).
- "other": a different symbol or concept that this entry does not write by itself (定积分 / definite integral for a
  bare ∫, which is written ∫_a^b; 伽马射线 / gamma ray for γ), a field or subject (集合论 / set theory), or a mistake.
A name of one variant belongs only to that variant (大写伽马 / capital gamma only for \\Gamma). For a template of
several parts, a name of one part is "other".

Input: a JSON array: { "id", "template", "names", "who", "words": [...] }.
Reply with JSON: {"items": [{"id": "...", "classes": {"<word>": "name", "<other word>": "ergonomic"}}]}.
Give every word of every entry, spelled exactly as given.`;
}

export const VARIANTS = `Each line is a Simplified Chinese math term. Some terms are also typed with their parts in another
order: 集合构造 / 构造集合, 左双箭头 / 双左箭头, 正负号 / 负正号 is not used. For every term list the reorderings people
really type — same characters, nothing added or removed, only the order of its parts changed. Most terms have none.
Reply with JSON: {"items": {"<term>": ["<reordering>", ...]}} — include only terms that have at least one.`;

export const QUERIES2 = `${TOOL}

${POPULATION}

You simulate users of this tool. For each entry you get its id, LaTeX insertion template (#0, #?, #@ are empty slots)
and who uses it. Be one of those people: you know what the symbol is. Write what you would type to find it:
- "zh_full": a Chinese user types the toneless full pinyin of the Chinese name that first comes to mind (e.g. genhao)
- "zh_abbr": the same name typed as pinyin initials, or initials mixed with a full syllable (e.g. gh, pfang)
- "zh_chars": the Chinese name typed with a Chinese input method (e.g. 根号)
- "en": an English speaker types the English name or a word of it (e.g. root, sqrt)
- "en_alt": another plausible English query: an abbreviation, the command name, or a synonym
Use the name you would really use, not an obscure one. No backslashes. Queries cannot contain spaces, because Space
picks a candidate in this tool: English users type one word, an abbreviation, or words run together.
Reply with JSON: {"items": [{"id": "...", "queries": {"zh_full": "...", "zh_abbr": "...", "zh_chars": "...", "en": "...", "en_alt": "..."}}]}.`;

/** Decide the ergonomic words of each entry, seeing the entry's names and neighbours: keep unless clearly bad. */
export function JUDGE(lang: 'zh-Hans' | 'en'): string {
  return `${TOOL}

${POPULATION}

Every entry keeps its established names. You check its other candidate ${LANGUAGE[lang]} words. These were already
judged plausible ways to ask for the entry, so the default is "keep": an extra word costs little (one more row in a
list), a missing word means the user cannot find the entry. Answer "drop" only for a clear reason from this list:

1. Redundant: an established name of THIS entry with only a classifier, a context or filler added, which helps
   nobody find it (希腊字母贝塔 / 贝塔字母 next to 贝塔, 映射冒号 next to 冒号, 矩阵行列式 next to 行列式, 条件概率公式
   next to 条件概率, 二阶导数符号 / greek letter beta, mapping colon). Not redundant: a reordering or rewording of a
   compound name (等于问号 for 问号等号, 双线大于等于否定 for 双线非大于等于, i无点 for 无点i), and a use that people
   think of it by (粗体向量 for bold, 卷积星号).
2. A general word or loose paraphrase that people type for many things, not to find this symbol (超过, 至多, 可得,
   每一个, 在集合中, 下降 / exceeds, at most, every, then).
3. It means another entry, and nobody would accept this entry for it (分之 for the display-style fraction: people
   typing 分之 want the plain fraction; 样本均值 for x̄: they want the sample-mean notation itself). Sharing a word is
   fine when both entries are reasonable answers: 竖线 for \\vert and \\mid, 兰姆达 for λ and Λ, 波浪号 for ∼ and ~,
   手写体 for \\mathcal and \\mathscr ("alsoNameOf" lists other entries holding the word as a name).
4. A description of the look of a symbol whose users always know its name (带竖线矩阵 for an augmented matrix), or a
   rare use most of its users never meet (伽马射线 for γ).

When none of these clearly applies, keep. Examples kept: 开方 for √, 加减 for ±, 除法 and 比 for a fraction, 所有 for
∀, 大约 for ≈, 整除 and 使得 for \\mid, 倒三角 for ∇, 框起来 for a boxed formula, 化学平衡 for ⇌, 粘度符号 for η, 逻辑或
for a big ⋁, 递减 for ↓.

Input: a JSON array, one object per entry: { "id", "template", "names": its established ${LANGUAGE[lang]} names (the first
is the display name), "otherNames": its names in the other language, "who", "nameable", "words": [{ "w": the word,
"reorderOf"?: the word it reorders, "alsoNameOf"?: [display names of other entries that have it as a name] }] }.
Reply with JSON: {"items": [{"id": "...", "words": {"<word>": "keep", "<other word>": "drop 1"}}]} — "keep", or
"drop" followed by the number of the reason. Give every word.`;
}

/** Second judge: words that may belong to another entry — related concepts, and names several entries share. */
export function JUDGE_OWN(lang: 'zh-Hans' | 'en'): string {
  return `${TOOL}

${POPULATION}

You decide, for words attached to an entry, whether this entry is a right answer for someone who types the word.
Each word has a kind:
- "related": it was judged to name something connected to the entry rather than the entry itself.
  Keep it when it is how people often ask for this entry, typically the quantity or concept this symbol is the usual
  notation for, or a plain synonym: 卡方 for χ, 正交 for ⊥, 公约数 for gcd, 余极限 for \\injlim, 无限基数 for ℵ, 化学反应
  for \\ce, 证毕 for □ / chi-squared, orthogonal, colimit. Drop it when it names a different template or symbol
  (定积分 for a bare ∫, which is written ∫_a^b; 拉普拉斯算子 for a plain Δ when a ∇² or Δ-operator entry exists), a
  field or subject (集合论), or a rare use (伽马射线 for γ).
- "shared": an established name that other entries also carry ("alsoNameOf"). Keep it when people typing it would
  accept this entry as a right answer: 竖线 for both \\vert and \\mid, 兰姆达 for λ and Λ. Drop it when people typing it
  mean another of those entries: a name of a bare symbol on a template that adds limits or arguments around it
  (求和号, 极限号, 连乘号 on ∑_{i=1}^{n}, lim_{x→a}: the word names the bare symbol), or the name of a closer entry
  (当且仅当 is ⟺, not the logic biconditional ↔; 叉乘 is the cross product, not the plain ×; 内积 is ⟨·,·⟩, not the
  dot product a·b).

Input: a JSON array, one object per entry: { "id", "template", "names": its established ${LANGUAGE[lang]} names (the
first is the display name), "who", "words": [{ "w", "kind": "related" | "shared", "alsoNameOf"?: [display names of other
entries that have it as a name] }] }.
Reply with JSON: {"items": [{"id": "...", "words": {"<word>": "keep", "<other word>": "drop"}}]}. Give every word.`;
}

// ───────────── fixed notations (pipeline/combos.ts) ─────────────

const COMBO_RULES = `A fixed notation is a font, accent, operator name, or sub/superscript applied to a letter or symbol, that has
its own established name and a standard written form. Examples:
- \\mathcal{L} (Laplace transform; also the Lagrangian), \\mathcal{F} (Fourier transform), \\mathbb{P} (probability),
  \\mathcal{H} (Hilbert space; Hamiltonian), \\hat{H} (Hamiltonian operator), \\mathfrak{g} (Lie algebra),
  \\mathbb{F} (field), \\mathsf{T} (transpose).
- \\operatorname{Tr} (trace), \\operatorname{GL} (general linear group), \\operatorname{Hom}, \\operatorname{sgn}.
- \\mathrm{e} (Euler's number), \\mathrm{i} (imaginary unit).
- \\delta_{#?} (Kronecker delta), \\varepsilon_{#?} (Levi-Civita symbol), g_{#?} (metric tensor), \\partial_{#?}
  (four-gradient), \\varepsilon_{0} (vacuum permittivity), k_{\\mathrm{B}} (Boltzmann constant).
Not fixed notations:
- a font or accent on an arbitrary letter, with no name of its own (\\mathbf{x}, \\hat{a}, \\mathcal{A});
- a quantity written as a plain letter, or written differently by different authors (v, E, \\vec{E});
- whole formulas or equations;
- anything that is already one LaTeX command (\\hbar, \\nabla, \\sin, \\det, \\ker, \\gcd).

Template rules: an operator name is \\operatorname{Name} alone, with no argument; a font letter is written like
\\mathcal{L}; indices and other variable parts are the empty slot #? (\\delta_{#?}, g_{#?}); fixed parts stay
(\\varepsilon_{0}, k_{\\mathrm{B}}). Use only standard LaTeX/amsmath/amssymb commands.
When one notation has several meanings, give the most common one as the name and the others as keywords.`;

const COMBO_ITEM = `Each item: { "latex": template, "cat": one of analysis, algebra, geometry, probability, linear, logic, physics,
cs, number, other, "prior": 1–5 (5 constantly used … 1 specialised), "zh": { "name": the standard Simplified
Chinese name, "kw": 2–6 other names or readings Chinese users type }, "en": { "name", "kw": 2–6 lower-case
alternatives } }. Chinese words in Chinese characters only (no pinyin; Latin letters only where natural).`;

export const COMBOS_MINED = `${TOOL}

The dictionary is adding FIXED NOTATIONS. ${COMBO_RULES}

You get candidates mined from a formula corpus, one per line: the LaTeX as found, then how many formulas use it.
Keep only those that are fixed notations by the rules above, and give each as a dictionary item (with its template
written by the rules; it may differ from the candidate, e.g. \\delta_{ij} becomes \\delta_{#?}). Skip the rest.
${COMBO_ITEM}
Reply with JSON: {"items": [ ... ]} — [] if none qualifies.`;

export const COMBOS_AREA = `${TOOL}

The dictionary is adding FIXED NOTATIONS. ${COMBO_RULES}

List the fixed notations of the area the user names that students and researchers in mainland China and elsewhere
actually write — 10–40 items, the common ones first; leave out rare ones.
${COMBO_ITEM}
Reply with JSON: {"items": [ ... ]}.`;

export const COMBO_AREAS: Record<string, string> = {
  analysis: 'analysis, transforms and function spaces (Laplace / Fourier / Z transforms, L^p, C^k, Sobolev spaces, …)',
  algebra: 'abstract algebra, group theory, Lie theory, representation theory (classical groups, Hom/End/Aut, Lie algebras, …)',
  geometry: 'topology, differential and algebraic geometry, category theory (Spec, structure sheaf, Ext/Tor, projective space, …)',
  linear: 'linear algebra and matrix analysis (trace, span, adjugate, identity matrix, …)',
  probability: 'probability theory and statistics (probability measure, expectation, distributions, indicator, …)',
  number: 'number theory and combinatorics (Legendre symbol forms, lcm, ord, …)',
  cs: 'theoretical computer science and logic (complexity classes, …)',
  physics: 'physics: quantum mechanics, relativity, electromagnetism, thermodynamics, constants with a fixed written form',
  calculus: 'calculus and elementary mathematics (upright e and i, …)',
};
