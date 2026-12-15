import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentRoleKey } from "@avo/contracts";

const dir = dirname(fileURLToPath(import.meta.url));
const cache = new Map<string, string>();

function load(rel: string): string {
  let text = cache.get(rel);
  if (text === undefined) {
    text = readFileSync(join(dir, rel), "utf8").trim();
    cache.set(rel, text);
  }
  return text;
}

export const prompts = {
  base: () => load("base.md"),
  role: (key: AgentRoleKey) => load(`roles/${key}.md`),
  meeting: () => load("protocols/meeting.md"),
  task: () => load("protocols/task.md"),
  moderator: () => load("protocols/moderator.md"),
  canvas: () => load("protocols/canvas.md"),
};

/**
 * Mengganti {{nama_variabel}} dengan nilainya. Variabel yang tidak dikenal
 * dibiarkan apa adanya supaya mudah terlihat saat debugging.
 */
export function renderTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) => {
    const value = vars[key];
    return value === undefined ? match : String(value);
  });
}
