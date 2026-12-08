// Unused exports of app/src (ts-prune-like, S7). Uses the app's own TypeScript compiler (no new dependency).
// Not in CI (≈ 20 s): run it before a cleanup and verify each hit with grep before deleting anything.
// Usage: node docs/dev/deadcode/unused-exports.cjs app > /tmp/unused.tsv
//   columns: file  export  unused | test-only | local-only (used only in its own file)
// CI runs the cheaper guards: app/src/deadcode.test.ts (import graph, i18n keys) and app/src/sdk/ui/css-lint.test.ts.
const path = require('path'), fs = require('fs');
const app = path.resolve(process.argv[2]);
const ts = require(path.join(app, 'node_modules/typescript'));
const cfgPath = path.join(app, 'tsconfig.json');
const cfg = ts.getParsedCommandLineOfConfigFile(cfgPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => console.error(d) });
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();
const files = program.getSourceFiles().filter(f => f.fileName.startsWith(path.join(app, 'src')) );
const isTest = f => /\.test\.tsx?$/.test(f);
// used[symbol] = {prod:bool, test:bool}
const used = new Map();
const mark = (sym, test) => { if (!sym) return; if (sym.flags & ts.SymbolFlags.Alias) { try { const t = checker.getAliasedSymbol(sym); mark2(t, test); } catch {} } mark2(sym, test); };
const mark2 = (sym, test) => { const u = used.get(sym) || { prod: false, test: false, local: false }; if (test === 'local') u.local = true; else if (test) u.test = true; else u.prod = true; used.set(sym, u); };
for (const sf of files) {
  const test = isTest(sf.fileName);
  const visit = n => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      // skip declaration names
      if (p && (p.name === n) && (ts.isFunctionDeclaration(p) || ts.isClassDeclaration(p) || ts.isVariableDeclaration(p) || ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p) || ts.isEnumDeclaration(p))) {}
      else if (p && ts.isExportSpecifier(p) && !p.parent.parent.moduleSpecifier) {}
      else {
        const s = checker.getSymbolAtLocation(n);
        if (s) {
          // only count as use if outside the symbol's own declaring file OR used locally
          const decl = (s.flags & ts.SymbolFlags.Alias ? (()=>{try{return checker.getAliasedSymbol(s)}catch{return s}})() : s).declarations?.[0];
          const own = decl && decl.getSourceFile() === sf;
          if (own) mark(s, 'local'); else mark(s, test);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
// dynamic import() of a module → treat all exports used
const dynAll = new Set();
for (const sf of files) { const test = isTest(sf.fileName); const v = n => { if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) { const sym = checker.getSymbolAtLocation(n.arguments[0]); if (sym) for (const e of checker.getExportsOfModule(sym)) mark(e, test); } ts.forEachChild(n, v); }; v(sf); }
const out = [];
for (const sf of files) {
  if (isTest(sf.fileName)) continue;
  const ms = checker.getSymbolAtLocation(sf); if (!ms) continue;
  for (const e of checker.getExportsOfModule(ms)) {
    let t = e; if (t.flags & ts.SymbolFlags.Alias) { try { t = checker.getAliasedSymbol(t); } catch {} }
    const d = t.declarations?.[0]; if (!d || d.getSourceFile() !== sf) continue; // report at declaring file only
    const u = used.get(t) || {};
    if (u.prod === true) continue;
    out.push(`${path.relative(path.join(app,'src'), sf.fileName)}\t${e.name}\t${u.test ? 'test-only' : u.local ? 'local-only' : 'unused'}`);
  }
}
console.log(out.sort().join('\n'));
