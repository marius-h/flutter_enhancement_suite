import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeBase64, formatNumberWithK, toLowerCamelCase, toSnakeCase, toUpperCamelCase } from '../util/strings';
import { parseBlame, formatRelativeTime } from '../util/gitParsing';

test('converts between the casings the templates need', () => {
  assert.equal(toSnakeCase('MyAwesomeWidget'), 'my_awesome_widget');
  assert.equal(toSnakeCase('HTTPClientWidget'), 'http_client_widget');
  assert.equal(toSnakeCase('already_snake'), 'already_snake');
  assert.equal(toSnakeCase('With Spaces'), 'with_spaces');
  assert.equal(toUpperCamelCase('my_awesome_widget'), 'MyAwesomeWidget');
  assert.equal(toLowerCamelCase('my_awesome_widget'), 'myAwesomeWidget');
});

test('formats like counts the way pub.dev does', () => {
  assert.equal(formatNumberWithK(0), '0');
  assert.equal(formatNumberWithK(999), '999');
  assert.equal(formatNumberWithK(1000), '1k');
  assert.equal(formatNumberWithK(1234), '1.2k');
  assert.equal(formatNumberWithK(15678), '15.7k');
});

test('decodes the base64 GitHub returns for READMEs', () => {
  assert.equal(decodeBase64('SGVsbG8sIHdvcmxkIQ=='), 'Hello, world!');
  assert.equal(decodeBase64('SGVsbG8s\nIHdvcmxkIQ==\n'), 'Hello, world!');
});

test('parses git blame porcelain output', () => {
  const output = [
    '1234567890123456789012345678901234567890 1 1 1',
    'author Ada Lovelace',
    'author-mail <ada@example.com>',
    'author-time 1700000000',
    'summary Add the widget',
    'filename lib/main.dart',
    '\tclass Foo {}',
  ].join('\n');

  const entries = parseBlame(output);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].line, 1);
  assert.equal(entries[0].author, 'Ada Lovelace');
  assert.equal(entries[0].authorMail, 'ada@example.com');
  assert.equal(entries[0].timestamp, 1_700_000_000_000);
  assert.equal(entries[0].summary, 'Add the widget');
});

test('formats blame timestamps relatively', () => {
  const now = Date.UTC(2024, 0, 10);
  assert.match(formatRelativeTime(now - 5 * 60 * 1000, now), /minute/);
  assert.match(formatRelativeTime(now - 3 * 24 * 60 * 60 * 1000, now), /day/);
  assert.match(formatRelativeTime(now - 400 * 24 * 60 * 60 * 1000, now), /year/);
});
