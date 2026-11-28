// These check which options completion offers at a given place in a file.
// A `|` in the code marks the cursor.

import {test} from "node:test"
import assert from "node:assert"
import {odin} from "../dist/index.js"
import {EditorState} from "@codemirror/state"
import {ensureSyntaxTree} from "@codemirror/language"
import {CompletionContext} from "@codemirror/autocomplete"
import type {Completion, CompletionResult, CompletionSource} from "@codemirror/autocomplete"

function complete(code: string, explicit = true): Completion[] {
  const pos = code.indexOf("|")
  const doc = code.slice(0, pos) + code.slice(pos + 1)
  const created = EditorState.create({doc, extensions: [odin()]})
  // EditorState.create only parses for a short time. Finish the parse, and
  // take the state that holds the finished tree, so a busy machine never
  // hands the source a half-built one.
  ensureSyntaxTree(created, created.doc.length, 5000)
  const state = created.update({}).state
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos)
  const options: Completion[] = []
  for (const source of sources) {
    const result = source(new CompletionContext(state, pos, explicit)) as CompletionResult | null
    if (result) options.push(...result.options)
  }
  return options
}

const labels = (code: string) => complete(code).map(o => o.label)

function offers(code: string, ...expected: string[]) {
  const got = labels(code)
  for (const label of expected) assert.ok(got.includes(label), `${label} offered in ${JSON.stringify(code)}`)
}

function omits(code: string, ...unexpected: string[]) {
  const got = labels(code)
  for (const label of unexpected) assert.ok(!got.includes(label), `${label} not offered in ${JSON.stringify(code)}`)
}

const head = 'package main\n\nimport "core:fmt"\nimport "core:strings"\n\n'

test("keywords, builtin types and procedures, and snippets", () => {
  offers(head + "main :: proc() {\n\t|\n}", "for", "defer", "return", "int", "string", "len", "append", "make", "delete")
  offers("|", "package", "import", "main", "proc", "struct", "enum")
})

test("snippets carry their constructs", () => {
  const fors = complete(head + "f :: proc() {\n\t|\n}").filter(o => o.label == "for")
  assert.ok(fors.some(o => o.detail == "in loop"))
  assert.ok(fors.some(o => o.detail == "range loop"))
})

test("top-level declarations are offered everywhere in the file", () => {
  const code = head + "f :: proc() {\n\t|\n}\nMAX :: 10\nPoint :: struct { x, y: int }\ncount := 0\n"
  offers(code, "f", "MAX", "Point", "count", "fmt", "strings")
})

test("parameters and named results are offered only inside their procedure", () => {
  offers(head + "twice :: proc(value: int) -> (result: int) {\n\treturn |\n}", "value", "result")
  omits(head + "twice :: proc(value: int) -> int { return value }\nother :: proc() {\n\t|\n}", "value")
})

test("a local variable is offered after its declaration and not before", () => {
  offers(head + "f :: proc() {\n\ttotal := 0\n\t|\n}", "total")
  omits(head + "f :: proc() {\n\t|\n\ttotal := 0\n}", "total")
  omits(head + "f :: proc() {\n\t{\n\t\tinner := 1\n\t}\n\t|\n}", "inner")
})

test("names bound by for, if and switch heads stay in their statement", () => {
  offers(head + "f :: proc(xs: []int) {\n\tfor x, i in xs {\n\t\t|\n\t}\n}", "x", "i", "xs")
  omits(head + "f :: proc(xs: []int) {\n\tfor x in xs {}\n\t|\n}", "x")
  offers(head + "f :: proc() {\n\tfor j := 0; j < 3; j += 1 {\n\t\t|\n\t}\n}", "j")
  offers(head + "f :: proc() {\n\tif y := 2; y > 1 {\n\t\t|\n\t}\n}", "y")
  offers(head + "Shape :: union { int, f64 }\nf :: proc(s: Shape) {\n\tswitch v in s {\n\tcase int:\n\t\t|\n\t}\n}", "v")
})

test("type parameters are offered in their procedure", () => {
  offers(head + "first :: proc(xs: []$T) -> T {\n\treturn |\n}", "T", "xs")
})

test("package members after the package name", () => {
  offers(head + "f :: proc() {\n\tfmt.|\n}", "println", "printf", "tprintf", "aprintf")
  offers(head + "f :: proc() {\n\tstrings.|\n}", "split", "contains", "to_upper", "Builder")
  omits(head + "f :: proc() {\n\tfmt.|\n}", "for", "split")
  const println = complete(head + "f :: proc() {\n\tfmt.|\n}").find(o => o.label == "println")
  assert.ok(println?.detail?.startsWith("(args: ..any"))
})

test("an aliased import or a nested path finds its package", () => {
  offers('package main\nimport str "core:strings"\nf :: proc() {\n\tstr.|\n}', "split")
  offers('package main\nimport "core:math/rand"\nf :: proc() {\n\trand.|\n}', "int_max", "shuffle")
  offers('package main\nimport "core:slice"\nf :: proc() {\n\tslice.|\n}', "sort", "contains", "reverse")
  offers('package main\nimport "core:math"\nf :: proc() {\n\tmath.|\n}', "sqrt", "abs", "PI")
})

test("a common package is completed before its import is written", () => {
  offers("package main\nf :: proc() {\n\tstrings.|\n}", "split")
})

test("struct fields after a variable of that type", () => {
  const types = head + "Point :: struct { x, y: int }\nOther :: struct { name: string }\n"
  offers(types + "f :: proc() {\n\tp := Point{}\n\tp.|\n}", "x", "y")
  omits(types + "f :: proc() {\n\tp := Point{}\n\tp.|\n}", "name")
  offers(types + "f :: proc(p: ^Point) {\n\tp.|\n}", "x", "y")
  offers(types + "f :: proc() {\n\tp: Point\n\tp.|\n}", "x")
})

test("enum members after the enum's name and after a bare dot", () => {
  const types = head + "Color :: enum { Red, Green, Blue }\n"
  offers(types + "f :: proc() {\n\tc := Color.|\n}", "Red", "Green", "Blue")
  offers(types + "f :: proc(c: Color) -> bool {\n\treturn c == .|\n}", "Red", "Blue")
})

test("import paths inside an import's string", () => {
  offers('package main\nimport "core:|"', "core:fmt", "core:strings", "core:math/rand")
})

test("directives after a hash and attributes inside @()", () => {
  offers(head + "f :: proc(x: int) {\n\t#|\n}", "#partial", "#no_bounds_check")
  offers(head + "@(|)\nf :: proc() {}", "test", "private", "require_results")
})

test("nothing inside strings and comments", () => {
  assert.deepStrictEqual(labels(head + 'f :: proc() {\n\ts := "a|b"\n}'), [])
  assert.deepStrictEqual(labels(head + "// a comment |\n"), [])
  assert.deepStrictEqual(labels(head + "/* a | */"), [])
})

test("nothing while typing nothing, unless asked", () => {
  const pos = head.length
  const doc = head
  const created = EditorState.create({doc, extensions: [odin()]})
  ensureSyntaxTree(created, doc.length, 5000)
  const state = created.update({}).state
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos)
  for (const source of sources) assert.strictEqual(source(new CompletionContext(state, pos, false)), null)
})
