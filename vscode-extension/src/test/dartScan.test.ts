import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  findCalls,
  findUntypedDeclarations,
  maskLiterals,
  parameterName,
  typeFromHover,
} from '../util/dartScan';

test('masks strings and comments but keeps offsets', () => {
  const source = `final a = 'Ionicons.ios_add'; // Ionicons.ios_add\nfinal b = 1;`;
  const masked = maskLiterals(source);
  assert.equal(masked.length, source.length);
  assert.ok(!masked.includes('Ionicons'));
  assert.ok(masked.includes('final b = 1;'));
});

test('finds calls and splits their arguments', () => {
  const source = `Padding(padding: const EdgeInsets.all(8), child: Text('hi', style: s))`;
  const calls = findCalls(source);
  const padding = calls.find((call) => call.name === 'Padding')!;

  assert.equal(padding.args.length, 2);
  assert.equal(padding.args[0].name, 'padding');
  assert.equal(padding.args[1].name, 'child');

  const text = calls.find((call) => call.name === 'Text')!;
  assert.equal(text.args.length, 2);
  assert.equal(text.args[0].name, undefined);
  assert.equal(text.args[0].text, "'hi'");
  assert.equal(text.args[1].name, 'style');
});

test('does not treat control flow keywords as calls', () => {
  const calls = findCalls('if (a) { for (final x in y) { print(x); } }');
  assert.deepEqual(
    calls.map((call) => call.name),
    ['print']
  );
});

test('finds untyped declarations only', () => {
  const source = `
    var a = 1;
    final String b = 'x';
    final c = compute();
    const d = 2;
    for (final item in items) {}
  `;
  const declarations = findUntypedDeclarations(source);
  assert.deepEqual(
    declarations.map((declaration) => declaration.identifier),
    ['a', 'c', 'd', 'item']
  );
});

test('extracts the parameter name out of a signature label', () => {
  assert.equal(parameterName('String name'), 'name');
  assert.equal(parameterName('{Key? key}'), 'key');
  assert.equal(parameterName('[int count = 0]'), 'count');
  assert.equal(parameterName('required this.child'), 'child');
});

test('reads the type out of a Dart hover', () => {
  assert.equal(typeFromHover('```dart\nString name\n```\n\nSome docs', 'name'), 'String');
  assert.equal(typeFromHover('```dart\nList<Map<String, int>> data\n```', 'data'), 'List<Map<String, int>>');
  assert.equal(typeFromHover('```dart\nfinal int count\n```', 'count'), 'int');
  assert.equal(typeFromHover('```dart\ndynamic thing\n```', 'thing'), undefined);
  assert.equal(typeFromHover('no code block here', 'name'), undefined);
});
