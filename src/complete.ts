import {syntaxTree} from "@codemirror/language"
import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  completeFromList,
  snippetCompletion as snip
} from "@codemirror/autocomplete"
import {SyntaxNode} from "@lezer/common"
import {packageData, packagePaths, builtinData} from "./packages.js"

const kinds: {[letter: string]: string} = {f: "function", t: "type", c: "constant", v: "variable"}

function readList(data: string): Completion[] {
  return data.split("\n").map(line => {
    const [label, kind, detail] = line.split("\t")
    return detail ? {label, type: kinds[kind], detail} : {label, type: kinds[kind]}
  })
}

const memberCache: {[path: string]: readonly Completion[]} = {}

/// The public names of a package, given its import path, such as
/// `"core:strings"`. Returns null for a package the list doesn't cover.
export function packageMembers(path: string): readonly Completion[] | null {
  if (!(path in packageData)) return null
  return memberCache[path] || (memberCache[path] = readList(packageData[path]))
}

// The name an import binds when it has no alias: the last part of its path.
function defaultName(path: string) {
  return path.replace(/^\w+:/, "").split("/").pop()!
}

const knownPackages: {[name: string]: string} = Object.fromEntries(
  Object.keys(packageData).map(path => [defaultName(path), path])
)

const keywords = (
  "package import foreign using when where if else for switch in not_in do case break " +
  "continue fallthrough defer return proc struct union enum bit_set bit_field map dynamic " +
  "auto_cast cast transmute distinct context or_else or_return or_break or_continue asm " +
  "matrix typeid true false nil"
)
  .split(" ")
  .map(label => ({label, type: "keyword"}))

const types = [
  "bool", "b8", "b16", "b32", "b64",
  "int", "i8", "i16", "i32", "i64", "i128",
  "uint", "u8", "u16", "u32", "u64", "u128", "uintptr",
  "i16le", "i32le", "i64le", "u16le", "u32le", "u64le",
  "i16be", "i32be", "i64be", "u16be", "u32be", "u64be",
  "f16", "f32", "f64", "complex32", "complex64", "complex128",
  "quaternion64", "quaternion128", "quaternion256",
  "rune", "string", "cstring", "rawptr", "any", "byte", "typeid"
].map(label => ({label, type: "type"}))

// The procedures the compiler itself provides. The ones written in Odin, such
// as `append` and `make`, come from base:runtime with their signatures.
const compilerBuiltins = [
  "len", "cap", "size_of", "align_of", "offset_of", "type_of", "type_info_of", "typeid_of",
  "swizzle", "complex", "quaternion", "real", "imag", "jmag", "kmag", "conj", "expand_values",
  "compress_values", "min", "max", "abs", "clamp", "soa_zip", "soa_unzip", "raw_data",
  "unreachable"
].map(label => ({label, type: "function"}))

const builtins = [
  ...compilerBuiltins,
  ...readList(builtinData).filter(o => !compilerBuiltins.some(c => c.label == o.label))
]

const directives = [
  "#assert", "#align", "#any_int", "#bounds_check", "#by_ptr", "#c_vararg", "#caller_location",
  "#caller_expression", "#config", "#const", "#defined", "#directory", "#exists", "#file",
  "#force_inline", "#force_no_inline", "#hash", "#line", "#load", "#load_directory",
  "#location", "#max_field_align", "#min_field_align", "#no_alias", "#no_bounds_check",
  "#no_copy", "#no_nil", "#no_type_assert", "#optional_ok", "#packed", "#panic", "#partial",
  "#procedure", "#raw_union", "#relative", "#reverse", "#row_major", "#shared_nil", "#simd",
  "#soa", "#sparse", "#subtype", "#type", "#type_assert", "#unroll"
].map(label => ({label, type: "keyword"}))

const attributes = [
  "private", "require_results", "test", "init", "fini", "export", "link_name",
  "link_prefix", "default_calling_convention", "deferred_in", "deferred_out",
  "deferred_none", "deprecated", "disabled", "cold", "optimization_mode", "static",
  "thread_local", "rodata", "builtin", "no_instrumentation", "require", "objc_name"
].map(label => ({label, type: "property"}))

