import { Action, ActionPanel, Color, closeMainWindow, Icon, List } from "@raycast/api";
import { useState } from "react";
import { dismissWindow, focusWindow, readWaiting, TmuxWindow } from "./windows";

/**
 * Waiting (view) — the hotkey surface for the menu bar's red dot.
 *
 * A menu-bar dropdown cannot be opened by hotkey, which is why Coverage exists alongside the
 * coverage marker; this is the same move for the attention marker. It is also the better surface for
 * the job: the rows are fuzzy-searchable and Enter acts, where the dropdown wants a mouse.
 *
 * Enter goes to the window and clears its marker — arriving is the same as having seen it. ⌘⏎
 * dismisses without going, for the session whose answer you already know is "not now".
 */
export default function Waiting() {
  // Read once per mount, and again only when something here changes it. The list is a snapshot of a
  // moment either way; the menu-bar marker is the surface that stays live.
  const [windows, setWindows] = useState<TmuxWindow[]>(readWaiting);

  async function go(w: TmuxWindow) {
    await closeMainWindow();
    await focusWindow(w);
  }

  async function dismiss(w: TmuxWindow) {
    await dismissWindow(w);
    setWindows(readWaiting());
  }

  return (
    <List navigationTitle="Tell-Tale — Waiting for You" searchBarPlaceholder="Filter waiting sessions">
      <List.EmptyView
        icon={{ source: Icon.CheckCircle, tintColor: Color.Green }}
        title="Nothing is waiting"
        description="No tmux window is asking for a decision."
      />
      {windows.map((w) => (
        <List.Item
          key={w.target}
          icon={{ source: Icon.CircleFilled, tintColor: Color.Red }}
          title={w.session}
          subtitle={w.name}
          accessories={[{ tag: { value: "waiting", color: Color.Red } }]}
          actions={
            <ActionPanel>
              <Action title="Switch to Window" icon={Icon.ArrowRight} onAction={() => go(w)} />
              <Action
                title="Dismiss"
                icon={Icon.Check}
                shortcut={{ modifiers: ["cmd"], key: "return" }}
                onAction={() => dismiss(w)}
              />
              <Action
                title="Refresh"
                icon={Icon.ArrowClockwise}
                shortcut={{ modifiers: ["cmd"], key: "r" }}
                onAction={() => setWindows(readWaiting())}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
