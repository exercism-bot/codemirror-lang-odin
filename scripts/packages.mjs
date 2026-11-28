// Writes src/packages.ts, the names completion offers after `fmt.`, `strings.`
// and the other common packages, and the builtin procedures.
//
// Usage: node scripts/packages.mjs <path to a checkout of the Odin compiler>
//
// It reads each package's top-level declarations and keeps the public ones:
// their names, their kind, and the first line of a procedure's signature. No
// documentation text is copied.
import fs from "node:fs"
import path from "node:path"

const root = process.argv[2]
if (!root) {
  console.error("Usage: node scripts/packages.mjs <odin-source-dir>")
  process.exit(1)
}

// The packages solutions import most, plus the ones they reach for next.
const packages = [
  "core:fmt", "core:strings", "core:slice", "core:math", "core:math/rand",
  "core:math/bits", "core:unicode", "core:unicode/utf8", "core:strconv", "core:sort",
  "core:mem", "core:os", "core:time", "core:time/datetime", "core:log", "core:bytes",
  "core:container/queue", "core:container/small_array", "core:container/bit_array",
  "core:sync", "core:text/regex", "core:testing", "core:path/filepath",
  "base:intrinsics"
]

// Files for other platforms declare the same names as the one for this one, so
// reading all of them only adds duplicates. A file whose name ends in a
// platform is skipped when a plain one declares the name too.
const platform = /_(windows|linux|darwin|freebsd|openbsd|netbsd|haiku|wasi|js|freestanding|essence|orca|posix|unix|other|arm32|arm64|amd64|i386|riscv64|wasm32|wasm64p32|nonsimd|simd|sse2|sse4)\.odin$/

