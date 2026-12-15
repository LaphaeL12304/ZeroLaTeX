<p align="center"><img src="public/favicon.svg" width="72" height="72" alt=""></p>

<h1 align="center">ZeroLaTeX</h1>

<p align="center">Type math by name and get LaTeX: pick symbols from suggestions as you type, in English or pinyin.<br>
<a href="README.zh-CN.md">简体中文</a></p>

<h3 align="center">Try it online: <a href="https://zerolatex.com">zerolatex.com</a></h3>

<p align="center"><a href="https://zerolatex.com"><img src="docs/screenshot.png" width="800" alt="The editor: typing &quot;integral&quot; after a formula opens suggestions for the integral, the indefinite integral and the definite integral"></a></p>

LaTeX is how math gets written in papers, homework and most of the web, but writing it means remembering command
names: `\sqrt`, `\partial`, `\mathbb`, `\begin{pmatrix}`. ZeroLaTeX lets you type what you would call the symbol
instead ("square root", "integral", "matrix"), pick it from a list, and see the formula as you build it. When it is
done, copy it out as LaTeX or MathML.

## Features

- **Fuzzy search.** `sqrt`, `root`, `genhao` and `gh` all find the square root. English names, pinyin (full or
  initials), Chinese characters, related words and LaTeX command names all work, with small typos forgiven. Common
  symbols come first, and the ones you pick often move up over time. The dictionary has about 1,100 entries.
- **Apply to a selection.** Select part of the formula, then pick "square root" and the selection goes under the root;
  pick "squared" and it is squared, with parentheses added where needed.
- **Matrices and multi-line formulas.** A floating button adds and deletes rows and columns, changes the brackets and
  the alignment. A new line lines up with the one above once you type `=` or another relation.
- **Formatting.** Font, text color and background. Text mode writes plain words inside a formula.
- **Two-way source.** The LaTeX below the formula can be edited directly and stays in sync. The part under the caret
  is highlighted on both sides. The source layout can be readable or compact, with adjustable indentation and lined-up
  `&` columns.
- **Clean copies.** Copy LaTeX (optionally inside `$…$`, `$$…$$` or `\[…\]`) or MathML. Unfilled slots show as boxes
  only while you edit; copies leave them out.
- English and Chinese interface (it follows your browser), light and dark themes. Your formula, settings and learned
  ranking stay in your browser and are never uploaded.

## Keys

| Key | Does |
|---|---|
| <kbd>Space</kbd> or a digit | Pick a suggestion |
| <kbd>Enter</kbd> | Put the typed letters in as they are |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>PgUp</kbd> <kbd>PgDn</kbd> | Move through suggestions, turn pages |
| <kbd>Esc</kbd> | Cancel |
| <kbd>Shift</kbd>+<kbd>Enter</kbd> | New line (multi-line formula) |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> · <kbd>Ctrl</kbd>+<kbd>,</kbd> | Add a matrix row · column |
| <kbd>"</kbd> | Text mode on or off |
| <kbd>Ctrl</kbd>+<kbd>'</kbd> | Suggestions on or off |

The Help button at the top right of the page has the full list.

## Known limitations

- Type pinyin with your Chinese input method switched to English mode; otherwise the input method takes the letters
  first. To write Chinese words inside a formula, turn on text mode and use the input method as usual.
- Picking a font (such as bold) and then typing into an empty slot does not keep the font. Type first, then select
  what you typed and pick the font.
- It is designed for desktop browsers with a physical keyboard. It works on phones, but that has not been polished.

## Reporting a phone keyboard problem

Phone keyboards, especially third-party ones, send keys in different ways. If letters come out doubled or go missing,
open [zerolatex.com/?keylog](https://zerolatex.com/?keylog). A log appears at the bottom of the page listing the key,
input and composition events the formula receives. Reproduce the problem, press "Copy log", and paste what it copied
into a [new issue](https://github.com/LaphaeL12304/ZeroLaTeX/issues) together with the keyboard's name. The log holds
only those events and the browser's user-agent string, and the page does not send it anywhere.

## Dictionary data

How common each command is comes from counting it in public datasets; a few spoken readings ("over", "to the
power", 分之) come from a dataset of formulas read aloud. The repository holds only the counts and those short phrases,
not the data itself.

| Dataset | License | Used for |
|---|---|---|
| [im2latex-100k](https://zenodo.org/records/56198) | CC0 1.0 | How often commands and combinations appear |
| [LaTeX formulae from English Wikipedia](https://zenodo.org/records/23421825) | CC BY 4.0 | How often commands and combinations appear |
| SciFormula, from [FormulaSpeech](https://huggingface.co/datasets/Stephen-Lee/FormulaSpeech_datasets) | Apache 2.0 | Spoken readings of formulas in Chinese and English |

The SciFormula authors ask to be cited:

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

## For developers

- [docs/development.md](docs/development.md): running it locally, tests, project layout.
- [docs/how-it-works.md](docs/how-it-works.md): how the matching, ranking and editing work, and how the ranking is
  evaluated.
- [pipeline/README.md](pipeline/README.md): how the dictionary was built.

## Credits and license

- Formula editing is built on [MathLive](https://github.com/arnog/mathlive) (MIT) and the KaTeX fonts that ship with
  it (SIL OFL 1.1, license inside the font files). The build writes `licenses.txt` with the licenses of everything
  bundled; the page footer links to it.
- Pinyin for the dictionary comes from [pinyin-pro](https://github.com/zh-lx/pinyin-pro) (MIT).
- ZeroLaTeX's code and dictionary are released under the [MIT License](LICENSE).

Built with AI tools: much of the code was written with Claude (Claude Code), and most of the dictionary's names and
keywords were generated by DeepSeek and Claude, then spot-checked by hand.
