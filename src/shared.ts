import { Color, Icon } from "@raycast/api";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

/**
 * Shared plumbing for the two coverage commands (menu-bar glance + Coverage list).
 * Both read the same `sxt status --json` and present coverage identically — this is the one
 * source of truth for how a key's state maps to emoji, icon, colour, and wording.
 *
 * The Waiting command reads a different signal entirely (tmux window state); its plumbing
 * lives in `windows.ts`.
 */

export const SXT = join(homedir(), ".local/bin/sxt");
export const TOOLBOX = join(homedir(), "Developer/toolbox");

// sxt reads the store + config from these; `status` needs no API tokens (local read only).
export const SXT_ENV = {
  DATA_DIR: join(TOOLBOX, "private/data"),
  ENV_DIR: join(TOOLBOX, "private/env"),
};

export const DASHBOARD_URL = "logseq://graph/KB?page=Health_Dashboard_1";

// Rendering the store into Logseq is the one *write* Tell-Tale performs — a deliberate step beyond
// read-only, kept as its own action (never folded into Refresh, which only re-polls sxt). Two
// surfaces, rendered together: today's journal `# Parameters` block and the Goals dashboard page.
// Both stay unscheduled — Raycast is the right owner (a signed, consented app can write ~/Documents
// where the launchd sync spine can't) and on-demand is enough.
const JOURNAL_SCRIPT = join(TOOLBOX, "scripts/health/sxt_journal_to_logseq.py");
const DASHBOARD_SCRIPT = join(TOOLBOX, "scripts/health/sxt_dashboard_to_logseq.py");
const PYTHON = "/usr/bin/python3"; // stdlib-only scripts; no mise/venv needed

const execFileP = promisify(execFile);

async function runRenderer(script: string): Promise<string> {
  const { stdout } = await execFileP(PYTHON, [script], { env: { ...process.env, ...SXT_ENV } });
  return stdout.trim().split("\n")[0];
}

// Render both Logseq surfaces from the store — journal first, then dashboard. Resolves to a
// one-line summary of each; rejects with stderr on the first failure.
export async function updateLogseq(): Promise<string> {
  const journal = await runRenderer(JOURNAL_SCRIPT);
  const dashboard = await runRenderer(DASHBOARD_SCRIPT);
  return `${journal} · ${dashboard}`;
}

// One emoji per key, in catalog order.
export const KEY_EMOJI: Record<string, string> = {
  calories: "🥕",
  lifting_volume: "🏋️",
  fasting: "🕐",
  training_session: "💪",
};

export type CoverageState = "present" | "standin" | "explained" | "missing";

export type StatusKey = {
  key: string;
  state: CoverageState;
  present: boolean;
  value: string | null;
  source: string | null;
  last: string | null;
  explained: string | null;
  providers: string[];
};

export type Status = { date: string; complete: boolean; keys: StatusKey[] };

// calorie_limit -> "Calorie Limit"
export function label(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function emoji(key: string): string {
  return KEY_EMOJI[key] ?? "•";
}

export function parseStatus(raw: string | undefined): Status | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (!Array.isArray(p.keys)) return null;
    return p as Status;
  } catch {
    return null;
  }
}

export function stateColor(k: StatusKey): Color {
  switch (k.state) {
    case "present":
      return Color.Green; // recorded
    case "standin":
      return Color.Yellow; // hand-entered where a source should own it
    case "explained":
      // You acknowledged it = a conscious "I'm fine here" (green). A source that synced nothing is
      // only soft-confirmed and can be stale — not vouched for by you, so amber to eyeball (yellow).
      return k.explained === "you" ? Color.Green : Color.Yellow;
    case "missing":
      return Color.Red; // the only not-ok state
  }
}

export function coverageIcon(k: StatusKey): { source: Icon; tintColor: Color } {
  const source =
    k.state === "explained"
      ? Icon.MinusCircle
      : k.state === "missing"
        ? Icon.XMarkCircle
        : Icon.CheckCircle;
  return { source, tintColor: stateColor(k) };
}

// Human wording for a key's coverage, used as subtitle in both commands.
export function coverageSubtitle(k: StatusKey): string {
  switch (k.state) {
    case "present":
      return k.value ?? "";
    case "standin":
      return `${k.value ?? ""}  · stand-in`;
    case "explained":
      return k.explained === "you" ? "none · acknowledged" : `none · ${k.explained} synced nothing`;
    case "missing":
      return k.providers.length > 0 ? `missing · could sync from ${k.providers.join(", ")}` : "missing";
  }
}

// The menu-bar title: each key's emoji labelling its value, in order. Only keys that carry a
// signal appear — recorded values, or a red dot for an unexplained gap. Explained-empty keys
// (a source synced nothing / acknowledged) are silent, so the bar shows only what's actionable.
//   present/standin -> "🥕 2400 kcal"   ·   missing -> "🥕🔴"   ·   explained-empty -> hidden
export function barTitle(status: Status): string {
  return status.keys
    .filter((k) => k.state !== "explained")
    .map((k) => (k.state === "missing" ? `${emoji(k.key)}🔴` : `${emoji(k.key)} ${k.value}`))
    .join("   ");
}