/// Snippets for the constructs an Odin file is made of.
export const snippets: readonly Completion[] = [
  snip("package ${main}", {label: "package", detail: "clause", type: "keyword"}),
  snip('import "core:${fmt}"', {label: "import", detail: "package", type: "keyword"}),
  snip("main :: proc() {\n\t${}\n}", {label: "main", detail: "procedure", type: "keyword"}),
  snip("${name} :: proc(${}) -> ${int} {\n\t${}\n}", {label: "proc", detail: "definition", type: "keyword"}),
  snip("${Name} :: struct {\n\t${field}: ${int},\n}", {label: "struct", detail: "definition", type: "keyword"}),
  snip("${Name} :: enum {\n\t${A},\n\t${B},\n}", {label: "enum", detail: "definition", type: "keyword"}),
  snip("${Name} :: union {\n\t${int},\n\t${string},\n}", {label: "union", detail: "definition", type: "keyword"}),
  snip("${Name} :: distinct ${int}", {label: "distinct", detail: "type", type: "keyword"}),
  snip("if ${} {\n\t${}\n}", {label: "if", detail: "block", type: "keyword"}),
  snip("if ${} {\n\t${}\n} else {\n\t${}\n}", {label: "if", detail: "/ else block", type: "keyword"}),
  snip("when ${ODIN_OS} == ${.Linux} {\n\t${}\n}", {label: "when", detail: "block", type: "keyword"}),
  snip("for ${item} in ${items} {\n\t${}\n}", {label: "for", detail: "in loop", type: "keyword"}),
  snip("for ${item}, ${i} in ${items} {\n\t${}\n}", {label: "for", detail: "in loop with index", type: "keyword"}),
  snip("for ${i} in ${0}..<${n} {\n\t${}\n}", {label: "for", detail: "range loop", type: "keyword"}),
  snip("for ${i} := 0; ${i} < ${n}; ${i} += 1 {\n\t${}\n}", {label: "for", detail: "loop", type: "keyword"}),
  snip("for ${} {\n\t${}\n}", {label: "for", detail: "while loop", type: "keyword"}),
  snip("switch ${} {\n\tcase ${}:\n\t\t${}\n\tcase:\n\t\t${}\n}", {label: "switch", detail: "statement", type: "keyword"}),
  snip("switch ${v} in ${value} {\n\tcase ${int}:\n\t\t${}\n}", {label: "switch", detail: "type switch", type: "keyword"}),
  snip("defer ${}", {label: "defer", detail: "statement", type: "keyword"}),
  snip("@(test)\n${test_name} :: proc(t: ^testing.T) {\n\t${}\n}", {label: "test", detail: "procedure", type: "keyword"})
]

// Nodes that open a scope. Walking an outer scope, the walker leaves their
// insides alone, so the parameters of one procedure are never offered in
// another.
const scopeNodes = new Set([
  "ProcedureLiteral", "Block", "ForStatement", "IfStatement", "SwitchStatement",
  "CaseClause", "StructType", "UnionType", "EnumType", "BitFieldType"
])

// In these, a name declared further down is not yet in scope. At the top of a
// file every declaration is in scope everywhere.
const ordered = new Set(["Block", "CaseClause"])

function kindOf(decl: SyntaxNode): string {
  switch (decl.name) {
    case "ProcedureDeclaration": return "function"
    case "ConstantDeclaration": return "constant"
    case "TypeDeclaration": {
      const value = decl.lastChild
      return value?.name == "EnumType" ? "enum" : value?.name == "StructType" ? "class" : "type"
    }
    default: return "variable"
  }
}

type Found = Map<string, {option: Completion, node: SyntaxNode}>

function add(name: SyntaxNode, type: string, ctx: Walk, detail?: string) {
  if (name.from <= ctx.pos && name.to >= ctx.pos) return
  const label = ctx.doc.slice(name.from, name.to)
  const option = detail ? {label, type, detail} : {label, type}
  if (!ctx.found.has(label)) ctx.found.set(label, {option, node: name})
}

interface Walk { doc: string, pos: number, found: Found }

const declarationNodes = new Set([
  "VariableDeclaration", "ConstantDeclaration", "ProcedureDeclaration", "TypeDeclaration"
])

// Takes the names that the statements in `node` declare into its scope.
function gather(node: SyntaxNode, limit: number, ctx: Walk) {
  for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
    if (ch.from >= limit) break
    if (declarationNodes.has(ch.name)) {
      const type = kindOf(ch)
      for (const name of ch.getChildren("DeclName")) add(name, type, ctx)
    } else if (ch.name == "ImportDeclaration") {
      // An import with no alias binds the last part of its path, so
      // `import "core:math/rand"` binds `rand`. The option keeps the path, so
      // completion after the dot can find the package.
      const alias = ch.getChild("ImportAlias")?.getChild("Identifier")
      const path = ch.getChild("String")
      const text = path ? ctx.doc.slice(path.from + 1, path.to - 1) : ""
      if (alias) add(alias, "namespace", ctx, text)
      else if (path && /^\w+$/.test(defaultName(text)) && !ctx.found.has(defaultName(text))) {
        const label = defaultName(text)
        ctx.found.set(label, {option: {label, type: "namespace", detail: text}, node: path})
      }
    } else if (/^(AttributedStatement|TagStatement|ForeignBlock|WhenStatement|DoBody)$/.test(ch.name)) {
      // These wrap ordinary statements, and the declarations inside a `when`
      // or a foreign block belong to the scope around it.
      gather(ch, limit, ctx)
    } else if (ch.name == "Block" && /^(ForeignBlock|WhenStatement)$/.test(node.name)) {
      gather(ch, limit, ctx)
    }
  }
}

