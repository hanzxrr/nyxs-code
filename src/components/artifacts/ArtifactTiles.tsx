import { useRef, useState } from "react";
import { Ellipsis, Pin } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { BETA_TYPES, type ArtifactKind } from "@/lib/artifacts/types";
import { moveTile, toggleTilePin, useTilePrefs } from "@/lib/artifacts/tilePrefs";
import { ARTIFACT_LOOK, newLabel, typeAbout, typeName } from "./artifactKinds";
import { TileCrayon } from "./crayonArt";
import { CascadeMenu, MenuItem, type MenuAnchor } from "./CascadeMenu";

/** Claude's "Make something new": a tile per kind in the user's order. Hovering one tells what
 *  it makes; a right click makes one or starts with a prompt; its "···" moves it and its pin
 *  puts it in the sidebar. */
export function ArtifactTiles({ onStart, onPrompt }: { onStart: (kind: ArtifactKind) => void; onPrompt: (kind: ArtifactKind) => void }) {
  const t = useTranslations().artifacts;
  const { order, pinned } = useTilePrefs();
  return (
    <section aria-labelledby="artifact-tiles" className="mb-10 flex flex-col gap-3">
      <h2 id="artifact-tiles" className="text-[12px] font-medium text-text-300">
        {t.createSection}
      </h2>
      <ul role="list" className="flex flex-wrap gap-2">
        {order.map((kind, i) => (
          <Tile key={kind} kind={kind} first={i === 0} last={i === order.length - 1} pinned={pinned.includes(kind)} onStart={onStart} onPrompt={onPrompt} />
        ))}
      </ul>
    </section>
  );
}

function Tile({ kind, first, last, pinned, onStart, onPrompt }: { kind: ArtifactKind; first: boolean; last: boolean; pinned: boolean; onStart: (k: ArtifactKind) => void; onPrompt: (k: ArtifactKind) => void }) {
  const t = useTranslations().artifacts;
  const look = ARTIFACT_LOOK[kind];
  const Icon = look.icon;
  const name = typeName(t, kind);
  const [hover, setHover] = useState(false);
  // "···" moves the tile; a right click makes one or starts with a prompt, as in Claude.
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; kind: "more" | "context" } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The description shows after a short rest on the tile, as Claude's (150 ms), and stays while
  // the pointer moves into it.
  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(true), 150);
  };
  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(false), 150);
  };
  const corner = "absolute top-1 flex h-6 w-6 items-center justify-center rounded-[6px] bg-bg-100/90 text-text-300 hover:text-text-100 transition-opacity";
  return (
    <li
      className="group relative"
      onMouseEnter={enter}
      onMouseLeave={leave}
      onContextMenu={(e) => {
        e.preventDefault();
        setHover(false);
        setMenu({ anchor: { point: { x: e.clientX, y: e.clientY } }, kind: "context" });
      }}
    >
      <button type="button" onClick={() => onStart(kind)} className="flex w-[120px] flex-col gap-1.5 text-left transition-transform active:scale-[0.98]">
        <span className={cn("relative flex h-[84px] w-[120px] items-center justify-center overflow-hidden rounded-[8px] transition-transform group-hover:scale-[1.03]", look.tile, look.ink)}>
          <TileCrayon type={kind} />
          <Icon className="relative h-11 w-11" strokeWidth={1.6} />
        </span>
        <span className="truncate px-0.5 text-[13px] font-medium text-text-100">{name}</span>
      </button>
      {BETA_TYPES.has(kind) && !hover && !menu && (
        <span className="pointer-events-none absolute left-1 top-1 rounded-[6px] bg-bg-100 px-1.5 py-px text-[11px] text-text-200">{t.beta}</span>
      )}
      <button
        type="button"
        aria-label={t.moreOptions.replace("{name}", name)}
        aria-expanded={!!menu}
        data-menu-trigger
        onClick={(e) => setMenu(menu ? null : { anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" }, kind: "more" })}
        className={cn(corner, "left-1", menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
      >
        <Ellipsis className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label={pinned ? t.unpinTile : t.pinTile}
        aria-pressed={pinned}
        onClick={() => toggleTilePin(kind)}
        className={cn(corner, "right-1", pinned || menu ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
      >
        <Pin className="h-3.5 w-3.5" fill={pinned ? "currentColor" : "none"} />
      </button>
      {hover && !menu && (
        <div role="tooltip" className="absolute left-0 top-[calc(100%+6px)] z-30 w-max max-w-[288px] rounded-[8px] border border-bg-300 bg-bg-100 p-3 shadow-xl">
          <p className="text-[14px] font-medium text-text-100">{name}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-text-300">{typeAbout(t, kind)}</p>
        </div>
      )}
      {menu?.kind === "more" && (
        <CascadeMenu anchor={menu.anchor} width={200} onClose={() => setMenu(null)}>
          <MenuItem label={t.moveLeft} disabled={first} onSelect={() => moveTile(kind, -1)} />
          <MenuItem label={t.moveRight} disabled={last} onSelect={() => moveTile(kind, 1)} />
        </CascadeMenu>
      )}
      {menu?.kind === "context" && (
        <CascadeMenu anchor={menu.anchor} width={240} onClose={() => setMenu(null)} label={name}>
          <MenuItem label={newLabel(t, kind)} onSelect={() => onStart(kind)} />
          <MenuItem label={t.startWithPrompt} onSelect={() => onPrompt(kind)} />
        </CascadeMenu>
      )}
    </li>
  );
}
