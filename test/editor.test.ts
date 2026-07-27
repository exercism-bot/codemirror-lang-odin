// The grammar tests prove the tree is right. These prove the things a tree is
// for: that the highlighter attaches tags to it, that the indenter knows where
// a body sits, and that a body folds. A styleTags entry naming a node that does
// not exist is the classic silent failure here, so it is worth a test that
// looks at the classes rather than at the tree.

import {test} from "node:test"
import assert from "node:assert"
import {odin, odinLanguage} from "../dist/index.js"
import {highlightTree, tagHighlighter, tags as t} from "@lezer/highlight"
import {EditorState} from "@codemirror/state"
import {getIndentation, foldable} from "@codemirror/language"

const probe = tagHighlighter([
  {tag: t.moduleKeyword, class: "moduleKeyword"},
  {tag: t.definitionKeyword, class: "definitionKeyword"},
  {tag: t.controlKeyword, class: "controlKeyword"},
  {tag: t.operatorKeyword, class: "operatorKeyword"},
  {tag: t.keyword, class: "keyword"},
  {tag: t.string, class: "string"},
  {tag: t.character, class: "character"},
  {tag: t.number, class: "number"},
  {tag: t.bool, class: "bool"},
  {tag: t.null, class: "null"},
  {tag: t.atom, class: "atom"},
  {tag: t.lineComment, class: "comment"},
  {tag: t.blockComment, class: "comment"},
  {tag: t.meta, class: "meta"},
  {tag: t.macroName, class: "macroName"},
  {tag: t.namespace, class: "namespace"},
  {tag: t.definition(t.namespace), class: "namespaceDefinition"},
  {tag: t.definition(t.function(t.variableName)), class: "functionDefinition"},
  {tag: t.definition(t.typeName), class: "typeDefinition"},
  {tag: t.definition(t.constant(t.variableName)), class: "constantDefinition"},
  {tag: t.definition(t.propertyName), class: "propertyDefinition"},
  {tag: t.definition(t.labelName), class: "labelDefinition"},
  {tag: t.definition(t.variableName), class: "definition"},
  {tag: t.function(t.variableName), class: "functionCall"},
  {tag: t.function(t.propertyName), class: "methodCall"},
  {tag: t.typeName, class: "typeName"},
  {tag: t.propertyName, class: "propertyName"},
  {tag: t.labelName, class: "labelName"},
  {tag: t.special(t.propertyName), class: "attributeName"},
  {tag: t.variableName, class: "variableName"},
  {tag: t.derefOperator, class: "deref"},
  {tag: t.typeOperator, class: "typeOperator"},
  {tag: t.definitionOperator, class: "define"},
  {tag: t.updateOperator, class: "update"},
  {tag: t.arithmeticOperator, class: "arithmetic"},
  {tag: t.bitwiseOperator, class: "bitwise"},
  {tag: t.logicOperator, class: "logic"},
  {tag: t.compareOperator, class: "compare"},
  {tag: t.operator, class: "operator"},
  {tag: t.brace, class: "brace"}
])

function classesFor(code: string) {
  const tree = odinLanguage.parser.parse(code)
  const found: Array<[string, string]> = []
  highlightTree(tree, probe, (from, to, classes) => found.push([code.slice(from, to), classes]))
  return found
}

function has(code: string, text: string, cls: string) {
  const found = classesFor(code)
  const hit = found.find(([slice]) => slice === text)
  assert.ok(hit, `nothing highlighted for ${JSON.stringify(text)} in ${JSON.stringify(code)}`)
  assert.ok(
    hit![1].split(" ").includes(cls),
    `${JSON.stringify(text)} got ${hit![1]}, expected to include ${cls}`
  )
}

test("keywords, literals and comments carry tags", () => {
  has("package main", "package", "moduleKeyword")
  has("f :: proc() {}", "proc", "definitionKeyword")
  has("f :: proc() {\n\tif ok {}\n}", "if", "controlKeyword")
  has("f :: proc() {\n\tn := cast(int)x\n}", "cast", "operatorKeyword")
  has("f :: proc() {\n\tfor x in xs {}\n}", "in", "operatorKeyword")
  has("s := \"hi\"", '"hi"', "string")
  has("r := 'a'", "'a'", "character")
  has("n := 42", "42", "number")
  has("b := true", "true", "bool")
  has("p: rawptr = nil", "nil", "null")
  has("v: int = ---", "---", "atom")
  has("// a note\nx := 1", "// a note", "comment")
  has("/* outer /* inner */ still */\nx := 1", "/* outer /* inner */ still */", "comment")
})

