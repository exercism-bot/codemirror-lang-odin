import {parser} from "./parser.js"
import {
  LRLanguage,
  LanguageSupport,
  indentNodeProp,
  foldNodeProp,
  foldInside,
  delimitedIndent,
  TreeIndentContext
} from "@codemirror/language"
import {styleTags, tags as t} from "@lezer/highlight"
import {completeFromList, CompletionSource} from "@codemirror/autocomplete"

// A body is indented from the line its node begins on rather than from the
// bracket that opens it. In Odin the two are rarely the same: `Point :: struct
// {` opens a body whose node starts at `struct`, and aligning to the bracket
// would put the fields under the word.
function bodyIndent(closing: RegExp) {
  return (context: TreeIndentContext) => {
    const base = context.lineIndent(context.node.from)
    return closing.test(context.textAfter) ? base : base + context.unit
  }
}

// A switch keeps its cases at the indentation of the switch itself and indents
// only what follows the colon, which is the one place a brace does not mean one
// more unit.
const braceIndent = bodyIndent(/^\s*\}/)
const switchIndent = bodyIndent(/^\s*(case\b|\})/)
const squareIndent = bodyIndent(/^\s*\]/)

const braced =
  "Block StructType UnionType EnumType BitFieldType ProcedureGroup CompoundLiteral " +
  "AsmExpression ForeignImportDeclaration"

const bracketed = "Parameters Arguments ParenExpression"

const bracketedSquare =
  "IndexExpression SliceExpression MatrixIndexExpression ArrayType BitSetType MapType MatrixType"

export const odinLanguage = LRLanguage.define({
  name: "odin",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        [braced]: braceIndent,
        SwitchBody: switchIndent,
        CaseClause: context => context.baseIndent + context.unit,
        [bracketed]: delimitedIndent({closing: ")"}),
        [bracketedSquare]: squareIndent,
        BlockComment: () => null
      }),
      foldNodeProp.add({
        [braced]: foldInside,
        SwitchBody: foldInside,
        [bracketed]: foldInside,
        BlockComment: foldInside
      }),
      styleTags({
        "package import foreign": t.moduleKeyword,
        "proc struct union enum bit_field distinct typeid": t.definitionKeyword,
        "if else for switch case break continue fallthrough return defer do when where":
          t.controlKeyword,
        "or_else or_return or_break or_continue": t.controlKeyword,
        "in not_in cast transmute auto_cast": t.operatorKeyword,
        "using context asm map matrix bit_set dynamic": t.keyword,
        Boolean: t.bool,
        Nil: t.null,
        Undefined: t.atom,
        Wildcard: t.atom,
        Number: t.number,
        "String RawString CallingConvention": t.string,
        Rune: t.character,
        LineComment: t.lineComment,
        BlockComment: t.blockComment,
        FileTag: t.meta,
        Attribute: t.meta,
        "Attribute/Identifier AttributeItem/Identifier": t.special(t.propertyName),
        Directive: t.macroName,
        "PackageName/Identifier": t.namespace,
        "ImportAlias/Identifier": t.definition(t.namespace),
        "ProcedureDeclaration/DeclName": t.definition(t.function(t.variableName)),
        "TypeDeclaration/DeclName": t.definition(t.typeName),
        "ConstantDeclaration/DeclName": t.definition(t.constant(t.variableName)),
        "VariableDeclaration/DeclName": t.definition(t.variableName),
        "Parameter/DeclName": t.definition(t.variableName),
        "Field/DeclName BitFieldMember/DeclName": t.definition(t.propertyName),
        DeclName: t.definition(t.variableName),
        LabelName: t.definition(t.labelName),
        "Label/Identifier": t.labelName,
        "EnumMember/MemberName/Identifier": t.definition(t.propertyName),
        "CallExpression/Identifier": t.function(t.variableName),
        "CallExpression/MemberExpression/MemberName/Identifier": t.function(t.propertyName),
        "MemberName/Identifier": t.propertyName,
        "TypeAnnotation/Identifier CompoundLiteral/Identifier Parameter/Identifier": t.typeName,
        "Field/Identifier PointerType/Identifier ArrayType/Identifier": t.typeName,
        "DynamicArrayType/Identifier MultiPointerType/Identifier": t.typeName,
        "MapType/Identifier MatrixType/Identifier BitSetType/Identifier": t.typeName,
        "DistinctType/Identifier EllipsisType/Identifier": t.typeName,
        "EnumType/Identifier UnionType/Identifier Results/Identifier": t.typeName,
        "TypeAssertion/Identifier": t.typeName,
        "PolyType/Identifier": t.definition(t.typeName),
        Identifier: t.variableName,
        "ProcDefine TypeDefine ConstDefine": t.definitionOperator,
        "=": t.definitionOperator,
        AssignOp: t.updateOperator,
        "ArithOp/...": t.arithmeticOperator,
        "BitOp/...": t.bitwiseOperator,
        "LogicOp/...": t.logicOperator,
        CompareOp: t.compareOperator,
        "->": t.typeOperator,
        "RangeOp ^ ? $": t.operator,
        ".": t.derefOperator,
        ", ;": t.separator,
        ":": t.punctuation,
        "@": t.meta,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "BlockBrace LiteralBrace }": t.brace
      })
    ]
  }),
  languageData: {
    commentTokens: {line: "//", block: {open: "/*", close: "*/"}},
    closeBrackets: {brackets: ["(", "[", "{", '"', "'", "`"]},
    indentOnInput: /^\s*(\}|\)|\]|case\b)$/
  }
})

