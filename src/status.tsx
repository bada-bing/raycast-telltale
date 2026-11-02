import { Color, Icon, launchCommand, LaunchType, MenuBarExtra, open, showToast, Toast } from "@raycast/api";
import { useExec } from "@raycast/utils";
import { DASHBOARD_URL, parseStatus, SXT, SXT_ENV, updateLogseq } from "./shared";
import { dismissWindow, focusWindow, readWaiting } from "./windows";

/**
 * Tell-Tale (menu-bar) — one slot, two signals, and a fixed order of precedence between them.
 *
 * A tmux window waiting on a decision outranks the day's capture coverage, so the marker becomes a
 * red dot and the word "waiting" while any window wants attention, and returns to the heartbeat when
 * none does. Both signals are *signals*, not read-outs: green heartbeat + "OK" when today's capture
 * is complete, red + "not ok" when it isn't, to nudge you into the Coverage view (hyper+j) where the
 * detail lives. A tell-tale only hints.
 *
 * One slot rather than two on purpose. Two items meant the urgent signal arrived *next to* the
 * all-day one and had to compete with it for the eye; one item that changes identity cannot be
 * misread, and the displaced signal is never more than a dropdown away. The coverage read stays
 * async — the tmux read is synchronous, because it decides what the icon is.
 */

function openCoverage() {
  return launchCommand({ name: "coverage", type: LaunchType.UserInitiated });
}

// The one write action — render both Logseq surfaces (journal `# Parameters` + dashboard), kept
// distinct from Refresh (read-only re-poll).
async function runLogseqUpdate() {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Updating Logseq…" });
  try {
    const summary = await updateLogseq();
    toast.style = Toast.Style.Success;
    toast.title = "Logseq updated";
    toast.message = summary;
  } catch (err) {
    toast.style = Toast.Style.Failure;
    toast.title = "Update failed";
    toast.message = err instanceof Error ? err.message : String(err);
  }
}

export default function Command() {
  const { data, isLoading, error, revalidate } = useExec(SXT, ["status", "--json"], {
    env: { ...process.env, ...SXT_ENV },
  });

  // Synchronous, and read on every run: this decides the icon, so it cannot resolve later.
  // `set_window_state.sh` re-runs this command on every state change, which is what keeps the marker
  // in step with the sessions; the command's interval is only the backstop.
  const attention = readWaiting();

  const status = parseStatus(data);
  const failed = error || (!isLoading && !status);
  const ok = status?.complete ?? false;
  const missing = status ? status.keys.filter((k) => k.state === "missing").length : 0;

  const coverage = failed ? (
    <MenuBarExtra.Item
      title="sxt status failed"
      subtitle={error?.message ?? "no data"}
      icon={{ source: Icon.Warning, tintColor: Color.Red }}
    />
  ) : (
    <MenuBarExtra.Item
      title={ok ? "All recorded" : `${missing} gap${missing === 1 ? "" : "s"} to fill`}
      subtitle="Open Coverage"
      icon={ok ? { source: Icon.CheckCircle, tintColor: Color.Green } : { source: Icon.Warning, tintColor: Color.Red }}
      onAction={openCoverage}
    />
  );

  return (
    <MenuBarExtra
      icon={
        attention.length > 0
          ? { source: Icon.CircleFilled, tintColor: Color.Red }
          : { source: Icon.Heartbeat, tintColor: failed ? Color.SecondaryText : ok ? Color.Green : Color.Red }
      }
      title={attention.length > 0 ? "waiting" : failed ? undefined : ok ? "OK" : "not ok"}
      isLoading={isLoading}
      tooltip={attention.length > 0 ? "Something is waiting for you" : "Tell-Tale — today's capture coverage"}
    >
      {attention.length > 0 && (
        <MenuBarExtra.Section title="Waiting for you">
          {attention.map((w) => (
            <MenuBarExtra.Item
              key={w.target}
              icon={{ source: Icon.CircleFilled, tintColor: Color.Red }}
              title={w.session}
              subtitle={w.name}
              tooltip={`Switch to ${w.target}`}
              onAction={() => focusWindow(w)}
              alternate={
                <MenuBarExtra.Item
                  icon={Icon.Check}
                  title={w.session}
                  subtitle="dismiss"
                  onAction={() => dismissWindow(w)}
                />
              }
            />
          ))}
          <MenuBarExtra.Item
            title="Dismiss All"
            icon={Icon.CheckCircle}
            onAction={async () => {
              await Promise.all(attention.map(dismissWindow));
            }}
          />
        </MenuBarExtra.Section>
      )}
      <MenuBarExtra.Section title={attention.length > 0 ? "Coverage" : undefined}>{coverage}</MenuBarExtra.Section>
      <MenuBarExtra.Section>
        <MenuBarExtra.Item title="Refresh" icon={Icon.ArrowClockwise} onAction={() => revalidate()} />
        <MenuBarExtra.Item title="Update Logseq" icon={Icon.Upload} onAction={runLogseqUpdate} />
        <MenuBarExtra.Item title="Open Health Dashboard" icon={Icon.LineChart} onAction={() => open(DASHBOARD_URL)} />
      </MenuBarExtra.Section>
    </MenuBarExtra>
  );
}
