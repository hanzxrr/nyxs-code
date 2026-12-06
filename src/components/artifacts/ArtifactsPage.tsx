import { useEffect, useState } from "react";
import { ArrowLeft, Ellipsis, Folder, LayoutGrid, List, ListFilter, MessageCircle, Plus, Search, X } from "lucide-react";
import { accountKey } from "@/lib/accountScope";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { relativeTime, useMinuteClock } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ensureArtifactsLoaded, renameArtifactFolder, deleteArtifactFolder, useArtifacts } from "@/lib/artifacts/artifactStore";
import { activeFilterCount, countByType, DEFAULT_FILTERS, filterArtifacts, type ArtifactFilters, type ArtifactsTab, type OpenedWithin, type SharingFilter } from "@/lib/artifacts/artifactFilters";
import { ARTIFACT_TYPES, BETA_TYPES, type Artifact, type ArtifactFolder, type ArtifactKind, type ArtifactType } from "@/lib/artifacts/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ARTIFACT_LOOK, kindName, typeName } from "./artifactKinds";
import { ArtifactBadge } from "./ArtifactBadge";
import { ArtifactMenu } from "./ArtifactMenu";
import { ArtifactThumb } from "./ArtifactThumb";
import { ArtifactTiles } from "./ArtifactTiles";
import { CascadeMenu, MenuItem, MenuSeparator, MenuSub, type MenuAnchor } from "./CascadeMenu";
import { NameDialog } from "./NameDialog";
import { useArtifactActions } from "./useArtifactActions";

type Layout = "grid" | "list";
const LAYOUT_KEY = "nyxs.artifacts.layout";
const SORT_KEY = "nyxs.artifacts.sort";

const loadLayout = (): Layout => (localStorage.getItem(accountKey(LAYOUT_KEY)) === "list" ? "list" : "grid");
const loadSort = (): ArtifactFilters["sort"] => (localStorage.getItem(accountKey(SORT_KEY)) === "edited" ? "edited" : "opened");

export interface ArtifactsPageProps {
  /** Opens an artifact beside the chat that made it (or a new one). */
  onOpen: (artifact: Artifact) => void;
  /** A new untitled artifact of a kind beside a new chat (a tile, the New menu). */
  onStartType: (kind: ArtifactKind) => void;
  /** A new chat whose composer holds a draft asking for a kind ("Start with a prompt"). */
  onPromptType: (kind: ArtifactKind) => void;
  onNewChat: () => void;
}

type MenuState = { kind: "artifact"; artifact: Artifact; anchor: MenuAnchor } | { kind: "folder"; folder: ArtifactFolder; anchor: MenuAnchor } | null;

/**
 * The Artifacts page (sidebar "Artefactos"), as Claude's desktop app has it: All · Yours · Shared
 * with you, a search, the Filter menu, grid or list, New; "Make something new" with a tile per
 * kind; then the artifacts as cards (or rows) whose menu pins, renames, duplicates, copies the
 * link, shares, moves or deletes them. Folders the user made sit above them.
 */
