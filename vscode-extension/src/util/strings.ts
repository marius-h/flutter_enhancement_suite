/** Port of `utils/CaseChanger.kt` and `utils/TypeUtils.kt`. */

/** `MyWidget` -> `my_widget` */
export function toSnakeCase(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();
}

/** `my_widget` -> `MyWidget` */
export function toUpperCamelCase(value: string): string {
  return value
    .split(/[_\s-]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/** `my_widget` -> `myWidget` */
export function toLowerCamelCase(value: string): string {
  const camel = toUpperCamelCase(value);
  return camel.charAt(0).toLowerCase() + camel.slice(1);
}

/** `1234` -> `1.2k`, mirroring `formatNumberWithK`. */
export function formatNumberWithK(count: number): string {
  if (Math.abs(count) <= 999) {
    return String(count);
  }
  const value = count / 1000;
  const rounded = Math.round(value * 10) / 10;
  return `${rounded}k`;
}

export function decodeBase64(value: string): string {
  return Buffer.from(value.replace(/\s+/g, ''), 'base64').toString('utf8');
}

/** Escapes text that is embedded into a Markdown hover. */
export function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_{}[\]()#+\-.!|])/g, '\\$1');
}