// The names a range clause binds: everything in front of its `in`.
function rangeNames(clause: SyntaxNode, ctx: Walk) {
  for (let ch = clause.firstChild; ch && ch.name != "in"; ch = ch.nextSibling) {
    if (ch.name == "Identifier") add(ch, "variable", ctx)
    else if (ch.name == "UnaryExpression") {
      // `for &x in xs` takes each element by reference.
      const id = ch.getChild("Identifier")
      if (id) add(id, "variable", ctx)
    }
  }
}

// The names a procedure's parameters and named results declare, and the
// type parameters written `$T`.
function parameterNames(params: SyntaxNode, ctx: Walk) {
  for (const p of params.getChildren("Parameter")) {
    for (const name of p.getChildren("DeclName")) add(name, "variable", ctx)
    p.cursor().iterate(n => {
      if (n.name == "PolyType") {
        const id = n.node.getChild("Identifier")
        if (id) add(id, "type", ctx)
        return false
      }
      if (n.name == "ProcedureLiteral" || n.name == "ProcedureType") return false
    })
  }
}

function scopeAt(node: SyntaxNode, doc: string, pos: number): Found {
  const ctx: Walk = {doc, pos, found: new Map()}
  for (let scope: SyntaxNode | null = node; scope; scope = scope.parent) {
    const name = scope.name
    if (name == "SourceFile") gather(scope, scope.to, ctx)
    else if (ordered.has(name)) gather(scope, pos, ctx)
    else if (name == "ProcedureLiteral" || name == "ProcedureType") {
      const params = scope.getChild("Parameters")
      if (params) parameterNames(params, ctx)
      const results = scope.getChild("Results")?.getChild("Parameters")
      if (results) parameterNames(results, ctx)
    } else if (name == "ForStatement" || name == "SwitchStatement" || name == "IfStatement") {
      for (let ch = scope.firstChild; ch; ch = ch.nextSibling) {
        if (ch.to > pos) break
        if (ch.name == "RangeClause") rangeNames(ch, ctx)
        else if (ch.name == "VariableDeclaration") gather(scope, ch.to, ctx)
        else if (ch.name == "ForClause") gather(ch, pos, ctx)
      }
    } else if (name == "StructType" || name == "UnionType") {
      // Parametric types such as `struct($T: typeid)` name their parameters.
      const params = scope.getChild("Parameters")
      if (params) parameterNames(params, ctx)
    }
  }
  return ctx.found
}

/// The names declared in the file that are in scope at the cursor: procedures,
/// types, constants, variables, parameters, named results, type parameters,
/// the names bound by `for ... in` and `switch ... in`, and imported packages.
export function localCompletions(context: CompletionContext, node: SyntaxNode): Completion[] {
  const found = scopeAt(node, context.state.doc.toString(), context.pos)
  return [...found.values()].map(f => f.option)
}

// The fields of every struct and the members of every enum declared in the
// file, by type name.
function fileTypes(doc: string, top: SyntaxNode) {
  const structs = new Map<string, Completion[]>()
  const enums = new Map<string, Completion[]>()
  top.cursor().iterate(n => {
    if (n.name != "TypeDeclaration") return
    const decl = n.node
    const name = decl.getChild("DeclName")
    const value = decl.lastChild
    if (!name || !value) return false
    const label = doc.slice(name.from, name.to)
    if (value.name == "StructType") {
      const fields: Completion[] = []
      for (const f of value.getChildren("Field")) {
        for (const d of f.getChildren("DeclName")) {
          fields.push({label: doc.slice(d.from, d.to), type: "property"})
        }
      }
      structs.set(label, fields)
    } else if (value.name == "EnumType") {
      const members: Completion[] = []
      for (const m of value.getChildren("EnumMember")) {
        const id = m.getChild("MemberName")
        if (id) members.push({label: doc.slice(id.from, id.to), type: "enummember"})
      }
      enums.set(label, members)
    }
  })
  return {structs, enums}
}

