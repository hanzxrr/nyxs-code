import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { localizedError, useTranslations } from "@/lib/i18n";
import { openSection } from "@/lib/sections";
import {
  describeSource, ensureDefaultMarketplaces, isBuiltinMarketplace, listMarketplaces, refreshAllMarketplaces,
  removeMarketplace, setAutoUpdate, type KnownMarketplace,
} from "@/lib/plugins";
import { ArrowRight, Ellipsis, ListFilter, Search } from "@/components/artifacts/design/claudeIcons";
import { ChevronRight } from "@/components/artifacts/design/claudeIconsBasic";
import { YourConnector, YourPlugin, YourWhatsApp } from "@/components/customize/PluginsHome";
import { useConnectors } from "@/components/customize/useConnectors";
import { usePluginsData, notifyPluginsChanged, type PluginItem } from "@/components/customize/usePluginsData";
import { useWhatsAppConnector, WHATSAPP_CONNECTOR } from "@/components/customize/useWhatsAppConnector";
import { catalogEntryFor } from "@/components/customize/connectorData";
import { Dropdown, MenuItem } from "@/components/customize/ui";
import type { Scope } from "@/components/customize/PluginsHome";
import { fold } from "@/components/settings/settingsNav";
import {
  PaneBadge, PaneGroup, PaneRow, PaneSegmented, SettingsToggle, paneFieldClass, paneIconButtonClass,
} from "@/components/settings/settingsControls";

type MarketplaceRow = KnownMarketplace & { fromSettings?: boolean; builtin?: boolean };
type Row = { key: string; name: string; description: string; mine: boolean; on: boolean; node: ReactNode };

/** How many of the built-in skills "Included" names before "and N more". */
const INCLUDED_NAMED = 3;

/** Settings › Plugins: the user's own connectors, skills and plugins, active ones first, Nyxs'
 *  built-in skills folded under "Included", a filter by name and kind, and the way to the Plugins
 *  page to add more; then the marketplaces plugins come from. */
export function PluginsPanel({ workspace = null }: { workspace?: string | null }) {
  const tr = useTranslations();
  const t = tr.settings.pluginsPane;
  const tc = tr.customizePage;
  const connectors = useConnectors();
  const plugins = usePluginsData(workspace);
  const wa = useWhatsAppConnector();
  const [scope, setScope] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [includedOpen, setIncludedOpen] = useState(false);
  // A row's page lives on the Plugins page: opening one goes there.
  const openPlugins = () => openSection("customize");

  const withConnectors = scope !== "skills";
  const withPlugins = scope !== "connectors";
  const rows: Row[] = [
    ...(withConnectors && wa.enabled
      ? [{ key: "builtin:whatsapp", name: WHATSAPP_CONNECTOR.name, description: tr.whatsapp.shortDesc, mine: false, on: true, node: <YourWhatsApp key="builtin:whatsapp" wa={wa} onOpen={openPlugins} /> }]
      : []),
    ...(withConnectors
      ? connectors.servers.map((s) => ({
          key: `s:${s.id}`,
          name: s.name,
          description: catalogEntryFor(s)?.description ?? "",
          // A connector the catalog doesn't know is one the user set up.
          mine: !catalogEntryFor(s),
          on: s.enabled,
          node: <YourConnector key={`s:${s.id}`} server={s} connectors={connectors} onOpen={openPlugins} />,
        }))
      : []),
    ...(withConnectors
      ? connectors.configServers.map((s) => ({
          key: `cs:${s.id}`,
          name: s.name,
          description: "",
          mine: s.source !== "plugin",
          on: true,
          node: <YourConnector key={`cs:${s.id}`} server={s} connectors={connectors} readOnly onOpen={openPlugins} />,
        }))
      : []),
    ...(withPlugins
      ? (plugins.items ?? []).map((it: PluginItem) => ({
          key: it.key,
          name: it.name,
          description: it.description,
          mine: it.kind === "skill" && (it.group === "user" || it.group === "project"),
          on: it.enabled,
          node: <YourPlugin key={it.key} item={it} onError={plugins.setError} onOpen={openPlugins} />,
        }))
      : []),
  ];
  const q = fold(query.trim());
  const shown = rows.filter((r) => (!onlyMine || r.mine) && (!q || fold(r.name).includes(q) || fold(r.description).includes(q)));
  // Nyxs' own skills come with the app: named in one line, opened on demand.
  const isIncluded = (r: Row) => r.key.startsWith("skill:") && !r.mine;
  const included = shown.filter(isIncluded);
  const active = shown.filter((r) => r.on && !isIncluded(r));
  const inactive = shown.filter((r) => !r.on && !isIncluded(r));
  const includedNames = included.slice(0, INCLUDED_NAMED).map((r) => r.name).join(", ");
  const includedLine = included.length > INCLUDED_NAMED
    ? t.included.replace("{names}", includedNames).replace("{count}", String(included.length - INCLUDED_NAMED))
    : t.includedAll.replace("{names}", includedNames);
  const loading = plugins.items === null;

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{tr.settings.pluginsNav}</h2>
      <div className="mb-6 flex items-center gap-2">
        <label className={`${paneFieldClass} flex min-w-0 flex-1 items-center gap-1.5`}>
          <Search className="size-3.5 shrink-0 text-text-400" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.filterPlaceholder}
            aria-label={t.filterPlaceholder}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-400"
          />
        </label>
        <PaneSegmented<Scope>
          ariaLabel={tc.yourPlugins}
          value={scope}
          onChange={setScope}
          options={[
            { id: "all", label: tc.filterAll },
            { id: "connectors", label: tc.connectors },
            { id: "skills", label: tc.tabSkills },
          ]}
        />
        <Dropdown
          className="min-w-[200px]"
          trigger={(open, toggle) => (
            <button type="button" onClick={toggle} aria-label={t.filter} aria-expanded={open} className={`${paneIconButtonClass} ${onlyMine || open ? "bg-text-100/[0.07]" : ""}`}>
              <ListFilter className="size-4 text-text-300" />
            </button>
          )}
        >
          {(close) => <MenuItem label={t.createdByYou} checked={onlyMine} onClick={() => { setOnlyMine((v) => !v); close(); }} />}
        </Dropdown>
      </div>

      {plugins.error && <p className="mb-4 text-[13px] text-red-400 break-words">{plugins.error}</p>}
      {connectors.error && <p className="mb-4 text-[13px] text-red-400 break-words">{connectors.error}</p>}

      {loading ? (
        <p className="mb-6 inline-flex items-center gap-1.5 text-[14px] text-text-300">
          <Loader2 className="size-3.5 animate-spin" /> {tc.loading}
        </p>
      ) : (
        <>
          {active.length > 0 && <PaneGroup title={t.active}>{active.map((r) => r.node)}</PaneGroup>}
          {inactive.length > 0 && <PaneGroup title={t.inactive}>{inactive.map((r) => r.node)}</PaneGroup>}
          {included.length > 0 && (
            <div className="mb-3">
              <button
                type="button"
                aria-expanded={includedOpen}
                onClick={() => setIncludedOpen((v) => !v)}
                className="flex w-full items-center gap-1.5 py-1 text-left text-[13px] leading-5 text-text-300 hover:text-text-100"
              >
                <ChevronRight className={`size-3.5 shrink-0 transition-transform ${includedOpen ? "rotate-90" : ""}`} />
                <span className="truncate">{includedLine}</span>
              </button>
              {includedOpen && <div className="pl-5">{included.map((r) => r.node)}</div>}
            </div>
          )}
          {shown.length === 0 && <p className="mb-3 text-[14px] leading-5 text-text-300">{rows.length ? t.noMatch : t.empty}</p>}
        </>
      )}
      <button type="button" onClick={openPlugins} className="mb-8 inline-flex items-center gap-1 text-[14px] leading-5 text-accent underline underline-offset-2 hover:no-underline">
        {t.browseMore}
        <ArrowRight className="size-3.5" />
      </button>

      <Marketplaces />
    </div>
  );
}

