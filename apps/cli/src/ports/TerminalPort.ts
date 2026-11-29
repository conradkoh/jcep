/**
 * The only way the CLI touches stdin, stdout and stderr. stdout carries result lines only;
 * stderr carries the banner, prompts, guidance, progress, warnings and every `Error:` line.
 */
export interface TerminalPort {
  /** `stdin.isTTY === true` and JSON mode is off. */
  readonly isInteractive: boolean;
  out(line: string): void;
  err(line: string): void;
  /** Visible input line; prompt goes to stderr; `''` on EOF or Ctrl-C. */
  readVisible(prompt: string): Promise<string>;
  /** Hidden input line; prompt goes to stderr; `''` on EOF or Ctrl-C. */
  readHidden(prompt: string): Promise<string>;
}
