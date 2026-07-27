import {ContextTracker, ExternalTokenizer, InputStream, Stack} from "@lezer/lr"
import {
  LineComment,
  BlockComment,
  FileTag,
  BlockBrace,
  LiteralBrace,
  ProcDefine,
  TypeDefine,
  ConstDefine,
  DeclName,
  LabelName,
  RangeIn,
  insertedSemi,
  space,
  identifier,
  Number,
  String,
  RawString,
  Rune,
  Undefined,
  Boolean,
  Nil,
  Wildcard,
  closeParen,
  closeBracket,
  closeBrace,
  pointer,
  question,
  _break,
  _continue,
  _return,
  fallthrough,
  context,
  typeid,
  or_return,
  or_break,
  or_continue,
  not,
  _else,
  where
} from "./parser.terms.js"

const enum Ch {
  EOF = -1,
  Tab = 9,
  Newline = 10,
  Return = 13,
  Space = 32,
  Bang = 33,
  ParenR = 41,
  Star = 42,
  Slash = 47,
  Zero = 48,
  Nine = 57,
  Colon = 58,
  Comma = 44,
  Dollar = 36,
  Hash = 35,
  UpperA = 65,
  UpperZ = 90,
  Underscore = 95,
  LowerA = 97,
  BraceL = 123,
  BraceR = 125,
  Dot = 46,
  Plus = 43,
  Minus = 45,
  LowerB = 98,
  LowerD = 100,
  LowerE = 101,
  UpperE = 69,
  LowerH = 104,
  LowerI = 105,
  LowerJ = 106,
  LowerK = 107,
  LowerO = 111,
  LowerX = 120,
  LowerZ = 122,
  Latin1 = 161
}

function isSpace(ch: number) {
  return ch == Ch.Space || ch == Ch.Tab || ch == Ch.Return
}

// Odin takes anything above Latin-1 as a letter, so `τ :: TAU` is a constant
// like any other. The grammar's own identifier rule says the same.
function isWordChar(ch: number) {
  return (
    ch == Ch.Underscore ||
    (ch >= Ch.Zero && ch <= Ch.Nine) ||
    (ch >= Ch.UpperA && ch <= Ch.UpperZ) ||
    (ch >= Ch.LowerA && ch <= Ch.LowerZ) ||
    ch >= Ch.Latin1
  )
}

// The word that starts `offset` characters ahead, or "" where no word stands.
function wordAt(input: InputStream, offset: number) {
  let word = ""
  for (let pos = offset; isWordChar(input.peek(pos)); pos++) {
    word += charFrom(input.peek(pos))
  }
  return word
}

// `String` here is Odin's string token, so the global has to be named.
function charFrom(ch: number) {
  return globalThis.String.fromCharCode(ch)
}

// ── Comments ──────────────────────────────────────────────────────────────────

/// Odin's block comments nest: a comment opened inside a comment has to be
/// closed twice, and the first closing delimiter ends the inner one rather than
/// both, which is one comment where most languages see two. Counting that is
/// the reason this is here rather than in the grammar's own tokenizer. `#!`
/// opens a line comment as well, which is what lets a file with a shebang line
/// be read as Odin.
export const comments = new ExternalTokenizer((input: InputStream) => {
  if (input.next == Ch.Hash) {
    if (input.peek(1) != Ch.Bang) return
    input.advance(2)
    while (input.next != Ch.EOF && input.next != Ch.Newline) input.advance()
    input.acceptToken(LineComment)
    return
  }

  if (input.next != Ch.Slash) return
  const second = input.peek(1)

  if (second == Ch.Slash) {
    input.advance(2)
    while (input.next != Ch.EOF && input.next != Ch.Newline) input.advance()
    input.acceptToken(LineComment)
    return
  }

  if (second == Ch.Star) {
    input.advance(2)
    let depth = 1
    while (depth > 0 && input.next != Ch.EOF) {
      if (input.next == Ch.Slash && input.peek(1) == Ch.Star) {
        depth++
        input.advance(2)
      } else if (input.next == Ch.Star && input.peek(1) == Ch.Slash) {
        depth--
        input.advance(2)
      } else {
        input.advance()
      }
    }
    input.acceptToken(BlockComment)
  }
})

