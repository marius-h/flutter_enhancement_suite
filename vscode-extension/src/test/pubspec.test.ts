import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getProjectName,
  isFlutterProject,
  isPubPackageName,
  getPubPackageName,
  parseDependencies,
  parseRemoteDependencies,
} from '../util/pubspec';

const PUBSPEC = `name: my_app
description: A sample app.
version: 1.0.0+1

environment:
  sdk: ">=3.0.0 <4.0.0"

dependencies:
  flutter:
    sdk: flutter
  http: ^1.1.0
  provider: 6.0.5
  # a comment
  shared_preferences: ">=2.0.0 <3.0.0"
  my_local_package:
    path: ../my_local_package
  from_git:
    git:
      url: https://github.com/example/from_git.git
  hosted_package:
    hosted: https://my-pub.example.com
    version: ^2.3.4

dev_dependencies:
  flutter_test:
    sdk: flutter
  build_runner: ^2.4.0

flutter:
  uses-material-design: true
`;

test('reads the project name', () => {
  assert.equal(getProjectName(PUBSPEC), 'my_app');
  assert.equal(getProjectName('description: nope'), undefined);
});

test('detects a Flutter project', () => {
  assert.equal(isFlutterProject(PUBSPEC), true);
  assert.equal(isFlutterProject('name: pure_dart\ndependencies:\n  http: ^1.0.0\n'), false);
});

test('parses every dependency with its position', () => {
  const entries = parseDependencies(PUBSPEC);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));

  assert.deepEqual([...byName.keys()].sort(), [
    'build_runner',
    'flutter',
    'flutter_test',
    'from_git',
    'hosted_package',
    'http',
    'my_local_package',
    'provider',
    'shared_preferences',
  ]);

  const http = byName.get('http')!;
  assert.equal(http.section, 'dependencies');
  assert.equal(http.constraint, '^1.1.0');
  assert.equal(http.isLocal, false);
  assert.equal(PUBSPEC.split('\n')[http.line].slice(http.nameStart, http.nameEnd), 'http');
  assert.equal(
    PUBSPEC.split('\n')[http.line].slice(http.constraintStart, http.constraintEnd),
    '^1.1.0'
  );

  assert.equal(byName.get('shared_preferences')!.constraint, '">=2.0.0 <3.0.0"');
  assert.equal(byName.get('my_local_package')!.isLocal, true);
  assert.equal(byName.get('from_git')!.isLocal, true);
  assert.equal(byName.get('flutter')!.isLocal, true);
  assert.equal(byName.get('build_runner')!.section, 'dev_dependencies');
});

test('picks up the version of a hosted dependency block but keeps it off pub.dev', () => {
  const hosted = parseDependencies(PUBSPEC).find((entry) => entry.name === 'hosted_package')!;
  assert.equal(hosted.constraint, '^2.3.4');
  // A custom `hosted:` URL must not be resolved against pub.dev.
  assert.equal(hosted.isLocal, true);
});

test('remote dependencies exclude sdk, git and path packages', () => {
  const names = parseRemoteDependencies(PUBSPEC).map((entry) => entry.name);
  assert.deepEqual(names.sort(), ['build_runner', 'http', 'provider', 'shared_preferences']);
});

test('ignores commented out dependencies', () => {
  const entries = parseDependencies('dependencies:\n  # http: ^1.0.0\n  dio: ^5.0.0\n');
  assert.deepEqual(
    entries.map((entry) => entry.name),
    ['dio']
  );
});

test('keeps the IntelliJ line helpers working', () => {
  assert.equal(isPubPackageName('  http: ^1.1.0'), true);
  assert.equal(isPubPackageName('  sdk: flutter'), false);
  assert.equal(isPubPackageName('name: my_app'), false);
  assert.equal(getPubPackageName('  http: ^1.1.0'), 'http');
});