const keywords = (
  "package import foreign using when where if else for switch in not_in do case break " +
  "continue fallthrough defer return proc struct union enum bit_set bit_field map dynamic " +
  "auto_cast cast transmute distinct context or_else or_return or_break or_continue asm " +
  "matrix typeid true false nil"
)
  .split(" ")
  .map(label => ({label, type: "keyword"}))

// The types somebody writes without looking them up, which is the half of the
// builtin set worth proposing.
const types = [
  "bool", "b8", "b16", "b32", "b64",
  "int", "i8", "i16", "i32", "i64", "i128",
  "uint", "u8", "u16", "u32", "u64", "u128", "uintptr",
  "i16le", "i32le", "i64le", "u16le", "u32le", "u64le",
  "i16be", "i32be", "i64be", "u16be", "u32be", "u64be",
  "f16", "f32", "f64", "complex32", "complex64", "complex128",
  "quaternion64", "quaternion128", "quaternion256",
  "rune", "string", "cstring", "rawptr", "any", "byte"
].map(label => ({label, type: "type"}))

const builtins = [
  "len", "cap", "size_of", "align_of", "offset_of", "type_of", "type_info_of", "typeid_of",
  "swizzle", "complex", "quaternion", "real", "imag", "jmag", "kmag", "conj", "expand_values",
  "min", "max", "abs", "clamp", "soa_zip", "soa_unzip", "make", "new", "new_clone", "free",
  "delete", "append", "append_elem", "append_elems", "append_string", "pop", "pop_front",
  "clear", "reserve", "resize", "shrink", "copy", "copy_slice", "unordered_remove",
  "ordered_remove", "inject_at", "assign_at", "card", "raw_data", "assert", "panic",
  "unimplemented", "unreachable", "transmute", "container_of"
].map(label => ({label, type: "function"}))

const directives = [
  "#assert", "#align", "#any_int", "#bounds_check", "#by_ptr", "#c_vararg", "#caller_location",
  "#config", "#const", "#defined", "#directory", "#exists", "#file", "#force_inline",
  "#force_no_inline", "#hash", "#line", "#load", "#load_directory", "#location",
  "#max_field_align", "#min_field_align", "#no_alias", "#no_bounds_check", "#no_copy",
  "#no_nil", "#no_type_assert", "#optional_ok", "#packed", "#panic", "#partial", "#procedure",
  "#raw_union", "#relative", "#reverse", "#row_major", "#shared_nil", "#simd", "#soa",
  "#sparse", "#subtype", "#type", "#type_assert", "#unroll"
].map(label => ({label, type: "keyword"}))

/// Autocompletion for Odin's keywords, its builtin types and the procedures
/// every package gets whether it imports anything or not.
export const odinCompletion: CompletionSource = completeFromList([
  ...keywords,
  ...types,
  ...builtins,
  ...directives
])

/// Odin language support, with completion for keywords, builtin types and
/// builtin procedures.
export function odin() {
  return new LanguageSupport(odinLanguage, [odinLanguage.data.of({autocomplete: odinCompletion})])
}

export {parser}