// The name of the type a declared name has, when the file says so plainly:
// `p: Point`, `p: ^Point`, `p := Point{}`, `p := new(Point)` or a parameter
// `p: Point`.
function typeNameOf(def: SyntaxNode, doc: string): string | null {
  const decl = def.parent
  if (!decl) return null
  let type: SyntaxNode | null = null
  if (decl.name == "VariableDeclaration") {
    type = decl.getChild("TypeAnnotation")?.firstChild || null
    if (!type) {
      const value = decl.lastChild
      if (value?.name == "CompoundLiteral") type = value.firstChild
      else if (value?.name == "CallExpression") {
        const callee = value.firstChild
        if (callee && /^(new|make)$/.test(doc.slice(callee.from, callee.to))) {
          type = value.getChild("Arguments")?.getChild("Argument")?.firstChild || null
        }
      }
    }
  } else if (decl.name == "Parameter") {
    const colon = decl.getChild(":")
    type = colon?.nextSibling || null
  }
  while (type && /^(PointerType|ArrayType|DynamicArrayType|MultiPointerType)$/.test(type.name)) {
    type = type.lastChild
  }
  return type?.name == "Identifier" ? doc.slice(type.from, type.to) : null
}

function memberOptions(
  context: CompletionContext, inner: SyntaxNode, target: string | null
): readonly Completion[] {
  const doc = context.state.doc.toString()
  const top = syntaxTree(context.state).topNode
  const {structs, enums} = fileTypes(doc, top)
  const allFields = () => [...structs.values()].flat()
  if (!target) return allFields()
  const found = scopeAt(inner, doc, context.pos)
  const local = found.get(target)
  if (local?.option.type == "namespace") {
    const path = local.option.detail || knownPackages[target]
    return (path && packageMembers(path)) || []
  }
  if (!local && knownPackages[target]) return packageMembers(knownPackages[target]) || []
  if (enums.has(target)) return enums.get(target)!
  const typeName = local && typeNameOf(local.node, doc)
  if (typeName && structs.has(typeName)) return structs.get(typeName)!
  return allFields()
}

const dontComplete = new Set([
  "String", "RawString", "Rune", "LineComment", "BlockComment", "FileTag", "Number",
  "DeclName", "LabelName", "Label", "PackageName", "ImportAlias", "Field", "BitFieldMember"
])

const globals = completeFromList([...keywords, ...types, ...builtins, ...snippets])
const directiveSource = completeFromList(directives)
const attributeSource = completeFromList(attributes)
const pathOptions = packagePaths.split(" ").map(label => ({label, type: "namespace"}))

/// Completion for Odin. After `fmt.`, `strings.` and the other common
/// packages it offers that package's procedures, types and constants. After
/// a variable of a struct type declared in the file it offers the struct's
/// fields, and after an enum's name, or a bare `.`, its members. Elsewhere it
/// offers keywords, builtin types and procedures, snippets and the names in
/// scope. After `#` it offers directives, and inside `@()` attributes. Inside
/// an import's string it offers package paths, and in other strings and
/// comments nothing.
export const odinCompletion: CompletionSource = context => {
  const tree = syntaxTree(context.state)
  const inner = tree.resolveInner(context.pos, -1)
  for (let n: SyntaxNode | null = inner; n; n = n.parent) {
    if (n.name == "String" && n.parent?.name == "ImportDeclaration") {
      const word = context.matchBefore(/[\w:\/]*/)!
      return {from: word.from, options: pathOptions, validFor: /^[\w:\/]*$/}
    }
    if (dontComplete.has(n.name)) return null
  }
  if (context.matchBefore(/#\w*/)) return directiveSource(context) as CompletionResult | null
  const word = context.matchBefore(/\w*/)!
  const before = context.state.sliceDoc(Math.max(0, word.from - 100), word.from)
  if (/@(\(([^()]*,)?\s*)?$/.test(before)) return attributeSource(context) as CompletionResult | null
  const member = /(?:([A-Za-z_]\w*)|[\)\]])\s*(?:\.|->)\s*$/.exec(before)
  if (member && !/\.\.\s*$/.test(before)) {
    const options = memberOptions(context, inner, member[1] || null)
    return {from: word.from, options, validFor: /^\w*$/}
  }
  if (/(^|[^\w.)\]])\.$/.test(before)) {
    // A bare `.Red` names an enum member, with the type left to the context.
    const {enums} = fileTypes(context.state.doc.toString(), tree.topNode)
    return {from: word.from, options: [...enums.values()].flat(), validFor: /^\w*$/}
  }
  if (word.from == word.to && !context.explicit) return null
  const result = globals(context) as CompletionResult | null
  const locals = localCompletions(context, inner)
  return {
    from: word.from,
    options: [...locals, ...(result ? result.options : [])],
    validFor: /^\w*$/
  }
}
