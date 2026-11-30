import { execFile, execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { TOOLBOX } from "./shared";

/**
 * Plumbing for the Waiting command — the tmux side of Tell-Tale.
 *
 * A window carrying long-running work records its state as a window-scoped `@window_state`
 * option, set by `set_window_state.sh` (driven from Claude Code's hooks, or any wrapper script
 * around slow work). The tmux status bar already renders it; this reads the same option so the
 * signal reaches the menu bar too, for the windows not currently on screen.
 *
 * `waiting` is only ever stored for a window Miki is *not* looking at — the setter downgrades it
 * to cleared when the pane is already being watched. So every `waiting` window found here is by
 * construction something that wants attention and isn't getting it.
 */

export const TMUX = "/opt/homebrew/bin/tmux";
// The stable link Rex installs; the binary behind it moves with every update.
const REX = join(homedir(), ".local/bin/rex");
const SET_WINDOW_STATE = join(TOOLBOX, "scripts/tmux_statusbar/set_window_state.sh");

const execFileP = promisify(execFile);

// Let tmux do the filtering: `-f` keeps only the windows actually waiting, so every line that comes
// back is one, and an empty result means nothing wants attention. That leaves this side with no
// state comparison to get wrong, and no need to ship the rest of the window list across.
//
// `session:index` is what every tmux -t flag wants, and tmux forbids a colon in a session name, so
// the target arrives ready to use. The window name is free-form, hence last: it is a label only, and
// splitting on the first pipe means even a pipe inside it can spoil nothing but its own text.
const FORMAT = "#{session_name}:#{window_index}|#{window_name}";

const LIST_ARGS = ["list-windows", "-a", "-f", "#{==:#{@window_state},waiting}", "-F", FORMAT];

export type TmuxWindow = {
  target: string;
  session: string;
  name: string;
};

// Read synchronously, on purpose. A menu-bar command that renders `null` is *done* — Raycast takes
// it as "no item" and ends the run, so an async read that resolves afterwards is never seen. That
// is the whole reason this is not a hook: one local tmux call, a few milliseconds, and the render
// is a plain function of an answer already in hand.
//
// tmux exits non-zero when no server is running, which is not an error worth reporting: no server
// means no windows and so nothing waiting. Same for a tmux that has moved — the marker simply never
// appears, and the tmux status bar is right there to contradict it.
export function readWaiting(): TmuxWindow[] {
  try {
    return parseWaiting(execFileSync(TMUX, LIST_ARGS, { encoding: "utf8", timeout: 5000 }));
  } catch {
    return [];
  }
}

function parseWaiting(raw: string | undefined): TmuxWindow[] {
  if (!raw) return [];
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const pipe = line.indexOf("|");
      const target = pipe === -1 ? line : line.slice(0, pipe);
      return { target, session: target.split(":")[0], name: pipe === -1 ? "" : line.slice(pipe + 1) };
    });
}

// Point the terminal at a window and raise it. `select-window` makes it current inside its own
// session regardless of who is attached; `switch-client` moves the most recently used client onto
// that session, and simply fails when no client is attached — harmless, since raising Rex is
// what surfaces the work either way.
export async function focusWindow(w: TmuxWindow): Promise<void> {
  await execFileP(TMUX, ["select-window", "-t", w.target]).catch(() => undefined);
  await execFileP(TMUX, ["switch-client", "-t", w.target]).catch(() => undefined);
  await showTmuxTab(w.session).catch(() => undefined);
  await execFileP("/usr/bin/open", ["-a", "Rex"]).catch(() => undefined);
  // Arriving at the window is the same as having seen it, and nothing else clears the state until
  // the session's next tool call. Go through the script rather than writing the option directly,
  // so the state vocabulary keeps one owner.
  await dismissWindow(w);
}

// Raising Rex shows whichever tab was last in front, and the tmux client may sit in another one.
// So find the tab whose terminal runs a client now on the session, and bring that tab forward.
// A Rex terminal reports the program in its foreground, and a tmux client's pid is what tmux
// reports for it, so the two meet on the pid. Anything not found leaves Rex as it is.
async function showTmuxTab(session: string): Promise<void> {
  const pids = new Set(
    (await run(TMUX, ["list-clients", "-t", session, "-F", "#{client_pid}"]))
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter((pid) => pid > 0),
  );
  if (pids.size === 0) return;

  const tab = await findTab(pids);
  if (!tab) return;

  // The server makes the tab the active one in its Rex session. The app's session.select
  // ignores its window_id for that, but is what brings the Rex session itself to the front when
  // the app shows another one.
  await run(REX, ["window", "focus", tab.window, "-s", tab.session]);
  await showSession(tab.session).catch(() => undefined);
}

// Client actions go to a Rex app, not the server, and need its Remote Control setting on. The
// local app is connected over the unix socket; one on the iPad comes in over ssh and must not be
// the one that switches.
async function showSession(session: string): Promise<void> {
  const { clients } = JSON.parse(await run(REX, ["client", "ls", "--json"])) as {
    clients: { client_id: string; info?: { kind?: string }; principal?: { transport?: string } }[];
  };
  const app = clients.find((c) => c.info?.kind === "app" && c.principal?.transport === "unix");
  if (!app) return;
  await run(REX, ["-C", app.client_id, "do", "session.select", `session_id=${session}`]);
}

async function findTab(pids: Set<number>): Promise<{ session: string; window: string } | undefined> {
  const { sessions } = JSON.parse(await run(REX, ["ls", "--json"])) as { sessions: { session_id: string }[] };
  for (const { session_id } of sessions) {
    const { blocks } = JSON.parse(await run(REX, ["block", "ls", "-s", session_id, "--json"])) as {
      blocks: { block_id: string; window_id: string; creator_name: string }[];
    };
    for (const block of blocks.filter((b) => b.creator_name === "com.superlogical.terminal")) {
      const proc = JSON.parse(await run(REX, ["block", "call", "-b", block.block_id, "process"])) as {
        foreground?: { pid?: number };
      };
      if (proc.foreground?.pid && pids.has(proc.foreground.pid)) {
        return { session: session_id, window: block.window_id };
      }
    }
  }
  return undefined;
}

async function run(file: string, args: string[]): Promise<string> {
  const { stdout } = await execFileP(file, args, { encoding: "utf8", timeout: 5000 });
  return stdout;
}

// The script reads the hook's JSON from stdin whenever stdin is not a terminal, and execFile hands
// it a pipe that stays open, so close it: otherwise the script waits forever on input never sent.
export async function dismissWindow(w: TmuxWindow): Promise<void> {
  const setState = execFileP(SET_WINDOW_STATE, ["clear", w.target]);
  setState.child.stdin?.end();
  await setState.catch(() => undefined);
}