/** The marketplaces plugins come from: each one's source, whether it updates by itself, and
 *  removing the ones the user added. */
function Marketplaces() {
  const tr = useTranslations();
  const t = tr.settings.pluginsPane;
  const tp = tr.pluginsPanel;
  const [rows, setRows] = useState<MarketplaceRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      await ensureDefaultMarketplaces();
      setRows(await listMarketplaces());
      setError(null);
    } catch (e) {
      setError(localizedError(e));
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  const refreshAll = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const { failed } = await refreshAllMarketplaces();
      if (failed.length) setError(failed.map((f) => f.name).join(", "));
      notifyPluginsChanged();
      await reload();
    } catch (e) {
      setError(localizedError(e));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <PaneGroup
      title={t.marketplaces}
      action={
        <button type="button" onClick={() => void refreshAll()} disabled={refreshing} className="inline-flex items-center gap-1.5 text-[13px] leading-5 text-accent hover:underline underline-offset-2 disabled:opacity-50">
          {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {tp.refresh}
        </button>
      }
    >
      <p className="py-3 text-[14px] leading-5 text-text-300">{t.marketplacesDesc}</p>
      {error && <p className="py-3 text-[13px] text-red-400 break-words">{error}</p>}
      {rows.length === 0 && !error && <p className="py-3 text-[14px] leading-5 text-text-300">{tp.noMarketplaces}</p>}
      {rows.map((m) => {
        const builtin = m.builtin ?? isBuiltinMarketplace(m.name);
        const fixed = builtin || !!m.fromSettings;
        const source = m.source ? describeSource(m.source) : "";
        return (
          <PaneRow
            key={m.name}
            label={<>{m.name}{builtin && <PaneBadge>{t.builtIn}</PaneBadge>}{m.fromSettings && <PaneBadge>settings.json</PaneBadge>}</>}
            desc={source ? <span className="block truncate font-mono text-[13px]">{source}</span> : undefined}
          >
            <SettingsToggle
              checked={m.autoUpdate}
              disabled={fixed}
              label={`${t.autoUpdate}: ${m.name}`}
              onChange={async (v) => {
                await setAutoUpdate(m.name, v);
                await reload();
              }}
            />
            {!fixed && (
              <Dropdown
                className="min-w-[180px]"
                trigger={(open, toggle) => (
                  <button type="button" onClick={toggle} aria-label={tp.removeMarketplace} aria-expanded={open} className={paneIconButtonClass}>
                    <Ellipsis className="size-4 text-text-300" />
                  </button>
                )}
              >
                {(close) => (
                  <MenuItem
                    danger
                    label={tp.removeMarketplace}
                    onClick={async () => {
                      close();
                      await removeMarketplace(m.name);
                      notifyPluginsChanged();
                      await reload();
                    }}
                  />
                )}
              </Dropdown>
            )}
          </PaneRow>
        );
      })}
    </PaneGroup>
  );
}

export default PluginsPanel;