// ── Braces ────────────────────────────────────────────────────────────────────

/// Odin writes a body and a compound literal with the same brace, and which is
/// meant depends on where the brace stands rather than on what follows it.
/// `if x == Foo {` is a condition and a body; `x := Foo{}` is a value. The
/// parser knows where a body may stand, so it is asked: where one may, the brace
/// opens a body, and everywhere else it opens a literal.
///
/// That is Odin's own rule rather than a guess. Its parser refuses to read a
/// compound literal in the head of an `if`, a `for` or a `switch` unless it is
/// parenthesised, and those heads are exactly the places where a body could
/// stand instead.
export const braces = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (input.next != Ch.BraceL) return
  if (stack.canShift(BlockBrace)) {
    input.advance()
    input.acceptToken(BlockBrace)
  } else if (stack.canShift(LiteralBrace)) {
    input.advance()
    input.acceptToken(LiteralBrace)
  }
})

// ── Declarations ──────────────────────────────────────────────────────────────

const typeWords = new Set(["struct", "union", "enum", "bit_field", "distinct"])

/// `main :: proc() {}`, `Point :: struct {}` and `MAX :: 100` read the same
/// until their value ends, which is far too late to give the declaration a name
/// a highlighter can use. One word of lookahead past the `::` settles it, and
/// the parser is handed a different token for each of the three.
///
/// Only the doubled colon is read here. The single colon of `x: proc()` is left
/// alone, so a variable whose type happens to be a procedure is still a
/// variable.
export const defines = new ExternalTokenizer((input: InputStream) => {
  if (input.next != Ch.Colon || input.peek(1) != Ch.Colon) return

  let at = 2
  while (isSpace(input.peek(at))) at++
  const tagged = input.peek(at) == Ch.Hash
  const word = wordAt(input, tagged ? at + 1 : at)

  input.advance(2)
  if (tagged) input.acceptToken(word == "type" ? TypeDefine : ConstDefine)
  else if (word == "proc") input.acceptToken(ProcDefine)
  else input.acceptToken(typeWords.has(word) ? TypeDefine : ConstDefine)
})

/// Odin reads a list of names and only then looks for the colon that says they
/// were names: `x, y := f()` and `x, y = f()` are the same list, and what tells
/// them apart is written behind both. An LR parser cannot hold two readings open
/// that long, so the lookahead happens here, one word earlier. An identifier
/// that a colon follows, over nothing but more names and commas, is a name being
/// declared; every other identifier is an expression.
///
/// The parser is asked first. This only runs where a declaration could stand, so
/// the colon of `x ? a : b`, of `case Foo:` and of `xs[a:b]` is never mistaken
/// for the colon of a declaration.
export const names = new ExternalTokenizer((input: InputStream) => {
  if (!isWordChar(input.next) || (input.next >= Ch.Zero && input.next <= Ch.Nine)) return
  if (keywords.has(wordAt(input, 0))) return

  let pos = 0
  for (;;) {
    if (input.peek(pos) == Ch.Dollar) pos++
    const start = pos
    while (isWordChar(input.peek(pos))) pos++
    if (pos == start || pos > 500) return

    while (isSpace(input.peek(pos))) pos++
    const next = input.peek(pos)
    if (next == Ch.Colon) break
    if (next != Ch.Comma) return

    pos++
    while (isSpace(input.peek(pos)) || input.peek(pos) == Ch.Newline) pos++
  }

  const token = labelled(input, pos) ? LabelName : DeclName
  let length = 0
  while (isWordChar(input.peek(length))) length++
  input.advance(length)
  input.acceptToken(token)
})