function kindOf(name, value) {
  if (/^(#force_inline\s+|#force_no_inline\s+)?proc\b/.test(value)) return "function"
  if (/^(struct|union|enum|bit_set|bit_field|distinct|#type|map\b|\[|\^|#soa|#simd)/.test(value)) return "type"
  if (/^[A-Z][A-Z0-9_]*$/.test(name)) return "constant"
  if (/^[A-Z]/.test(name) && /^[A-Za-z_][\w.]*\s*$/.test(value)) return "type"
  return "constant"
}

// The parameters and results of a procedure, from the line it is declared on.
function signature(value) {
  const line = value.replace(/^(#force_inline\s+|#force_no_inline\s+)?proc\s*("[a-z]+"\s*)?/, "")
  if (line.startsWith("{")) return "proc group"
  // Every allocating procedure ends with the same two defaults, which only
  // push the useful part out of view.
  const sig = line
    .replace(/\s*(\{.*|---.*|where .*)$/, "")
    .replace(/(\s+#\w+)+$/, "")
    .replace(/,\s*(allocator|temp_allocator)\s*:=\s*context\.\w+/g, "")
    .replace(/,\s*loc\s*:=\s*#caller_location/g, "")
    .trim()
  return sig.length > 80 ? sig.slice(0, 79) + "…" : sig
}

function read(dir) {
  const found = new Map()
  const files = fs.readdirSync(dir)
    .filter(f => f.endsWith(".odin") && !f.endsWith("_test.odin") && !f.startsWith("doc"))
    .sort((a, b) => Number(platform.test(a)) - Number(platform.test(b)))
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), "utf8")
    // `#+private` at the top makes every declaration in the file private.
    if (/^#\+private\b/m.test(text.split(/^package /m)[0])) continue
    const lines = text.split("\n")
    let attrs = ""
    let depth = 0
    for (const line of lines) {
      if (depth == 0) {
        if (/^@/.test(line)) { attrs += line; continue }
        const decl = /^([A-Za-z]\w*)\s*::\s*(.*)$/.exec(line)
        const variable = /^([A-Za-z]\w*)\s*:(?!:)\s*(.*)$/.exec(line)
        if ((decl || variable) && !/private/.test(attrs)) {
          const [, name, value] = decl || variable
          if (!found.has(name)) {
            const type = decl ? kindOf(name, value) : "variable"
            const entry = {label: name, type}
            if (type == "function") entry.detail = signature(value)
            found.set(name, entry)
          }
        }
        if (line.trim()) attrs = ""
      }
      // Track braces so the body of a procedure or a `when` is not read as
      // declarations. Strings and comments rarely hold braces at this level,
      // and a stray one would only hide names.
      const code = line.replace(/\/\/.*$/, "").replace(/"(\\.|[^"\\])*"|`[^`]*`|'(\\.|[^'\\])*'/g, "")
      for (const ch of code) {
        if (ch == "{") depth++
        else if (ch == "}") depth = Math.max(0, depth - 1)
      }
    }
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label))
}

// The builtin procedures live in base:runtime and are marked `@builtin`, often
// inside a `when` block, so they are read at any depth.
function builtins() {
  const dir = path.join(root, "base/runtime")
  const names = new Map()
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".odin"))) {
    const lines = fs.readFileSync(path.join(dir, file), "utf8").split("\n")
    let builtin = false
    for (const line of lines) {
      const t = line.trim()
      if (/^@\(?builtin\b/.test(t)) { builtin = true; continue }
      if (t.startsWith("@")) continue
      const decl = /^([a-z]\w*)\s*::\s*(.*)$/.exec(t)
      if (builtin && decl && !names.has(decl[1])) {
        names.set(decl[1], {label: decl[1], type: "function", detail: signature(decl[2])})
      }
      builtin = false
    }
  }
  // The variants a procedure group dispatches to are builtins too, but nobody
  // calls them by name.
  const variant = /_(dynamic_array|fixed_capacity\w*|soa\w*|slice|string16|cstring16|elem_string|contextless)$|^(raw_soa|init_global|append_nothing|make_soa|make_multi|delete_soa|copy_from|delete_cstring|mem_)/
  return [...names.values()]
    .filter(o => !variant.test(o.label) || o.label == "delete_slice")
    .sort((a, b) => a.label.localeCompare(b.label))
}

const out = {}
for (const pkg of packages) {
  const [collection, rest] = pkg.split(":")
  const dir = path.join(root, collection, rest)
  if (!fs.existsSync(dir)) { console.error("missing " + pkg); continue }
  out[pkg] = read(dir).filter(o => !o.label.startsWith("_"))
}

// Each package is one string with a line per name, `label kind detail`, split
// by tabs. Read as JSON objects the lists would be twice the size.
const kinds = {function: "f", type: "t", constant: "c", variable: "v"}
const lines = opts =>
  opts.map(o => [o.label, kinds[o.type], o.detail].filter(x => x !== undefined).join("\t")).join("\n")
let body =
  "// Generated by scripts/packages.mjs from the Odin compiler's own packages.\n" +
  "// Do not edit by hand.\n\n"
body += "export const packageData: {[path: string]: string} = {\n"
for (const [pkg, opts] of Object.entries(out)) {
  body += `  ${JSON.stringify(pkg)}:\n    ${JSON.stringify(lines(opts))},\n`
}
body += "}\n\n"
// Every package path in core and base, for completing inside `import "..."`.
// Packages for the operating system, the toolchain and old versions are left out.
const paths = []
const walkPaths = (collection, rel) => {
  const dir = path.join(root, collection, rel)
  const entries = fs.readdirSync(dir, {withFileTypes: true})
  if (rel && entries.some(e => e.isFile() && e.name.endsWith(".odin") && !e.name.endsWith("_test.odin"))) {
    paths.push(`${collection}:${rel}`)
  }
  for (const e of entries) {
    if (!e.isDirectory() || /^(_|sys|tests?|examples?|rexcode|tablegen|generated|tools|old|legacy)$/.test(e.name)) continue
    walkPaths(collection, rel ? `${rel}/${e.name}` : e.name)
  }
}
walkPaths("base", "")
walkPaths("core", "")
body += `export const packagePaths = ${JSON.stringify(paths.sort().join(" "))}\n\n`
body += `export const builtinData = ${JSON.stringify(lines(builtins()))}\n`
fs.writeFileSync(new URL("../src/packages.ts", import.meta.url), body)
for (const [pkg, opts] of Object.entries(out)) console.log(pkg.padEnd(28), opts.length)
console.log("builtins".padEnd(28), builtins().length)
