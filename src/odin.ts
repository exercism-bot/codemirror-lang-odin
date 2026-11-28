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
import {odinCompletion} from "./complete.js"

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

/// Odin language support, with completion for keywords, builtin types and
/// procedures, snippets, the names declared in the file, and the procedures of
/// the common packages after `fmt.`, `strings.` and the rest.
export function odin() {
  return new LanguageSupport(odinLanguage, [odinLanguage.data.of({autocomplete: odinCompletion})])
}

export {odinCompletion, localCompletions, packageMembers, snippets} from "./complete.js"
export {parser}