// Odin's reserved words, which no declaration can be named after. `case:` ends a
// switch's default clause and is the reason this list is here: a keyword with a
// colon behind it looks exactly like a name being declared. `typeid` is left out
// of it because `base:builtin` declares `typeid :: typeid`, which is the one
// place a keyword really is a name.
const keywords = new Set([
  "import", "foreign", "package", "when", "where", "if", "else", "for",
  "switch", "in", "not_in", "do", "case", "break", "continue", "fallthrough",
  "defer", "return", "proc", "struct", "union", "enum", "bit_set", "bit_field",
  "map", "dynamic", "auto_cast", "cast", "transmute", "distinct", "using",
  "context", "or_else", "or_return", "or_break", "or_continue", "asm", "inline",
  "no_inline", "matrix"
])

// ── Numbers ───────────────────────────────────────────────────────────────────

// `digit_val` from Odin's tokenizer: a letter counts as a digit in whatever base
// is large enough to hold it, which is what lets one scanner read binary,
// octal, decimal, dozenal and hexadecimal.
function digitValue(ch: number) {
  if (ch >= Ch.Zero && ch <= Ch.Nine) return ch - Ch.Zero
  if (ch >= Ch.LowerA && ch <= Ch.LowerZ) return ch - Ch.LowerA + 10
  if (ch >= Ch.UpperA && ch <= Ch.UpperZ) return ch - Ch.UpperA + 10
  return 16
}

function mantissa(input: InputStream, pos: number, base: number) {
  while (digitValue(input.peek(pos)) < base || input.peek(pos) == Ch.Underscore) pos++
  return pos
}

// An exponent, and behind it the suffix that makes a number imaginary.
function exponent(input: InputStream, pos: number) {
  const next = input.peek(pos)
  if (next == Ch.LowerE || next == Ch.UpperE) {
    let after = pos + 1
    const sign = input.peek(after)
    if (sign == Ch.Plus || sign == Ch.Minus) after++
    if (digitValue(input.peek(after)) < 10) pos = mantissa(input, after, 10)
  }
  const suffix = input.peek(pos)
  if (suffix == Ch.LowerI || suffix == Ch.LowerJ || suffix == Ch.LowerK) pos++
  return pos
}

const bases: Record<number, number> = {
  [Ch.LowerB]: 2,
  [Ch.LowerO]: 8,
  [Ch.LowerD]: 10,
  [Ch.LowerZ]: 12,
  [Ch.LowerX]: 16,
  [Ch.LowerH]: 16
}

/// `1.` is a float and `1..<n` is a range from 1. A token rule reads as far as
/// it can and would take the range's first dot for the point of the number, so
/// numbers are scanned here, where the character behind the dot can be looked at
/// first. Odin's own scanner does exactly that, and this is a reading of it,
/// down to the letters that count as digits in `0z` and `0h`.
export const numbers = new ExternalTokenizer((input: InputStream) => {
  let pos = 0

  if (input.next == Ch.Dot) {
    if (digitValue(input.peek(1)) >= 10) return
    pos = exponent(input, mantissa(input, 1, 10))
  } else if (digitValue(input.next) >= 10) {
    return
  } else {
    const base = input.next == Ch.Zero ? bases[input.peek(1)] : undefined
    if (base) {
      pos = mantissa(input, 2, base)
    } else {
      pos = mantissa(input, 0, 10)
      if (input.peek(pos) == Ch.Dot && input.peek(pos + 1) != Ch.Dot) {
        pos = mantissa(input, pos + 1, 10)
      }
      pos = exponent(input, pos)
    }
  }

  input.advance(pos)
  input.acceptToken(Number)
})

/// `x in xs` asks whether a map or a set holds something, and `for x in xs`
/// walks it. The same word means both, and which one is meant is settled by
/// where it stands rather than by anything around it: in the head of a `for` or
/// a type switch it walks, and nowhere else does it. Odin's parser says so by
/// turning the operator off while it reads those heads, and this says it by
/// handing the parser a token that only a range clause takes, where only a range
/// clause could stand.
export const rangeIn = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (!stack.canShift(RangeIn) || wordAt(input, 0) != "in") return
  input.advance(2)
  input.acceptToken(RangeIn)
})

// The words that can only be a labelled statement rather than a type, which is
// all that separates `loop: for {}` from `x: int`. Odin's parser makes the same
// check, and for the same reason.
const labelledStatement = new Set(["for", "if", "switch", "when"])
const labelledDirective = new Set(["partial", "reverse", "unroll"])

