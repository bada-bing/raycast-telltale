import { Color, Icon, launchCommand, LaunchType, MenuBarExtra, open, showToast, Toast } from "@raycast/api";
import { useExec } from "@raycast/utils";
import { DASHBOARD_URL, parseStatus, SXT, SXT_ENV, updateDashboard } from "./shared";

/**
 * Tell-Tale (menu-bar) — a *signal*, not a readout. Green heartbeat + "OK" when today's capture is
 * complete; red heartbeat + the gap count when it isn't, to nudge you to open the Coverage view
 * (hyper+j) and see what's wrong. The detail lives there, not here — a tell-tale only hints.
 */

function openCoverage() {
  return launchCommand({ name: "coverage", type: LaunchType.UserInitiated });
}

// The one write action — regenerate the Logseq dashboard, kept distinct from Refresh (read-only re-poll).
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

export default function Command() {
  const { data, isLoading, error, revalidate } = useExec(SXT, ["status", "--json"], {
    env: { ...process.env, ...SXT_ENV },
  });

  const status = parseStatus(data);
  const failed = error || (!isLoading && !status);
  const ok = status?.complete ?? false;
  const missing = status ? status.keys.filter((k) => k.state === "missing").length : 0;

  return (
    <MenuBarExtra
      icon={{
        source: Icon.Heartbeat,
        tintColor: failed ? Color.SecondaryText : ok ? Color.Green : Color.Red,
      }}
      title={failed ? undefined : ok ? "OK" : "not ok"}
      isLoading={isLoading}
      tooltip="Tell-Tale — today's capture coverage"
    >
      {failed ? (
        <MenuBarExtra.Item
          title="sxt status failed"
          subtitle={error?.message ?? "no data"}
          icon={{ source: Icon.Warning, tintColor: Color.Red }}
        />
      ) : (
        <MenuBarExtra.Section>
          <MenuBarExtra.Item
            title={ok ? "All recorded" : `${missing} gap${missing === 1 ? "" : "s"} to fill`}
            subtitle="Open Coverage"
            icon={ok ? { source: Icon.CheckCircle, tintColor: Color.Green } : { source: Icon.Warning, tintColor: Color.Red }}
            onAction={openCoverage}
          />
        </MenuBarExtra.Section>
      )}
      <MenuBarExtra.Section>
        <MenuBarExtra.Item title="Refresh" icon={Icon.ArrowClockwise} onAction={() => revalidate()} />
        <MenuBarExtra.Item title="Update Health Dashboard" icon={Icon.Upload} onAction={runDashboardUpdate} />
        <MenuBarExtra.Item title="Open Health Dashboard" icon={Icon.LineChart} onAction={() => open(DASHBOARD_URL)} />
      </MenuBarExtra.Section>
    </MenuBarExtra>
  );
}
