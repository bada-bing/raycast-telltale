import { Action, ActionPanel, Color, Icon, List, open, showToast, Toast } from "@raycast/api";
import { useExec } from "@raycast/utils";
import {
  coverageIcon,
  coverageSubtitle,
  DASHBOARD_URL,
  emoji,
  label,
  parseStatus,
  stateColor,
  StatusKey,
  SXT,
  SXT_ENV,
  updateDashboard,
} from "./shared";

// Regenerate the Logseq Health_Dashboard from sxt, with toast feedback. The one write action —
// separate from Refresh (which only re-polls sxt), so read and write never blur.
async function runDashboardUpdate() {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Updating Health Dashboard…" });
  try {
    const summary = await updateDashboard();
    toast.style = Toast.Style.Success;
    toast.title = "Health Dashboard updated";
    toast.message = summary.split("\n")[0];
  } catch (err) {
    toast.style = Toast.Style.Failure;
    toast.title = "Update failed";
    toast.message = err instanceof Error ? err.message : String(err);
  }
}

/**
 * Coverage (view) — the same `sxt status --json` coverage as the menu bar, but as a keyboard-navigable
 * List. This is the hotkey-summoned surface (menu-bar dropdowns can't be opened by hotkey). Read-only
 * for now; it's the place where capture/sync actions will later live (the Helm surface).
 */

function stateTag(k: StatusKey): { value: string; color: Color } {
  const value =
    k.state === "missing" ? "missing" : k.state === "explained" ? "empty" : k.state === "standin" ? "stand-in" : "recorded";
  return { value, color: stateColor(k) };
}

export default function Coverage() {
  const { data, isLoading, revalidate, error } = useExec(SXT, ["status", "--json"], {
    env: { ...process.env, ...SXT_ENV },
  });

  const status = parseStatus(data);
  const keys = status?.keys ?? [];

  return (
    <List isLoading={isLoading} navigationTitle="Tell-Tale — Today's Coverage">
      {error || (!isLoading && !status) ? (
        <List.EmptyView
          icon={{ source: Icon.Warning, tintColor: Color.Red }}
          title="sxt status failed"
          description={error?.message ?? "No data returned."}
        />
      ) : (
        <List.Section
          title={status?.date ? `Coverage — ${status.date}` : "Coverage"}
          subtitle={status ? (status.complete ? "all recorded" : "gaps to fill") : undefined}
        >
          {keys.map((k) => (
            <List.Item
              key={k.key}
              icon={coverageIcon(k)}
              title={`${emoji(k.key)}  ${label(k.key)}`}
              subtitle={coverageSubtitle(k)}
              accessories={[{ tag: stateTag(k) }]}
              actions={
                <ActionPanel>
                  <Action title="Refresh" icon={Icon.ArrowClockwise} onAction={() => revalidate()} />
                  <Action
                    title="Open Health Dashboard"
                    icon={Icon.LineChart}
                    shortcut={{ modifiers: ["cmd"], key: "return" }}
                    onAction={() => open(DASHBOARD_URL)}
                  />
                  <Action
                    title="Update Health Dashboard"
                    icon={Icon.Upload}
                    shortcut={{ modifiers: ["cmd"], key: "u" }}
                    onAction={runDashboardUpdate}
                  />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}
