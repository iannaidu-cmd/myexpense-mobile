// Copy rule from the Phase 2 brief: no em dashes in anything a user can
// read. Scans every string and JSX text in the app source (comments are
// skipped) and fails with the file and line of each one it finds.
import fs from "fs";
import path from "path";
import ts from "typescript";

const ROOT = path.join(__dirname, "..");
const DIRS = ["app", "components", "lib", "constants", "services", "stores", "hooks"];
const EM_DASH = "\u2014";

function files(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

function emDashesIn(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    src,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const K = ts.SyntaxKind;
  const kinds = [
    K.StringLiteral,
    K.NoSubstitutionTemplateLiteral,
    K.TemplateHead,
    K.TemplateMiddle,
    K.TemplateTail,
    K.JsxText,
  ];
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    if (kinds.includes(n.kind)) {
      const text = n.kind === K.JsxText ? n.getText(sf) : (n as ts.LiteralLikeNode).text;
      if (text.includes(EM_DASH)) {
        const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
        hits.push(`${path.relative(ROOT, file).replace(/\\/g, "/")}:${line + 1}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe("copy rules", () => {
  it("has no em dashes in app text", () => {
    const hits = DIRS.flatMap((d) => files(path.join(ROOT, d))).flatMap(emDashesIn);
    expect(hits).toEqual([]);
  });
});
