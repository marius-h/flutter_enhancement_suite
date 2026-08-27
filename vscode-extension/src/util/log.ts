import * as vscode from 'vscode';

let channel: vscode.LogOutputChannel | undefined;

export function initLogger(context: vscode.ExtensionContext): vscode.LogOutputChannel {
  channel = vscode.window.createOutputChannel('Flutter Enhancement Suite', { log: true });
  context.subscriptions.push(channel);
  return channel;
}

export const log = {
  debug(message: string, ...args: unknown[]): void {
    channel?.debug(message, ...args);
  },
  info(message: string, ...args: unknown[]): void {
    channel?.info(message, ...args);
  },
  warn(message: string, ...args: unknown[]): void {
    channel?.warn(message, ...args);
  },
  error(message: string, error?: unknown): void {
    if (error instanceof Error) {
      channel?.error(error, message);
    } else if (error !== undefined) {
      channel?.error(`${message}: ${String(error)}`);
    } else {
      channel?.error(message);
    }
  },
  show(): void {
    channel?.show();
  },
};