// `pos` stands on the colon that ended the name list.
function labelled(input: InputStream, pos: number) {
  let at = pos + 1
  while (isSpace(input.peek(at))) at++
  if (input.peek(at) == Ch.BraceL) return true
  if (input.peek(at) == Ch.Hash) return labelledDirective.has(wordAt(input, at + 1))
  return labelledStatement.has(wordAt(input, at))
}

// ── Semicolons ────────────────────────────────────────────────────────────────

// The tokens Odin's own tokenizer treats as able to end a statement. A line
// break after one of these is a semicolon; a line break after anything else is
// whitespace, which is what lets an expression run over as many lines as it
// likes.
//
// `!` is one more than Odin's list holds. It ends `proc() -> !`, the procedure
// that never returns, and it ends nothing else, since every other `!` stands in
// front of what it negates.
const endsStatement = new Set([
  identifier,
  Number,
  String,
  RawString,
  Rune,
  Boolean,
  Nil,
  Wildcard,
  Undefined,
  closeParen,
  closeBracket,
  closeBrace,
  pointer,
  question,
  _break,
  _continue,
  _return,
  fallthrough,
  context,
  typeid,
  or_return,
  or_break,
  or_continue,
  not
])

const ignored = new Set([space, LineComment, BlockComment, FileTag])

export const trackTokens = new ContextTracker<boolean>({
  start: false,
  shift: (context, term) => (ignored.has(term) ? context : endsStatement.has(term)),
  hash: context => (context ? 1 : 0)
})

// Whether what stands after a line break carries on the statement in front of
// it: a brace that opens a body, an `else`, or a `where` clause under the
// signature it constrains. Each is asked of the parser rather than assumed, so a
// brace opening a block of its own still gets its semicolon.
function continuesStatement(input: InputStream, from: number, stack: Stack) {
  for (let pos = from; ; pos++) {
    const ch = input.peek(pos)
    if (ch == Ch.EOF) return false
    if (ch == Ch.Newline || isSpace(ch)) continue
    if (ch == Ch.Slash && input.peek(pos + 1) == Ch.Slash) {
      while (input.peek(pos) != Ch.Newline && input.peek(pos) != Ch.EOF) pos++
      continue
    }
    if (ch == Ch.BraceL) return stack.canShift(BlockBrace)
    if (isWordChar(ch)) {
      const word = wordAt(input, pos)
      if (word == "else") return stack.canShift(_else)
      if (word == "where") return stack.canShift(where)
      return false
    }
    return false
  }
}

/// The semicolon Odin inserts at a line break, and the reason its source almost
/// never writes one. It arrives with no width, at the end of the line rather
/// than the start of the next, so a statement ends where it looks like it ends.
///
/// Three things standing after the break take it back: a brace where a body
/// could stand, which is what lets a procedure or a struct put its brace on a
/// line of its own, an `else`, which belongs to the `if` above it, and a
/// `where`, which belongs to the signature above it.
///
/// A closing brace or parenthesis ends a statement as surely as a line break
/// does, so `{ x := 1 }` needs no semicolon written in it either. That one is
/// not asked of the token behind it, because Odin's parser does not ask either:
/// its `expect_semicolon` takes a closing bracket for an answer whatever stands
/// in front of it, which is what lets a list end on its comma.
export const semicolons = new ExternalTokenizer(
  (input: InputStream, stack: Stack) => {
    for (let offset = 0; ; offset++) {
      const next = input.peek(offset)
      if (next == Ch.EOF || next == Ch.ParenR || next == Ch.BraceR)
        return input.acceptToken(insertedSemi)
      if (!stack.context) return
      if (next == Ch.Newline || (next == Ch.Slash && input.peek(offset + 1) == Ch.Slash)) {
        if (!continuesStatement(input, offset, stack)) input.acceptToken(insertedSemi)
        return
      }
      if (!isSpace(next)) return
    }
  },
  {contextual: true}
)
