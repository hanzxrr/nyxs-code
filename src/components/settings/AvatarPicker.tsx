import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n";
import { PIXEL_AVATARS, lensAt, pixelAvatarUrl, type PixelAvatar } from "@/lib/pixelAvatars";
import { PaneIcon } from "./settingsNavIcons";

const COLS = 12;
const SX = 60; // horizontal step between avatars
const SY = 50; // vertical step between rows (odd rows shift half a step)
const W = 472;
const H = 256;
const SIZE = 54;

interface Cell { avatar: PixelAvatar; row: number; col: number; x: number; y: number }

const ROWS = Math.ceil(PIXEL_AVATARS.length / COLS);
const CELLS: Cell[] = PIXEL_AVATARS.map((avatar, i) => {
  const row = Math.floor(i / COLS);
  const col = i % COLS;
  return { avatar, row, col, x: (col - (COLS - 1) / 2 + (row % 2 ? 0.5 : 0)) * SX, y: (row - (ROWS - 1) / 2) * SY };
});
const MAX_X = Math.max(...CELLS.map((c) => Math.abs(c.x)));
const MAX_Y = Math.max(...CELLS.map((c) => Math.abs(c.y)));
// How far the lens can move: never so far that a side of it runs out of avatars.
const PAN_X = Math.max(0, MAX_X - W * 0.36);
const PAN_Y = Math.max(0, MAX_Y - H * 0.4);
/** The avatar nearest the grid's middle, where the lens starts with nothing chosen. */
const MIDDLE = CELLS.reduce((best, c, i) => (Math.hypot(c.x, c.y) < Math.hypot(CELLS[best].x, CELLS[best].y) ? i : best), 0);

const clamp = (v: number, m: number) => Math.min(m, Math.max(-m, v));

/** The pan that brings avatar `i` to the middle, as near as the lens's bounds allow. */
function panTo(i: number): { x: number; y: number } {
  return { x: clamp(-CELLS[i].x, PAN_X), y: clamp(-CELLS[i].y, PAN_Y) };
}

/** Any avatar but the one at `except`. */
function randomCell(except: number): number {
  const i = Math.floor(Math.random() * (CELLS.length - 1));
  return except >= 0 && i >= except ? i + 1 : i;
}

/** Settings › Account › Choose an avatar: every avatar on a lens the user can drag around; a
 *  click picks one and brings it to the middle. Save stays off until the choice changes. */
export function AvatarPicker({ open, current, onClose, onSave }: { open: boolean; current?: string; onClose: () => void; onSave: (id: string) => void }) {
  const tr = useTranslations();
  const t = tr.settings.avatarPicker;
  const found = CELLS.findIndex((c) => c.avatar.id === current);
  const startIndex = found >= 0 ? found : MIDDLE;
  const [picked, setPicked] = useState<string | undefined>(current && CELLS.some((c) => c.avatar.id === current) ? current : undefined);
  const [pan, setPan] = useState(() => panTo(startIndex));
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const items = useRef<(HTMLSpanElement | null)[]>([]);
  // The click that ends a drag must not pick the avatar under the pointer.
  const draggedRecently = useRef(false);

  const centerOn = (i: number) => setPan(panTo(i));
  const pick = (i: number, focus = false) => {
    setPicked(CELLS[i].avatar.id);
    centerOn(i);
    if (focus) items.current[i]?.focus({ preventScroll: true });
  };

  const nearest = (p: { x: number; y: number }) => {
    let best = 0;
    let bestD = Infinity;
    CELLS.forEach((c, i) => {
      const d = Math.hypot(c.x + p.x, c.y + p.y);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
    draggedRecently.current = false;
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      draggedRecently.current = true;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setPan({ x: clamp(d.px + dx, PAN_X), y: clamp(d.py + dy, PAN_Y) });
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    setDragging(false);
    // Rest with an avatar in the middle.
    setPan((p) => panTo(nearest(p)));
  };

  const pickedIndex = CELLS.findIndex((c) => c.avatar.id === picked);
  const focusIndex = pickedIndex >= 0 ? pickedIndex : nearest(pan);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = CELLS[focusIndex];
    let next = -1;
    if (e.key === "ArrowLeft" && from.col > 0) next = focusIndex - 1;
    else if (e.key === "ArrowRight" && from.col < COLS - 1 && focusIndex + 1 < CELLS.length) next = focusIndex + 1;
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const row = from.row + (e.key === "ArrowUp" ? -1 : 1);
      const inRow = CELLS.map((c, i) => [c, i] as const).filter(([c]) => c.row === row);
      if (inRow.length) next = inRow.reduce((a, b) => (Math.abs(b[0].x - from.x) < Math.abs(a[0].x - from.x) ? b : a))[1];
    }
    if (next < 0) return;
    e.preventDefault();
    pick(next, true);
  };

  const shuffle = () => pick(randomCell(pickedIndex));

  const labelOf = useMemo(() => (a: PixelAvatar) => t.label.replace("{creature}", t.creatures[a.creature]).replace("{hue}", t.hues[a.hue] ?? String(a.hue)), [t]);

  return (
    <Dialog open={open} onClose={onClose} stacked className="max-w-[520px]" describedBy="avatar-picker-desc">
      <div className="px-6 pt-6">
        <DialogTitle className="text-[20px] leading-7 font-[580]">{t.choose}</DialogTitle>
        <p id="avatar-picker-desc" className="mt-1 text-[14px] leading-5 text-text-300">{t.desc}</p>
      </div>
      <div
        role="radiogroup"
        aria-label={t.choose}
        className={`relative mx-6 my-5 overflow-hidden touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        style={{ width: W, height: H }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {CELLS.map((c, i) => {
          const l = lensAt(c.x + pan.x, c.y + pan.y, W, H);
          const selected = c.avatar.id === picked;
          return (
            <span
              key={c.avatar.id}
              ref={(el) => { items.current[i] = el; }}
              role="radio"
              aria-checked={selected}
              aria-label={labelOf(c.avatar)}
              tabIndex={i === focusIndex ? 0 : -1}
              onClick={() => { if (!draggedRecently.current) pick(i); }}
              className="absolute left-0 top-0 flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
              style={{
                transform: `translate3d(${W / 2 + l.x - SIZE / 2}px, ${H / 2 + l.y - SIZE / 2}px, 0) scale(${l.scale})`,
                opacity: l.opacity,
                pointerEvents: l.opacity < 0.3 ? "none" : undefined,
                transition: dragging ? "none" : "transform 260ms var(--ease-silk), opacity 260ms var(--ease-silk)",
              }}
            >
              <img src={pixelAvatarUrl(c.avatar)} width={SIZE} height={SIZE} alt="" draggable={false} className="rounded-full" />
              {selected && <span className="pointer-events-none absolute -inset-[5.5px] rounded-full border-[2.5px] border-text-100" />}
            </span>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 px-6 pb-6">
        <Button variant="ghost" onClick={shuffle} className="h-[27px] px-[9px] text-[14px] font-[450] text-text-100">
          <PaneIcon name="shuffle" className="size-4" />
          {t.shuffle}
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onClose} className="h-[27px] px-[9px] text-[14px] font-[450] text-text-100 bg-text-100/[0.05] hover:bg-text-100/10">
            {tr.modals.cancel}
          </Button>
          <Button variant="primary" disabled={!picked || picked === current} onClick={() => picked && onSave(picked)} className="h-[27px] px-[9px] text-[14px] font-[450]">
            {t.save}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
