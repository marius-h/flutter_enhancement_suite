import * as vscode from 'vscode';
import * as path from 'node:path';
import type { IconPack, IconPacks } from './iconPacks';

/**
 * Finds icon references in a Dart file.
 *
 * Port of `editor/FlutterEditorAnnotator.kt`, which walked the Dart PSI. VS Code
 * has no Dart AST available to extensions, so the two shapes the annotator
 * looked at are matched textually:
 *
 *   * `Ionicons.ios_add`, `MdiIcons.accountBox`, …
 *   * `IconData(0xf35b)` / `const IconData(0xf35b)` inside the generated icon
 *     files of `flutter_vector_icons`
 */

export interface IconReference {
  readonly range: vscode.Range;
  readonly pack: IconPack;
  readonly name: string;
  readonly iconPath: string;
  readonly label: string;
}

const REFERENCE_PATTERN = /\b(Ionicons|FontAwesome|MaterialCommunityIcons|MdiIcons)\s*\.\s*([A-Za-z_$][A-Za-z0-9_$]*)/g;
const ICON_DATA_PATTERN = /(?:const\s+)?IconData\s*\(\s*(0[xX][0-9a-fA-F]+|\d+)/g;

/** Port of `parseNumberFromCallParam`. */
function parseCodePoint(raw: string): number | undefined {
  const value = raw.startsWith('0x') || raw.startsWith('0X') ? Number.parseInt(raw.slice(2), 16) : Number.parseInt(raw, 10);
  return Number.isNaN(value) ? undefined : value;
}

export function scanIconReferences(
  document: vscode.TextDocument,
  packs: IconPacks,
  range?: vscode.Range
): IconReference[] {
  const searchRange = range ?? new vscode.Range(0, 0, document.lineCount, 0);
  const offset = document.offsetAt(searchRange.start);
  const text = document.getText(searchRange);
  const references: IconReference[] = [];

  REFERENCE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REFERENCE_PATTERN.exec(text)) !== null) {
    const resolved = packs.resolveReference(match[1], match[2]);
    if (!resolved) {
      continue;
    }
    const iconPath = resolved.pack.iconPath(resolved.name);
    if (!iconPath) {
      continue;
    }
    references.push({
      range: new vscode.Range(
        document.positionAt(offset + match.index),
        document.positionAt(offset + match.index + match[0].length)
      ),
      pack: resolved.pack,
      name: resolved.name,
      iconPath,
      label: `${match[1]}.${match[2]}`,
    });
  }

  const fileNamePack = packs.packForFileName(path.basename(document.uri.fsPath));
  if (fileNamePack) {
    ICON_DATA_PATTERN.lastIndex = 0;
    while ((match = ICON_DATA_PATTERN.exec(text)) !== null) {
      const codePoint = parseCodePoint(match[1]);
      if (codePoint === undefined) {
        continue;
      }
      const iconPath = fileNamePack.iconPathByCodePoint(codePoint);
      if (!iconPath) {
        continue;
      }
      references.push({
        range: new vscode.Range(
          document.positionAt(offset + match.index),
          document.positionAt(offset + match.index + match[0].length)
        ),
        pack: fileNamePack,
        name: path.basename(iconPath, '.png'),
        iconPath,
        label: `IconData(${match[1]})`,
      });
    }
  }

  return references;
}
