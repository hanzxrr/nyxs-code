import type { ViewId } from "@/components/ViewsPanel";
import { useTranslations } from "@/lib/i18n";
import { chordLabel, useBindings } from "@/lib/keyBindings";
import { useRoomUnseen } from "@/lib/room/roomSeen";
import { cn } from "@/lib/utils";
import { VIEW_ICONS, viewGroups, viewLabel, type ViewItem } from "./viewItems";

interface ViewListProps {
  started: boolean;
  onOpen: (view: ViewId) => void;
  /** The pointer or focus is on a view: a slow one can start loading before the click. */
  onPrepare?: (view: ViewId) => void;
}

function ViewRow({ item, menu, onOpen, onPrepare }: { item: ViewItem; menu?: boolean } & Omit<ViewListProps, "started">) {
  const t = useTranslations();
  const keys = useBindings();
  const unseen = useRoomUnseen() && item.id === "room";
  const chord = item.shortcut && keys[item.shortcut];
  const Icon = VIEW_ICONS[item.id];
  return (
    <button
      type="button"
      role={menu ? "menuitem" : undefined}
      aria-keyshortcuts={chord || undefined}
      onClick={() => onOpen(item.id)}
      onMouseEnter={() => onPrepare?.(item.id)}
      onFocus={() => onPrepare?.(item.id)}
      className={cn(
        "flex w-full items-center whitespace-nowrap rounded-[6px] text-left text-text-100 outline-none transition-colors hover:bg-bg-200 focus-visible:bg-bg-200",
        menu ? "gap-2.5 px-2 py-1 text-[13px]" : "h-9 gap-2.5 px-2.5 text-[14px]",
      )}
    >
      <Icon className={cn("shrink-0", menu ? "h-4 w-4" : "h-[18px] w-[18px]")} />
      <span className="min-w-0 flex-1 truncate">{viewLabel(t, item.id)}</span>
      {unseen && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
      {chord && <span aria-hidden className="shrink-0 pl-4 text-[12px] text-text-400">{chordLabel(chord)}</span>}
    </button>
  );
}

/** The panel with nothing open: every view, to open one. */
export function PanelLauncher({ started, ...rest }: ViewListProps) {
  return (
    <div className="flex h-full overflow-y-auto custom-scrollbar px-4 py-6">
      <div className="m-auto flex w-full max-w-[280px] flex-col gap-1">
        {viewGroups(started).flat().map((item) => <ViewRow key={item.id} item={item} {...rest} />)}
      </div>
    </div>
  );
}

/** The same views as the items of the "+" menu. */
export function ViewMenuItems({ started, ...rest }: ViewListProps) {
  return (
    <>
      {viewGroups(started).map((group, i) => (
        <div key={group[0].id}>
          {i > 0 && <div className="mx-2 my-1 h-px bg-bg-300" />}
          {group.map((item) => <ViewRow key={item.id} item={item} menu {...rest} />)}
        </div>
      ))}
    </>
  );
}
