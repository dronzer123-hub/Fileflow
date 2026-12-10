/*
 * Finds import mistakes BEFORE the server crashes with
 *   "The requested module './x.js' does not provide an export named 'y'".
 *
 * For every file under src/ (and scripts/, tests/ if present) it checks each import:
 *   - the file exists, with its .js extension, and is not a folder
 *   - every { name } you import is really exported by that file (follows `export * from`)
 *   - a default import has an `export default` behind it
 *   - a package you import is installed in node_modules
 *
 * Run from the backend folder:   npm run check:imports
 * Exit code 1 when something is wrong (so it can run in CI later).
 */
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { init, parse } from "es-module-lexer";

await init;

const ROOT = process.cwd();
const FOLDERS = ["src", "scripts", "tests"];
const CODE = /\.(js|mjs)$/;

const walk = (dir) => {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === "node_modules") return [];
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : CODE.test(entry.name) ? [full] : [];
    });
};

const lineOf = (source, index) => source.slice(0, index).split("\n").length;
const rel = (file) => path.relative(ROOT, file).replaceAll("\\", "/");

// ---- what a file exports (cached); follows "export * from"
const cache = new Map();
const exportsOf = (file, seen = new Set()) => {
    if (cache.has(file)) return cache.get(file);
    if (seen.has(file)) return { names: new Set(), error: null };
    seen.add(file);

    let source;
    try {
        source = fs.readFileSync(file, "utf8");
    } catch {
        return { names: new Set(), error: "cannot be read" };
    }
    let imports, exports;
    try {
        [imports, exports] = parse(source);
    } catch (error) {
        return { names: new Set(), error: `has a syntax error (${String(error.message).split("\n")[0]})` };
    }

    const names = new Set(exports.map((item) => item.n));
    for (const imp of imports) {
        if (imp.d !== -1) continue;
        const statement = source.slice(imp.ss, imp.se);
        if (/^export\s*\*\s*from/.test(statement) && imp.n?.startsWith(".")) {
            const target = path.resolve(path.dirname(file), imp.n);
            if (fs.existsSync(target) && fs.statSync(target).isFile()) {
                for (const name of exportsOf(target, seen).names) if (name !== "default") names.add(name);
            }
        }
    }
    const result = { names, error: null };
    cache.set(file, result);
    return result;
};

// ---- what an import statement asks for
const parseClause = (statement) => {
    const match = statement.match(/^(?:import|export)\s+(?:type\s+)?([\s\S]*?)\s+from\s*['"]/);
    if (!match) return { named: [], hasDefault: false };
    let clause = match[1].trim();
    if (clause.startsWith("*")) return { named: [], hasDefault: false }; // namespace import: always fine

    const named = [];
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) {
        for (const part of braces[1].split(",")) {
            const name = part.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, "").trim();
            if (name) named.push(name);
        }
        clause = clause.replace(/\{[\s\S]*\}/, "");
    }
    const isExport = statement.startsWith("export");
    const hasDefault = !isExport && /^[A-Za-z_$][\w$]*/.test(clause.replace(/^,/, "").trim());
    return { named, hasDefault };
};

const packageName = (specifier) =>
    specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : specifier.split("/")[0];

const problems = [];
const files = FOLDERS.flatMap((folder) => walk(path.join(ROOT, folder)));

for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    let imports;
    try {
        [imports] = parse(source);
    } catch (error) {
        problems.push(`${rel(file)}: syntax error: ${String(error.message).split("\n")[0]}`);
        continue;
    }

    for (const imp of imports) {
        if (imp.d !== -1 || !imp.n) continue; // dynamic import(), or one built at run time
        const where = `${rel(file)}:${lineOf(source, imp.ss)}`;
        const specifier = imp.n;

        // built-in modules and "node:" imports are always there
        if (specifier.startsWith("node:") || builtinModules.includes(specifier)) continue;

        // a package
        if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
            const pkg = packageName(specifier);
            if (!fs.existsSync(path.join(ROOT, "node_modules", pkg))) {
                problems.push(`${where}: package "${pkg}" is not installed (run: npm install ${pkg})`);
            }
            continue;
        }

        // one of your own files
        const target = path.resolve(path.dirname(file), specifier);
        if (!fs.existsSync(target)) {
            const hint = fs.existsSync(`${target}.js`) ? ` (add ".js": "${specifier}.js")` : "";
            problems.push(`${where}: file not found: "${specifier}"${hint}`);
            continue;
        }
        if (fs.statSync(target).isDirectory()) {
            problems.push(`${where}: "${specifier}" is a folder; import the file, for example "${specifier}/index.js"`);
            continue;
        }
        if (!CODE.test(target)) continue; // .json and others: nothing to check

        const wanted = parseClause(source.slice(imp.ss, imp.se));
        if (!wanted.named.length && !wanted.hasDefault) continue;

        const available = exportsOf(target);
        if (available.error) {
            problems.push(`${where}: "${specifier}" ${available.error}`);
            continue;
        }
        for (const name of wanted.named) {
            if (!available.names.has(name)) {
                const others = [...available.names].filter((n) => n !== "default");
                const close = others.find((n) => n.toLowerCase() === name.toLowerCase());
                problems.push(
                    `${where}: "${name}" is not exported by ${rel(target)}` +
                        (close ? ` (did you mean "${close}"?)` : ` (it exports: ${others.join(", ") || "nothing"}${available.names.has("default") ? ", default" : ""})`)
                );
            }
        }
        if (wanted.hasDefault && !available.names.has("default")) {
            const others = [...available.names];
            problems.push(`${where}: ${rel(target)} has no default export; use { ${others.slice(0, 3).join(", ")} } instead`);
        }
    }
}

if (problems.length) {
    console.log(`\nFound ${problems.length} import problem(s):\n`);
    for (const problem of problems) console.log(`  x ${problem}`);
    console.log("");
    process.exit(1);
}
console.log(`OK: checked ${files.length} files, every import resolves.`);