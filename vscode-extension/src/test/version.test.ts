import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyConstraintOperator,
  compareVersions,
  isNewerVersion,
  isPreRelease,
  parseVersion,
  versionFromConstraint,
} from '../util/version';

test('parses full and partial versions', () => {
  assert.deepEqual(parseVersion('1.2.3'), { major: 1, minor: 2, patch: 3, preRelease: [] });
  assert.deepEqual(parseVersion('2.0'), { major: 2, minor: 0, patch: 0, preRelease: [] });
  assert.deepEqual(parseVersion('3.1.4-beta.2'), { major: 3, minor: 1, patch: 4, preRelease: ['beta', '2'] });
  assert.equal(parseVersion('not-a-version'), undefined);
});

test('orders releases before pre-releases', () => {
  assert.ok(compareVersions('1.0.0-beta', '1.0.0') < 0);
  assert.ok(compareVersions('1.0.0', '1.0.0-beta') > 0);
  assert.ok(compareVersions('1.0.0-alpha', '1.0.0-beta') < 0);
  assert.ok(compareVersions('1.0.0-beta.2', '1.0.0-beta.10') < 0);
  assert.equal(compareVersions('1.2.3+5', '1.2.3+9'), 0);
});

test('detects newer versions the way the IntelliJ plugin did', () => {
  assert.equal(isNewerVersion('1.0.0', '1.0.1'), true);
  assert.equal(isNewerVersion('1.10.0', '1.9.0'), false);
  assert.equal(isNewerVersion('2.0.0', '10.0.0'), true);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
});

test('recognises pre-releases', () => {
  assert.equal(isPreRelease('1.0.0-nullsafety.1'), true);
  assert.equal(isPreRelease('1.0.0'), false);
});

test('reads the pinned version out of a constraint', () => {
  assert.equal(versionFromConstraint('^1.2.3'), '1.2.3');
  assert.equal(versionFromConstraint('">=1.2.3 <2.0.0"'), '1.2.3');
  assert.equal(versionFromConstraint('1.2.3'), '1.2.3');
  assert.equal(versionFromConstraint('any'), undefined);
});

test('keeps the constraint operator when updating', () => {
  assert.equal(applyConstraintOperator('^1.0.0', '2.0.0'), '^2.0.0');
  assert.equal(applyConstraintOperator('~1.0.0', '2.0.0'), '~2.0.0');
  assert.equal(applyConstraintOperator('1.0.0', '2.0.0'), '^2.0.0');
  assert.equal(applyConstraintOperator('">=1.0.0 <2.0.0"', '2.1.0'), '"^2.1.0"');
  assert.equal(applyConstraintOperator("'^1.0.0'", '2.0.0'), "'^2.0.0'");
});
