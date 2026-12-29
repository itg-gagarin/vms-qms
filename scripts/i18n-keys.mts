// Lists every English text the app can show, for the Indonesian dictionary (src/platform/i18n-id.ts):
// t("…") calls, labels the screens translate at display (statuses, roles, tabs, settings), success messages and the
// modules' error messages (AppError), with ${…} turned into {placeholders}. tests/i18n.test.mts fails on any missing.
// Usage: npx tsx scripts/i18n-keys.mts [--missing]
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "..", "src");
// Indonesian already (the printed form, its on-screen copy, the public QR pages): not keys.
const SKIP = /print-form\.tsx$|[/\\]app[/\\]v[/\\]|verify-shell\.tsx$|[/\\]print[/\\]\[id\][/\\]page\.tsx$|i18n-id\.ts$|[/\\]api[/\\]jobs[/\\]/;
// Module-level label lists the screens pass through t() when they show them.
const LABEL_PROPS = new Set(["label", "help", "hint"]);
const LABEL_FILES = /labels\.ts$|access\.ts$|layout\.tsx$|ncf[/\\]page\.tsx$|settings[/\\]page\.tsx$|outbox|settings\.ts$|api-keys\.ts$|audit-timeline\.tsx$|reports\.ts$/;

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.(ts|tsx)$/.test(e.name) && !SKIP.test(p) ? [p] : [];
  });
}

const templateKey = (n: ts.TemplateExpression) => {
  const used = new Set<string>();
  let k = n.head.text;
  for (const sp of n.templateSpans) {
    let name = ts.isPropertyAccessExpression(sp.expression) ? sp.expression.name.text : ts.isIdentifier(sp.expression) ? sp.expression.text : "value";
    let u = name, i = 2; while (used.has(u)) u = name + i++; used.add(u); name = u;
    k += `{${name}}` + sp.literal.text;
  }
  return k;
};

export function collectKeys(): Map<string, string> {
  const keys = new Map<string, string>(); // key -> first place
  for (const f of files(ROOT)) {
    const src = fs.readFileSync(f, "utf8");
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (n: ts.Node) => `${path.relative(ROOT, f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const add = (k: string, n: ts.Node) => { k = k.replace(/\s+/g, " ").trim(); if (/[A-Za-z]{2}/.test(k) && !keys.has(k)) keys.set(k, where(n)); };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const callee = n.expression.getText();
        const a = n.arguments?.[0];
        if (a && /^(t|tr|run|AppError)$/.test(callee)) {
          if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) add(a.text, a);
          else if (ts.isTemplateExpression(a) && callee === "AppError") add(templateKey(a), a);
          else if (ts.isConditionalExpression(a)) for (const b of [a.whenTrue, a.whenFalse]) if (ts.isStringLiteral(b)) add(b.text, b);
        }
      }
      if (ts.isPropertyAssignment(n) && ts.isStringLiteral(n.initializer)) {
        const name = n.name.getText().replace(/["']/g, "");
        if ((name === "ok" || name === "error") || (LABEL_PROPS.has(name) && LABEL_FILES.test(f))) add(n.initializer.text, n.initializer);
      }
      if (ts.isPropertyAssignment(n) && ts.isTemplateExpression(n.initializer) && (n.name.getText() === "subject")) add(templateKey(n.initializer), n.initializer);
      // Record<string, string> maps of messages and labels: MESSAGES, LABEL, STATUS_LABEL, ...
      if (ts.isVariableDeclaration(n) && /^(MESSAGES|MSG|LABEL|STATUS_LABEL|[A-Z_]*LABELS?)$/.test(n.name.getText()) && n.initializer && ts.isObjectLiteralExpression(n.initializer)) {
        for (const p of n.initializer.properties) if (ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer)) add(p.initializer.text, p.initializer);
      }
      // [value, label] pairs of the sidebar's status menu
      if (ts.isVariableDeclaration(n) && n.name.getText() === "NCF_STATUS_NAV" && n.initializer && ts.isArrayLiteralExpression(n.initializer)) {
        for (const e of n.initializer.elements) if (ts.isArrayLiteralExpression(e) && ts.isStringLiteral(e.elements[1])) add((e.elements[1] as ts.StringLiteral).text, e);
      }
      // plain strings handed to components that translate them (PageHead, Section, Field, EmptyState, ...)
      if (ts.isJsxAttribute(n) && /^(title|description|sub|aside|label)$/.test(n.name.getText()) && n.initializer && ts.isStringLiteral(n.initializer)) add(n.initializer.text, n.initializer);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return keys;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { ID } = await import("../src/platform/i18n-id.ts");
  const keys = collectKeys();
  const missing = [...keys].filter(([k]) => !(k in ID));
  if (process.argv.includes("--missing")) for (const [k, w] of missing) console.log(`${JSON.stringify(k)}\t${w}`);
  console.error(`${keys.size} texts, ${missing.length} without Bahasa`);
}
