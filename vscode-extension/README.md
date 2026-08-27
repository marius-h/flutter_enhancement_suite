# Flutter Enhancement Suite for VS Code

A complete port of the [Flutter Enhancement Suite](https://plugins.jetbrains.com/plugin/12693-flutter-enhancement-suite)
plugin for IntelliJ IDEA and Android Studio to Visual Studio Code.

Simplify pubspec.yaml management, auto-complete pub packages, view a package's changelog and
documentation, and boost your workflow with parameter name and variable type hints, widget creation
and extraction, snippets, and icon previews.

> Requires the [Dart](https://marketplace.visualstudio.com/items?itemName=Dart-Code.dart-code) extension.
> Most editor features talk to the Dart analysis server through it.

## pubspec.yaml features

### Auto-complete pub packages

Start typing a package name under `dependencies:` and pick it from the list — the package is
inserted with its current version. The like count, the *Flutter Favorite* badge, the author and a
short description are shown next to each entry, and `pub get` runs automatically after the
insertion.

### Update pub packages

Outdated dependencies are underlined. Use the quick fix (`⌘.` / `Ctrl+.`) to pick
**Update package**, **Update package without running pub get**, or **Update all outdated packages**.

### View a package's documentation

Hover over a package's name to read its description and README.

### View a package's changelog

Hover over a package's version number to read its CHANGELOG.

### Open a package's page on pub.dev

`⌘`/`Ctrl` + click on a package name opens it on pub.dev.

## Editor features

| Feature | How to reach it |
| --- | --- |
| **Parameter name hints** | Shown inline in front of positional arguments |
| **Variable type hints** | Shown next to `var`/`final`/`const` declarations |
| **Usages, implementations and contributors** | Code lenses above Dart declarations |
| **Make private / make public** | Refactor quick fix (`⌘.` / `Ctrl+.`) on a declaration |
| **Extract widget to a new file** | `⌘⌥E` / `Ctrl+Alt+E`, or the editor context menu |
| **Generate widgets** | *Flutter Enhancement Suite: New Flutter Widget…*, or right-click a folder |
| **Dart & Flutter snippets** | 76 snippets, identical to the IntelliJ live templates ([list](../SNIPPETS.md)) |
| **Postfix completion** | `expression.var`, `.final`, `.const`, `.return`, `.await`, `.print`, `.notnull` |
| **Icon previews** | Gutter icons and hover previews for `flutter_vector_icons` packs |
| **Run pub get** | Context menu of `pubspec.yaml` and of any folder |
| **Create bug report** | *Flutter Enhancement Suite: Create Bug Report* |

### Custom widget templates

Put `.ft`/`.tpl` files into `.flutter_file_templates/` in your workspace and they show up in the
**New Flutter Widget** picker. `${CamelCaseName}` and `${NAME}` are substituted; the Velocity
directives IntelliJ templates use (`#set`, `#foreach`, `#end`, `#parse`) are ignored, so existing
templates keep working. The folder is configurable through
`flutterEnhancementSuite.customTemplatesPath`.

### Icon previews

Icon previews require [`flutter_vector_icons`](https://pub.dev/packages/flutter_vector_icons) in
your dependencies. FontAwesome, Ionicons and MaterialCommunityIcons/MdiIcons are supported, exactly
as in the IntelliJ plugin.

## Settings

Every feature can be turned off individually under **Settings → Extensions → Flutter Enhancement
Suite**:

| Setting | Default |
| --- | --- |
| `flutterEnhancementSuite.pubspec.completion.enabled` | `true` |
| `flutterEnhancementSuite.pubspec.completion.runPubGetOnInsert` | `true` |
| `flutterEnhancementSuite.pubspec.updateChecks.enabled` | `true` |
| `flutterEnhancementSuite.pubspec.updateChecks.includePrereleases` | `false` |
| `flutterEnhancementSuite.pubspec.documentation.enabled` | `true` |
| `flutterEnhancementSuite.pubspec.changelog.enabled` | `true` |
| `flutterEnhancementSuite.parameterHints.enabled` | `true` |
| `flutterEnhancementSuite.parameterHints.blackList` | `dart.core`, `(fn)`, `(a)`, `(a, b)` |
| `flutterEnhancementSuite.typeHints.enabled` | `true` |
| `flutterEnhancementSuite.typeHints.insertBeforeIdentifier` | `true` |
| `flutterEnhancementSuite.codeLens.references.enabled` | `true` |
| `flutterEnhancementSuite.codeLens.implementations.enabled` | `true` |
| `flutterEnhancementSuite.codeLens.contributors.enabled` | `true` |
| `flutterEnhancementSuite.icons.gutterPreviews.enabled` | `true` |
| `flutterEnhancementSuite.icons.hoverPreviews.enabled` | `true` |
| `flutterEnhancementSuite.visibilityIntentions.enabled` | `true` |
| `flutterEnhancementSuite.postfixCompletion.enabled` | `true` |
| `flutterEnhancementSuite.customTemplatesPath` | `.flutter_file_templates` |
| `flutterEnhancementSuite.github.token` | *(empty)* |

Set `flutterEnhancementSuite.github.token` if you hit GitHub's anonymous rate limit of 60 requests
per hour while browsing package documentation.

## How the port maps to the IntelliJ plugin

| IntelliJ plugin | VS Code port |
| --- | --- |
| `PubspecCompletionContributor` | `CompletionItemProvider` for `pubspec.yaml` |
| `PackageUpdateExternalAnnotator` + `DependencyQuickFix` | `DiagnosticCollection` + `CodeActionProvider` |
| `PubDocumentationProvider`, `PubChangelogProvider` | one `HoverProvider` (position decides doc vs. changelog) |
| `PackageReferenceContributor`, `UrlAnnotator` | `DocumentLinkProvider` |
| `DartInlayParameterHintsProvider` | `InlayHintsProvider` + `vscode.executeSignatureHelpProvider` |
| `DartTypeInlayHintsProvider` | `InlayHintsProvider` + `vscode.executeHoverProvider` |
| `DartReferencesCodeVisionProvider` | `CodeLensProvider` + `vscode.executeReferenceProvider` |
| `DartInheritorsCodeVisionProvider` | `CodeLensProvider` + `vscode.executeImplementationProvider` |
| `DartVcsCodeVisionContext` | `CodeLensProvider` backed by `git blame` |
| `MakePrivateIntention`, `MakePublicIntention` | `CodeActionProvider` + `vscode.executeDocumentRenameProvider` |
| `ExtractWidgetToFileAction` + `ExtractWidgetDialog` | Dart's `refactor.extract` code action, then the class is moved into a new file |
| `NewFlutterWidgetAction`, `CustomFlutterTemplateManager` | quick pick + templates in `templates/` |
| `RunPackagesGetAction`, `FlutterProjectUtils` | `dart.getPackages`, with a shell task as fallback |
| `FlutterEditorAnnotator`, `FlutterIconRenderer` | gutter decorations |
| `FlutterIconCompletionContributor` | hover previews (VS Code allows no custom completion icons) |
| Live templates (`Dart.xml`, `Flutter.xml`) | generated `snippets/*.json` |
| `PluginBugReportSubmitter` | *Create Bug Report* command |
| `DartBreadcrumbsInfoProvider` | not needed — VS Code builds breadcrumbs from the Dart document symbols |
| `LiveTemplatePreviewProvider` | not needed — VS Code previews snippets in the completion popup |

## Development

```bash
npm install          # install dev dependencies
npm run compile      # sync icon assets and bundle to dist/
npm run watch        # rebuild on change
npm test             # type-check and run the unit tests
npm run package      # produce a .vsix
```

`npm run sync-assets` copies the icon packs out of the IntelliJ plugin's
`src/main/resources/flutter` into `resources/flutter` and converts the `.properties` indices to
JSON; `npm run generate-snippets` regenerates `snippets/*.json` from `src/main/resources/liveTemplates`.
Both directories are generated, so the icon assets are not checked into Git.

`node scripts/smoke.js` runs the pub.dev and GitHub client against the live APIs outside an
extension host, which is handy when a response format changes.

Press `F5` in VS Code to launch an Extension Development Host.

### The marketplace icon

The marketplace needs a PNG while the IntelliJ plugin only ships an SVG, so `resources/logo.png` is
rasterised from `resources/logo.svg`:

```bash
npm run render-icon           # 256×256 by default
ICON_SIZE=128 npm run render-icon
```

The PNG is checked in; the script only has to run when the logo changes.

## License

Apache License 2.0 — same as the IntelliJ plugin.
