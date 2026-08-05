## 0.1.2 (2026-08-06)

The repository link, which npm renders as a link and a browser cannot follow
with `git+` in front of it.

## 0.1.1 (2026-07-29)

A line in the README saying what this was written for, and a link to the
platform it was written for. Nothing in the code changed.

## 0.1.0 (2026-07-27)

### First release

Odin language support: a Lezer grammar covering Odin dev-2025-04, plus
highlighting, folding, indentation and completion.

CodeMirror has never shipped Odin, and no Lezer grammar for it existed anywhere,
so there was nothing to be compatible with. There is not even a CodeMirror 5
stream mode to fall back on, which is what other languages without a grammar
get.

The grammar was developed against the 1090 files of the standard library that
ships with the compiler, of which 99.91% parse with no error node.
