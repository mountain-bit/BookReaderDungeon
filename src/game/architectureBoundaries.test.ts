import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectTsFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function extractImportSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const spec = match[1] ?? match[2];
    if (spec) specs.push(spec);
  }
  return specs;
}

function toRelPosix(filePath: string): string {
  return path.relative(process.cwd(), filePath).replace(/\\/g, '/');
}

describe('Granice architektoniczne warstw projektu (AGENTS.md)', () => {
  it('src/game/core/** nie importuje phaser, content/** ani devtools/** oraz nie dotyka window/document/localStorage', () => {
    const files = collectTsFiles(path.join(SRC_ROOT, 'game', 'core'));
    expect(files.length).toBeGreaterThan(10);

    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const imports = extractImportSpecifiers(code);
      const rel = toRelPosix(file);

      for (const spec of imports) {
        expect(spec, `${rel} importuje phaser`).not.toMatch(/^phaser(\/|$)/i);
        expect(spec, `${rel} importuje content/`).not.toMatch(/(^|\/)content(\/|$)/);
        expect(spec, `${rel} importuje devtools/`).not.toMatch(/(^|\/)devtools(\/|$)/);
        expect(spec, `${rel} importuje scenes/`).not.toMatch(/(^|\/)scenes(\/|$)/);
        expect(spec, `${rel} importuje ui/`).not.toMatch(/(^|\/)ui(\/|$)/);
      }

      expect(code, `${rel} używa window/document/localStorage`).not.toMatch(
        /\b(window|document|localStorage)\b/,
      );
    }
  });

  it('src/game/content/**, src/game/visual/** oraz src/game/events.ts nie używają phaser ani DOM/localStorage ani devtools/**', () => {
    const files = [
      ...collectTsFiles(path.join(SRC_ROOT, 'game', 'content')),
      ...collectTsFiles(path.join(SRC_ROOT, 'game', 'visual')),
      path.join(SRC_ROOT, 'game', 'events.ts'),
    ];

    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const imports = extractImportSpecifiers(code);
      const rel = toRelPosix(file);

      for (const spec of imports) {
        expect(spec, `${rel} importuje phaser`).not.toMatch(/^phaser(\/|$)/i);
        expect(spec, `${rel} importuje devtools/`).not.toMatch(/(^|\/)devtools(\/|$)/);
      }
      expect(code, `${rel} używa window/document/localStorage`).not.toMatch(
        /\b(window|document|localStorage)\b/,
      );
    }
  });

  it('src/ui/** i src/devtools/** mają ZERO importów phaser', () => {
    const files = [
      ...collectTsFiles(path.join(SRC_ROOT, 'ui')),
      ...collectTsFiles(path.join(SRC_ROOT, 'devtools')),
    ];
    expect(files.length).toBeGreaterThan(10);

    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const imports = extractImportSpecifiers(code);
      const rel = toRelPosix(file);

      for (const spec of imports) {
        expect(spec, `${rel} importuje phaser`).not.toMatch(/^phaser(\/|$)/i);
      }
    }
  });

  it('src/game/scenes/** nie dotyka bezpośrednio DOM ani devtools/**', () => {
    const files = collectTsFiles(path.join(SRC_ROOT, 'game', 'scenes'));
    expect(files.length).toBeGreaterThan(3);

    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const imports = extractImportSpecifiers(code);
      const rel = toRelPosix(file);

      for (const spec of imports) {
        expect(spec, `${rel} importuje devtools/`).not.toMatch(/(^|\/)devtools(\/|$)/);
      }
      expect(code, `${rel} używa window/document/localStorage`).not.toMatch(
        /\b(window|document|localStorage)\b/,
      );
    }
  });

  it('src/ui/** nie importuje src/devtools/** ani src/game/content/**', () => {
    const files = collectTsFiles(path.join(SRC_ROOT, 'ui'));
    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const imports = extractImportSpecifiers(code);
      const rel = toRelPosix(file);

      for (const spec of imports) {
        expect(spec, `${rel} importuje devtools/`).not.toMatch(/(^|\/)devtools(\/|$)/);
        expect(spec, `${rel} importuje game/content/`).not.toMatch(/game\/content(\/|$)/);
      }
    }
  });
});
