import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { toSnakeCase } from '../../util/strings';
import { log } from '../../util/log';

/**
 * Icon pack lookup - port of `editor/FlutterIcons.kt` and the `editor/icons`
 * package.
 *
 * The `.properties` indices of the IntelliJ plugin are converted to JSON at
 * build time (`scripts/sync-icons.js`); the lookup semantics are unchanged:
 * a pack maps both icon names and `IconData` code points to a PNG.
 */

export type IconPackId = 'font_awesome' | 'ion' | 'material_community';

interface IconIndex {
  /** code point (decimal, as string) -> icon name */
  codepoints: Record<string, string>;
  /** icon name -> path relative to `resources/flutter` */
  icons: Record<string, string>;
}

const EMPTY_INDEX: IconIndex = { codepoints: {}, icons: {} };

export class IconPack {
  private index: IconIndex | undefined;
  private readonly dataUris = new Map<string, string | undefined>();

  constructor(
    readonly id: IconPackId,
    private readonly rootPath: string
  ) {}

  private load(): IconIndex {
    if (this.index) {
      return this.index;
    }
    const indexFile = path.join(this.rootPath, `${this.id}.json`);
    try {
      this.index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) as IconIndex;
    } catch (error) {
      log.warn(`Icon pack ${this.id} could not be loaded from ${indexFile}: ${String(error)}`);
      this.index = EMPTY_INDEX;
    }
    return this.index;
  }

  /** Absolute path of the PNG for an icon name, e.g. `ios_add`. */
  iconPath(name: string): string | undefined {
    const relative = this.load().icons[name];
    return relative ? path.join(this.rootPath, relative) : undefined;
  }

  /** Resolves `IconData(0xf35b)` style references. */
  iconPathByCodePoint(codePoint: number): string | undefined {
    const name = this.load().codepoints[String(codePoint)];
    return name ? this.iconPath(name) : undefined;
  }

  hasIcon(name: string): boolean {
    return this.load().icons[name] !== undefined;
  }

  names(): string[] {
    return Object.keys(this.load().icons);
  }

  /** Base64 data URI, used for Markdown previews in hovers. */
  dataUri(name: string): string | undefined {
    if (this.dataUris.has(name)) {
      return this.dataUris.get(name);
    }
    const iconPath = this.iconPath(name);
    let uri: string | undefined;
    if (iconPath) {
      try {
        uri = `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`;
      } catch (error) {
        log.debug(`Could not read icon ${iconPath}: ${String(error)}`);
      }
    }
    this.dataUris.set(name, uri);
    return uri;
  }
}

export class IconPacks {
  private readonly packs = new Map<IconPackId, IconPack>();

  constructor(extensionUri: vscode.Uri) {
    const root = path.join(extensionUri.fsPath, 'resources', 'flutter');
    for (const id of ['font_awesome', 'ion', 'material_community'] as const) {
      this.packs.set(id, new IconPack(id, root));
    }
  }

  get(id: IconPackId): IconPack {
    const pack = this.packs.get(id);
    if (!pack) {
      throw new Error(`Unknown icon pack: ${id}`);
    }
    return pack;
  }

  /**
   * Resolves a Dart reference such as `Ionicons.ios_add` or
   * `MdiIcons.accountBox`. Port of `FlutterEditorAnnotator.getIconForPrefix`.
   */
  resolveReference(dartClass: string, member: string): { pack: IconPack; name: string } | undefined {
    switch (dartClass) {
      case 'Ionicons':
        return this.withName('ion', member);
      case 'FontAwesome':
        return this.withName('font_awesome', member);
      case 'MaterialCommunityIcons':
        return this.withName('material_community', member);
      case 'MdiIcons':
        // `MdiIcons` exposes lowerCamelCase members of the same icon set.
        return this.withName('material_community', toSnakeCase(member));
      default:
        return undefined;
    }
  }

  private withName(id: IconPackId, name: string): { pack: IconPack; name: string } | undefined {
    const pack = this.get(id);
    return pack.hasIcon(name) ? { pack, name } : undefined;
  }

  /**
   * Resolves the pack for an `IconData(0x…)` literal by file name, exactly like
   * `FlutterEditorAnnotator.getIconForFilename`.
   */
  packForFileName(fileName: string): IconPack | undefined {
    if (fileName.includes('ionicons')) {
      return this.get('ion');
    }
    if (fileName.includes('font_awesome')) {
      return this.get('font_awesome');
    }
    if (fileName.includes('material_community_icons')) {
      return this.get('material_community');
    }
    return undefined;
  }
}

export const ICON_CLASS_NAMES = ['Ionicons', 'FontAwesome', 'MaterialCommunityIcons', 'MdiIcons'] as const;