export function ArtifactsPage({ onOpen, onStartType, onPromptType, onNewChat }: ArtifactsPageProps) {
  const t = useTranslations().artifacts;
  const { artifacts, folders, loaded } = useArtifacts();
  const now = useMinuteClock();
  const locale = getLanguage();
  const actions = useArtifactActions();
  const [tab, setTab] = useState<ArtifactsTab>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<ArtifactFilters>(() => ({ ...DEFAULT_FILTERS, sort: loadSort() }));
  const [layout, setLayoutState] = useState<Layout>(loadLayout);
  const [menu, setMenu] = useState<MenuState>(null);
  const [toolbarMenu, setToolbarMenu] = useState<{ which: "filter" | "new"; anchor: MenuAnchor } | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<ArtifactFolder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<ArtifactFolder | null>(null);

  useEffect(() => {
    void ensureArtifactsLoaded();
  }, []);

  const setLayout = (l: Layout) => {
    setLayoutState(l);
    localStorage.setItem(accountKey(LAYOUT_KEY), l);
  };
  const changeFilters = (next: ArtifactFilters) => {
    setFilters(next);
    if (next.sort !== filters.sort) localStorage.setItem(accountKey(SORT_KEY), next.sort);
  };

  const folder = folderId ? folders.find((f) => f.id === folderId) ?? null : null;
  const narrowing = !!query.trim() || activeFilterCount(filters) > 0;
  // At the top level the artifacts in a folder live in it; a search or a filter looks in all.
  const pool = folder ? artifacts.filter((a) => a.folderId === folder.id) : narrowing ? artifacts : artifacts.filter((a) => !a.folderId || !folders.some((f) => f.id === a.folderId));
  const shown = filterArtifacts(pool, tab, filters, query, now);
  const showFolders = !folder && !narrowing && tab !== "shared" && folders.length > 0;
  const timeOf = (a: Artifact) => (filters.sort === "edited" ? a.updatedAt : a.openedAt);

  const openArtifactMenu = (artifact: Artifact, anchor: MenuAnchor) => setMenu({ kind: "artifact", artifact, anchor });

  const emptyText = () => {
    if (!loaded) return null;
    if (query.trim()) return t.noMatches.replace("{search}", query.trim());
    if (activeFilterCount(filters) > 0) return t.noFilterMatches;
    if (tab === "shared") return t.emptyShared;
    if (folder) return t.folderEmpty;
    return null;
  };

  const iconButton = "w-8 h-8 rounded-[6px] flex items-center justify-center text-text-200 hover:bg-bg-200 hover:text-text-100";

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar bg-bg-100">
      <div className="w-full max-w-[960px] mx-auto px-8 pt-14 pb-16">
        {folder && (
          <button type="button" onClick={() => setFolderId(null)} className="mb-3 -ml-1 flex items-center gap-1.5 rounded-[6px] px-1 py-0.5 text-[13px] text-text-300 hover:text-text-100">
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.title}
          </button>
        )}
        <h1 className="text-[28px] font-serif text-text-100 mb-4">{folder ? folder.name : t.title}</h1>

        <div className="mb-7 flex items-center gap-6">
          <div role="tablist" className="flex items-center gap-6">
            {(["all", "mine", "shared"] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn("-mb-px border-b-[1.5px] pb-1.5 text-[14px] transition-colors", tab === id ? "border-text-100 text-text-100" : "border-transparent text-text-300 hover:text-text-100")}
              >
                {id === "all" ? t.tabAll : id === "mine" ? t.tabMine : t.tabShared}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-0.5">
            {searchOpen ? (
              <div className="relative mr-1 w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQuery("");
                      setSearchOpen(false);
                    }
                  }}
                  placeholder={t.search}
                  aria-label={t.searchLabel}
                  className="h-8 w-full rounded-[6px] border border-accent bg-bg-100 pl-8 pr-8 text-[13px] text-text-100 outline-none placeholder:text-text-400"
                />
                <button
                  type="button"
                  aria-label={t.close}
                  onClick={() => {
                    setQuery("");
                    setSearchOpen(false);
                  }}
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-[4px] text-text-400 hover:bg-bg-200 hover:text-text-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button type="button" aria-label={t.searchLabel} onClick={() => setSearchOpen(true)} className={iconButton}>
                <Search className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              aria-label={t.filter}
              aria-expanded={toolbarMenu?.which === "filter"}
              data-menu-trigger
              onClick={(e) => setToolbarMenu(toolbarMenu?.which === "filter" ? null : { which: "filter", anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "end" } })}
              className={cn(iconButton, "relative", toolbarMenu?.which === "filter" && "bg-bg-200 text-text-100")}
            >
              <ListFilter className="h-4 w-4" />
              {activeFilterCount(filters) > 0 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
            </button>
            <button type="button" aria-label={layout === "grid" ? t.listView : t.gridView} onClick={() => setLayout(layout === "grid" ? "list" : "grid")} className={iconButton}>
              {layout === "grid" ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label={t.new}
              aria-expanded={toolbarMenu?.which === "new"}
              data-menu-trigger
              onClick={(e) => setToolbarMenu(toolbarMenu?.which === "new" ? null : { which: "new", anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "end" } })}
              className={cn(iconButton, toolbarMenu?.which === "new" && "bg-bg-200 text-text-100")}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {!folder && tab !== "shared" && <ArtifactTiles onStart={onStartType} onPrompt={onPromptType} />}

        {showFolders && (
          <section className="mb-8">
            <h2 className="mb-3 text-[12px] font-medium text-text-300">{t.folders}</h2>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2.5">
              {folders.map((f) => {
                const count = artifacts.filter((a) => a.folderId === f.id).length;
                return (
                  <li key={f.id} className="group relative" onContextMenu={(e) => { e.preventDefault(); setMenu({ kind: "folder", folder: f, anchor: { point: { x: e.clientX, y: e.clientY } } }); }}>
                    <button type="button" onClick={() => setFolderId(f.id)} className="flex w-full items-center gap-3 rounded-[8px] border border-bg-300 px-3 py-2.5 pr-10 text-left hover:bg-bg-200">
                      <Folder className="h-4 w-4 shrink-0 text-text-300" strokeWidth={1.75} />
                      <span className="min-w-0 flex-1 truncate text-[14px] text-text-100">{f.name}</span>
                      <span className="text-[12px] tabular-nums text-text-400">{count}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={t.moreOptions.replace("{name}", f.name)}
                      data-menu-trigger
                      onClick={(e) => setMenu(menu?.kind === "folder" && menu.folder.id === f.id ? null : { kind: "folder", folder: f, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "end" } })}
                      className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-[6px] text-text-300 opacity-0 hover:bg-bg-300 hover:text-text-100 group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Ellipsis className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {loaded && artifacts.length === 0 && tab !== "shared" && !narrowing && !folder ? (
          <EmptyArtifacts onStart={onPromptType} />
        ) : shown.length === 0 ? (
          emptyText() && (
            <div className="mt-10 flex flex-col items-center gap-3 text-center text-[13px] text-text-400">
              <p className="break-words">{emptyText()}</p>
              {activeFilterCount(filters) > 0 && !query.trim() && (
                <button type="button" onClick={() => changeFilters({ ...DEFAULT_FILTERS, sort: filters.sort })} className="h-8 rounded-[6px] border border-bg-300 px-3 text-[13px] text-text-100 hover:bg-bg-200">
                  {t.clearFilters}
                </button>
              )}
            </div>
          )
        ) : layout === "grid" ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(15rem,30%)),1fr))] gap-6">
            {shown.map((a) => (
              <li
                key={a.id}
                className="group relative"
                onContextMenu={(e) => {
                  e.preventDefault();
                  openArtifactMenu(a, { point: { x: e.clientX, y: e.clientY } });
                }}
              >
                <button type="button" onClick={() => onOpen(a)} className="flex w-full flex-col overflow-hidden rounded-[8px] border border-bg-300 bg-bg-100 text-left transition-transform active:scale-[0.98] hover:border-text-500/40">
                  <ArtifactThumb artifact={a} className="aspect-[2/1] w-full" />
                  <span className="flex min-h-[60px] flex-col justify-center border-t border-bg-300 px-3 py-2.5">
                    <span className="truncate text-[14px] leading-5 text-text-100">{a.name}</span>
                    <span className="truncate text-[12px] text-text-400">
                      {kindName(t, a.type)} · {relativeTime(timeOf(a), locale, now)}
                    </span>
                  </span>
                </button>
                <MoreButton artifact={a} open={menu?.kind === "artifact" && menu.artifact.id === a.id} onOpen={openArtifactMenu} onClose={() => setMenu(null)} className="right-3 top-3 bg-bg-100 border border-bg-300" />
              </li>
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col">
            {shown.map((a) => {
              const open = menu?.kind === "artifact" && menu.artifact.id === a.id;
              return (
                <li
                  key={a.id}
                  className="group relative"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openArtifactMenu(a, { point: { x: e.clientX, y: e.clientY } });
                  }}
                >
                  <button type="button" onClick={() => onOpen(a)} className={cn("flex w-full items-center gap-3 rounded-[8px] px-2 py-2 pr-24 text-left transition-colors hover:bg-bg-200", open && "bg-bg-200")}>
                    <ArtifactBadge type={a.type} size={28} />
                    <span className="min-w-0 flex-1 truncate text-[14px] text-text-100">{a.name}</span>
                    <span className="hidden shrink-0 text-[12px] tabular-nums text-text-400 sm:block">
                      {(filters.sort === "edited" ? t.editedAgo : t.openedAgo).replace("{time}", relativeTime(timeOf(a), locale, now))}
                    </span>
                  </button>
                  <MoreButton artifact={a} open={open} onOpen={openArtifactMenu} onClose={() => setMenu(null)} className="right-2 top-1/2 -translate-y-1/2" />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {menu?.kind === "artifact" && <ArtifactMenu artifact={artifacts.find((a) => a.id === menu.artifact.id) ?? menu.artifact} anchor={menu.anchor} actions={actions} onClose={() => setMenu(null)} />}
      {menu?.kind === "folder" && (
        <CascadeMenu anchor={menu.anchor} width={200} onClose={() => setMenu(null)}>
          <MenuItem label={t.renameFolder} onSelect={() => setRenamingFolder(menu.folder)} />
          <MenuSeparator />
          <MenuItem label={t.deleteFolder} danger onSelect={() => setDeletingFolder(menu.folder)} />
        </CascadeMenu>
      )}
      {toolbarMenu?.which === "filter" && (
        <FilterMenu anchor={toolbarMenu.anchor} artifacts={artifacts} value={filters} onChange={changeFilters} onClose={() => setToolbarMenu(null)} />
      )}
      {toolbarMenu?.which === "new" && (
        <CascadeMenu anchor={toolbarMenu.anchor} width={220} onClose={() => setToolbarMenu(null)} label={t.new}>
          <MenuItem icon={MessageCircle} label={t.newChat} onSelect={onNewChat} />
          <MenuItem icon={Folder} label={t.newFolder} onSelect={() => actions.newFolder()} />
          <MenuSeparator />
          {ARTIFACT_TYPES.map((kind) => (
            <NewTypeItem key={kind} kind={kind} onStart={onStartType} />
          ))}
        </CascadeMenu>
      )}
      {renamingFolder && (
        <NameDialog
          title={t.renameFolder}
          label={t.folderNameLabel}
          initial={renamingFolder.name}
          confirmLabel={t.save}
          cancelLabel={t.cancel}
          onSubmit={(name) => {
            if (name.trim()) void renameArtifactFolder(renamingFolder.id, name);
            setRenamingFolder(null);
          }}
          onCancel={() => setRenamingFolder(null)}
        />
      )}
      {deletingFolder && (
        <ConfirmDialog
          title={t.deleteFolderTitle}
          message={t.deleteFolderBody.replace("{name}", deletingFolder.name)}
          confirmLabel={t.deleteFolder}
          cancelLabel={t.cancel}
          danger
          onConfirm={() => {
            if (folderId === deletingFolder.id) setFolderId(null);
            void deleteArtifactFolder(deletingFolder.id);
            setDeletingFolder(null);
          }}
          onCancel={() => setDeletingFolder(null)}
        />
      )}
      {actions.element}
    </div>
  );
}

/** A card's or row's "···": shows on hover, and stays while its menu is open. */
function MoreButton({ artifact, open, onOpen, onClose, className }: { artifact: Artifact; open: boolean; onOpen: (a: Artifact, anchor: MenuAnchor) => void; onClose: () => void; className?: string }) {
  const t = useTranslations().artifacts;
  return (
    <button
      type="button"
      aria-label={t.moreOptions.replace("{name}", artifact.name)}
      aria-expanded={open}
      data-menu-trigger
      onClick={(e) => (open ? onClose() : onOpen(artifact, { rect: e.currentTarget.getBoundingClientRect(), align: "end" }))}
      className={cn(
        "absolute flex h-7 w-7 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100 transition-opacity",
        open ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        className,
      )}
    >
      <Ellipsis className="h-4 w-4" />
    </button>
  );
}

function NewTypeItem({ kind, onStart }: { kind: ArtifactKind; onStart: (k: ArtifactKind) => void }) {
  const t = useTranslations().artifacts;
  const look = ARTIFACT_LOOK[kind];
  return (
    <MenuItem
      icon={look.icon}
      iconClass={look.ink}
      label={
        <span className="flex items-center gap-2">
          {typeName(t, kind)}
          {BETA_TYPES.has(kind) && <span className="rounded-[6px] bg-bg-200 px-1.5 text-[11px] text-text-300">{t.beta}</span>}
        </span>
      }
      onSelect={() => onStart(kind)}
    />
  );
}

/** Claude's Filter menu: Sort by, then Owner, Type, Date opened and Sharing, then Pinned. */
function FilterMenu({ anchor, artifacts, value, onChange, onClose }: { anchor: MenuAnchor; artifacts: Artifact[]; value: ArtifactFilters; onChange: (f: ArtifactFilters) => void; onClose: () => void }) {
  const t = useTranslations().artifacts;
  const counts = countByType(artifacts);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const openedLabel: Record<OpenedWithin, string> = { any: t.anyTime, today: t.today, yesterday: t.yesterday, "7d": t.last7, "30d": t.last30 };
  const sharingLabel: Record<SharingFilter, string> = { any: t.any, onlyYou: t.onlyYou, shared: t.shared };
  const types: ArtifactType[] = [...ARTIFACT_TYPES, "other"];
  const typesValue = value.types.length === 0 ? t.any : value.types.length === 1 ? kindName(t, value.types[0]) : String(value.types.length);
  const ownersValue = value.owners.length === 0 ? t.any : value.owners.map((o) => (o === "you" ? t.ownerYou : t.ownerOthers)).join(", ");
  return (
    <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={t.filter}>
      <MenuSub id="sort" label={t.sortBy} value={value.sort === "edited" ? t.sortEdited : t.sortOpened} width={220}>
        <MenuItem label={t.sortOpened} checked={value.sort === "opened"} onSelect={() => onChange({ ...value, sort: "opened" })} />
        <MenuItem label={t.sortEdited} checked={value.sort === "edited"} onSelect={() => onChange({ ...value, sort: "edited" })} />
      </MenuSub>
      <MenuSeparator />
      <MenuSub id="owner" label={t.owner} value={ownersValue} changed={value.owners.length > 0} width={190}>
        <MenuItem check="box" keepOpen label={t.ownerYou} checked={value.owners.includes("you")} onSelect={() => onChange({ ...value, owners: toggle(value.owners, "you") })} />
        <MenuItem check="box" keepOpen label={t.ownerOthers} checked={value.owners.includes("others")} onSelect={() => onChange({ ...value, owners: toggle(value.owners, "others") })} />
      </MenuSub>
      <MenuSub id="type" label={t.type} value={typesValue} changed={value.types.length > 0} width={230}>
        {types.map((k) => (
          <div key={k}>
            {k === "other" && <MenuSeparator />}
            <MenuItem check="box" keepOpen label={k === "other" ? t.typeOther : k === "design" ? t.kindDesign : typeName(t, k)} hint={counts[k]} checked={value.types.includes(k)} onSelect={() => onChange({ ...value, types: toggle(value.types, k) })} />
          </div>
        ))}
      </MenuSub>
      <MenuSub id="opened" label={t.openedDate} value={openedLabel[value.opened]} changed={value.opened !== "any"} width={210}>
        {(["any", "today", "yesterday", "7d", "30d"] as const).map((o) => (
          <MenuItem key={o} label={openedLabel[o]} checked={value.opened === o} onSelect={() => onChange({ ...value, opened: o })} />
        ))}
      </MenuSub>
      <MenuSub id="sharing" label={t.sharing} value={sharingLabel[value.sharing]} changed={value.sharing !== "any"} width={190}>
        {(["any", "onlyYou", "shared"] as const).map((o) => (
          <MenuItem key={o} label={sharingLabel[o]} checked={value.sharing === o} onSelect={() => onChange({ ...value, sharing: o })} />
        ))}
      </MenuSub>
      <MenuSeparator />
      <MenuItem check="box" keepOpen label={t.pinned} checked={value.pinned} onSelect={() => onChange({ ...value, pinned: !value.pinned })} />
      {activeFilterCount(value) > 0 && (
        <>
          <MenuSeparator />
          <MenuItem label={t.clearFilters} onSelect={() => onChange({ ...DEFAULT_FILTERS, sort: value.sort })} />
        </>
      )}
    </CascadeMenu>
  );
}

/** Before the first artifact: Claude's line, under the tiles that make one. */
function EmptyArtifacts({ onStart }: { onStart: (k: ArtifactKind) => void }) {
  const t = useTranslations().artifacts;
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-[14px] text-text-300">
      <ArtifactBadge type="design" size={36} className="opacity-80" />
      <p className="max-w-xs font-medium text-text-100">{t.emptyTitle}</p>
      <p className="max-w-xs text-[13px] text-text-400">{t.emptyBody}</p>
      <button type="button" onClick={() => onStart("document")} className="mt-1 h-8 rounded-[6px] border border-bg-300 px-3 text-[13px] text-text-100 hover:bg-bg-200">
        {t.startWithPrompt}
      </button>
    </div>
  );
}