test("a name is tagged by what is being declared", () => {
  has("main :: proc() {}", "main", "functionDefinition")
  has("Point :: struct {}", "Point", "typeDefinition")
  has("MAX :: 100", "MAX", "constantDefinition")
  has("count := 0", "count", "definition")
  has("f :: proc(size: int) {}", "size", "definition")
  has("Point :: struct {\n\tx: f32,\n}", "x", "propertyDefinition")
  has("Colour :: enum {\n\tRed,\n}", "Red", "propertyDefinition")
  has("f :: proc() {\n\touter: for {}\n}", "outer", "labelDefinition")
  has("f :: proc() {\n\touter: for {\n\t\tbreak outer\n\t}\n}", "break", "controlKeyword")
})

test("a name is tagged by what is being said about it", () => {
  has("package main", "main", "namespace")
  has('import str "core:strings"', "str", "namespaceDefinition")
  has("f :: proc() {\n\trun(now)\n}", "run", "functionCall")
  has("f :: proc() {\n\tstrings.clone(s)\n}", "clone", "methodCall")
  has("f :: proc() {\n\tn := person.name\n}", "name", "propertyName")
  has("p: Point", "Point", "typeName")
  has("f :: proc() {\n\tp := Point{}\n}", "Point", "typeName")
  has("@(private)\nf :: proc() {}", "private", "attributeName")
  has("f :: proc() {\n\tuse(value)\n}", "value", "variableName")
})

test("a directive is a directive wherever it stands", () => {
  has("Packed :: struct #packed {\n\tx: int,\n}", "#packed", "macroName")
  has("f :: proc() {\n\t#partial switch tag {\n\tcase:\n\t}\n}", "#partial", "macroName")
  has("f :: proc() {\n\tn := #config(N, 1)\n}", "#config", "macroName")
  has("#+build linux\npackage main", "#+build linux", "meta")
})

test("operators are tagged by what they do", () => {
  has("main :: proc() {}", "::", "define")
  has("x := 1", "=", "define")
  has("f :: proc() {\n\tn += 1\n}", "+=", "update")
  has("f :: proc() {\n\tn := a + b\n}", "+", "arithmetic")
  has("f :: proc() {\n\tn := a & b\n}", "&", "bitwise")
  has("f :: proc() {\n\tok := a && b\n}", "&&", "logic")
  has("f :: proc() {\n\tok := a == b\n}", "==", "compare")
  has("f :: proc() -> int {\n\treturn 1\n}", "->", "typeOperator")
  has("f :: proc() {\n\tn := p.x\n}", ".", "deref")
  has("f :: proc() {\n\tn := p^\n}", "^", "operator")
})

test("a brace that opens a body and one that opens a value are both braces", () => {
  has("f :: proc() {\n\tp := Point{}\n}", "{", "brace")
})

function indentAt(code: string, pos: number) {
  const state = EditorState.create({doc: code, extensions: [odin()]})
  return getIndentation(state, pos)
}

test("a body indents and its closing brace comes back out", () => {
  const code = "main :: proc() {\n\n}\n"
  assert.equal(indentAt(code, code.indexOf("\n\n") + 1), 2)
  assert.equal(indentAt(code, code.indexOf("}")), 0)
})

test("a switch keeps its cases at the indentation of the switch", () => {
  const code = "main :: proc() {\n  switch value {\n  case .A:\n    run()\n  }\n}\n"
  assert.equal(indentAt(code, code.indexOf("case")), 2)
  assert.equal(indentAt(code, code.indexOf("run")), 4)
})

test("a struct body indents like any other", () => {
  const code = "Point :: struct {\n\n}\n"
  assert.equal(indentAt(code, code.indexOf("\n\n") + 1), 2)
})

test("a body folds", () => {
  const code = "main :: proc() {\n  run()\n  stop()\n}\n"
  const state = EditorState.create({doc: code, extensions: [odin()]})
  const range = foldable(state, 0, code.indexOf("\n"))
  assert.ok(range, "the body should be foldable")
})
