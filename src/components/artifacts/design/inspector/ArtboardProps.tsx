import { useEffect, useState, type CSSProperties } from "react";
import { Ellipsis, Eye, EyeOff, X } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import { ask } from "@/lib/artifacts/design/boardBridge";
import { cleanGuide, defaultGuide, effectiveGuide, guideCount, GUIDE_COLOR } from "@/lib/artifacts/design/guides";
import { MAX_GUIDES, radiusCorners, type ArtboardItem, type Guide } from "@/lib/artifacts/design/model";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../../CascadeMenu";
import { frameFor } from "@/lib/artifacts/design/frames";
import { ColorField, CornersField, NumInput, Row, Section, Segmented, Toggle } from "./fields";
import { FillRows } from "./ElementProps";

/** An artboard's properties: its size (Fit to content), print mode and paper, its
 *  background and corners, and its layout guides. Nyxs adds whether it plays as a prototype. */
export function ArtboardProps({ board, onPatch, t }: { board: ArtboardItem; onPatch: (p: Partial<ArtboardItem>) => void; t: Record<string, string> }) {
  // The page's background as computed (its color, gradient or picture).
  const [body, setBody] = useState<Record<string, string> | null>(null);
  const [heightMenu, setHeightMenu] = useState<MenuAnchor | null>(null);
  const frame = frameFor(board.id);
  useEffect(() => {
    let alive = true;
    void ask<{ background: string; backgroundImage: string; backgroundSize: string }>(frame, "bodyInfo").then((r) => {
      if (alive && r) setBody({ backgroundColor: r.background === "rgba(0, 0, 0, 0)" ? "#ffffff" : r.background, backgroundImage: r.backgroundImage ?? "none", backgroundSize: r.backgroundSize ?? "auto" });
    });
    return () => {
      alive = false;
    };
  }, [frame, board.id]);
  // Why the size can't change here: a loose piece is sized by its content.
  const sizeWhy = board.frameless ? t.sizedByContent : board.locked ? t.lockedUnlockFirst : undefined;
  return (
    // An artboard's labels are wider (88 px): its rows name longer things.
    <div data-testid="dc-artboard-settings" style={{ "--pp-label-w": "88px" } as CSSProperties}>
      <Section title={t.artboard}>
        <Row label={t.width} title={sizeWhy}>
          <NumInput label={t.artboardWidth} value={board.w} min={120} max={8000} unit="px" disabled={board.locked || board.frameless} onChange={(v) => onPatch({ w: Math.round(v) })} />
        </Row>
        <Row label={t.height} title={sizeWhy}>
          <NumInput label={t.artboardHeight} value={board.h} min={120} max={8000} unit="px" disabled={board.locked || board.frameless} onChange={(v) => onPatch({ h: Math.round(v) })} />
          <button
            type="button"
            data-menu-trigger
            aria-label={t.heightActions}
            onClick={(e) => setHeightMenu(heightMenu ? null : { rect: e.currentTarget.getBoundingClientRect(), align: "end" })}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100"
          >
            <Ellipsis className="h-3.5 w-3.5" />
          </button>
        </Row>
        <Row label={t.printMode} title={board.print === "flow" ? t.flowAbout : t.fixedAbout}>
          <Segmented
            label={t.printMode}
            value={board.print === "flow" ? "flow" : "fixed"}
            options={[
              { value: "flow", label: t.flow },
              { value: "fixed", label: t.fixed },
            ]}
            onChange={(v) => onPatch({ print: v })}
          />
        </Row>
        {/* Not set: neither is marked, and each artboard takes its own (its shape, or the locale). */}
        <Row label={t.paper} title={board.print !== "flow" ? t.paperAbout : board.paper ? undefined : t.paperNotSet}>
          <Segmented
            label={t.paper}
            value={board.paper ?? null}
            disabled={board.print !== "flow"}
            options={[
              { value: "letter", label: t.letter },
              { value: "a4", label: "A4" },
            ]}
            onChange={(v) => onPatch({ paper: v })}
          />
        </Row>
        <Row label={t.prototype} title={t.prototypeAbout}>
          <Toggle on={!!board.interactive} label={t.prototype} onChange={(on) => onPatch({ interactive: on })} />
        </Row>
      </Section>
      <Section title={t.appearance}>
        {/* The page's background: a color, a gradient or a picture. */}
        {body && (
          <FillRows
            label={t.background}
            c={body}
            style={(styles) => {
              setBody((b) => ({ ...(b ?? {}), ...Object.fromEntries(Object.entries(styles).map(([k, v]) => [k, v ?? (k === "backgroundColor" ? "rgba(0, 0, 0, 0)" : "none")])) }));
              void ask(frame, "bodyStyle", { styles });
            }}
            t={t}
          />
        )}
        <Row label={t.radius}>
          <CornersField values={radiusCorners(board.radius)} disabled={board.locked} onChange={(v) => onPatch({ radius: v.every((x) => x === v[0]) ? v[0] : v })} t={t} />
        </Row>
      </Section>
      <GuidesSection guides={board.guides ?? []} width={board.w} height={board.h} onChange={(guides) => onPatch({ guides })} t={t} />
      {heightMenu && (
        <CascadeMenu anchor={heightMenu} width={200} onClose={() => setHeightMenu(null)}>
          <MenuItem
            label={t.fitToContent}
            onSelect={() =>
              void ask<{ w: number; h: number }>(frame, "size").then((s) => {
                if (s) onPatch({ h: Math.max(120, Math.min(8000, Math.ceil(s.h))) });
              })
            }
          />
        </CascadeMenu>
      )}
    </div>
  );
}

/** Several artboards: their size, their pages' fill and their corners, the same value shown when
 *  they share it (else Mixed), set on each when changed. */
export function MultiBoardProps({ boards, onPatch, t }: { boards: ArtboardItem[]; onPatch: (p: Partial<ArtboardItem>) => void; t: Record<string, string> }) {
  const same = <T,>(pick: (b: ArtboardItem) => T) => (boards.every((b) => JSON.stringify(pick(b)) === JSON.stringify(pick(boards[0]))) ? pick(boards[0]) : null);
  const w = same((b) => b.w);
  const h = same((b) => b.h);
  const radius = same((b) => radiusCorners(b.radius));
  const locked = boards.some((b) => b.locked || b.frameless);
  const [fills, setFills] = useState<string[] | null>(null);
  const ids = boards.map((b) => b.id).join(",");
  useEffect(() => {
    let alive = true;
    void Promise.all(ids.split(",").map((id) => ask<{ background: string }>(frameFor(id), "bodyInfo").catch(() => null))).then((list) => {
      if (alive) setFills(list.map((r) => (!r || r.background === "rgba(0, 0, 0, 0)" ? "#ffffff" : r.background)));
    });
    return () => {
      alive = false;
    };
  }, [ids]);
  const fill = fills && fills.every((f) => f === fills[0]) ? fills[0] : null;
  return (
    <div style={{ "--pp-label-w": "88px" } as CSSProperties}>
      <Section title={t.artboard}>
        <Row label={t.width} title={locked ? t.lockedUnlockFirst : undefined}>
          <NumInput label={t.artboardWidth} value={w} placeholder={t.mixed} min={120} max={8000} unit="px" disabled={locked} onChange={(v) => onPatch({ w: Math.round(v) })} />
        </Row>
        <Row label={t.height} title={locked ? t.lockedUnlockFirst : undefined}>
          <NumInput label={t.artboardHeight} value={h} placeholder={t.mixed} min={120} max={8000} unit="px" disabled={locked} onChange={(v) => onPatch({ h: Math.round(v) })} />
        </Row>
        <Row label={t.background}>
          <ColorField
            value={fill}
            label={t.background}
            onChange={(css) => {
              setFills(boards.map(() => css));
              for (const b of boards) void ask(frameFor(b.id), "bodyStyle", { styles: { backgroundColor: css, backgroundImage: null } });
            }}
          />
        </Row>
        <Row label={t.radius}>
          <CornersField values={radius ?? [0, 0, 0, 0]} disabled={locked} onChange={(v) => onPatch({ radius: v.every((x) => x === v[0]) ? v[0] : v })} t={t} />
        </Row>
      </Section>
    </div>
  );
}

/** An artboard's layout guides (columns, rows, a grid): at most six, each with its chip, eye and
 *  remove button. Several artboards with the same guides edit them together; with different ones
 *  the row is off and says why. */
export function GuidesSection({ guides, width, height, differ, onChange, t }: { guides: Guide[]; width: number; height: number; differ?: boolean; onChange: (g: Guide[]) => void; t: Record<string, string> }) {
  const [guideMenu, setGuideMenu] = useState<{ n: number; anchor: MenuAnchor } | null>(null);
  // A guide just added opens its settings, once its chip is drawn.
  const [opening, setOpening] = useState<number | null>(null);
  const setGuides = (next: Guide[]) => onChange(next.map(cleanGuide));
  const typeName = (g: Guide) => {
    const align = effectiveGuide(g).align;
    const rows = g.kind === "rows";
    return align === "stretch" ? t.stretch : align === "start" ? (rows ? t.top : t.left) : align === "end" ? (rows ? t.bottom : t.right) : t.center;
  };
  // A guide's chip: "12 · Stretch", "Auto × 8 · Top", "8px".
  const summary = (g: Guide) => {
    const e = effectiveGuide(g);
    if (g.kind === "grid") return `${e.size}px`;
    const type = typeName(g);
    if (e.align === "stretch") return e.count === "auto" ? t.guideAutoStretch.replace("{type}", type) : t.guideCountStretch.replace("{count}", String(e.count)).replace("{type}", type);
    const size = String(e.size);
    return e.count === "auto" ? t.guideAutoSized.replace("{size}", size).replace("{type}", type) : t.guideCountSized.replace("{count}", String(e.count)).replace("{size}", size).replace("{type}", type);
  };
  const guideName = (g: Guide) => (g.kind === "columns" ? t.columnsGuide : g.kind === "rows" ? t.rowsGuide : t.gridGuide);
  const hideName = (g: Guide) => (g.kind === "columns" ? t.hideColumnsGuide : g.kind === "rows" ? t.hideRowsGuide : t.hideGridGuide);
  const removeName = (g: Guide) => (g.kind === "columns" ? t.removeColumnsGuide : g.kind === "rows" ? t.removeRowsGuide : t.removeGridGuide);
  const full = differ ? t.guidesDiffer : guides.length >= MAX_GUIDES ? t.atMostPerArtboard.replace("{n}", String(MAX_GUIDES)) : undefined;
  return (
    <Section
      title={t.layoutGuide}
      addLabel={t.addLayoutGuide}
      addItems={[
        { id: "columns", label: t.columns, disabled: full },
        { id: "rows", label: t.rows, disabled: full },
        { id: "grid", label: t.grid, disabled: full },
      ]}
      onAdd={(k) => {
        if (full) return;
        setGuides([...guides, defaultGuide(k as Guide["kind"], width)]);
        setOpening(guides.length);
      }}
    >
      {differ ? (
        // Off, with why: a chip saying the guides are mixed.
        <Row label={t.guidesLabel} title={t.guidesDiffer}>
          <span aria-disabled="true" className="flex h-7 min-w-0 flex-1 items-center rounded-[6px] border border-bg-300 px-2 text-[12px] text-text-400 opacity-60">
            <span className="truncate">{`${t.layoutGuides}: ${t.mixed}`}</span>
          </span>
        </Row>
      ) : (
        guides.map((g, n) => (
          // A row per guide, named by its kind; its chip (color and summary) opens its settings.
          <Row key={n} label={g.kind === "columns" ? t.columns : g.kind === "rows" ? t.rows : t.grid}>
            <button
              type="button"
              data-menu-trigger
              ref={(el) => {
                if (el && opening === n) {
                  const rect = el.getBoundingClientRect();
                  queueMicrotask(() => {
                    setOpening(null);
                    setGuideMenu({ n, anchor: { rect, align: "start" } });
                  });
                }
              }}
              aria-label={guideName(g)}
              aria-description={summary(g)}
              aria-expanded={guideMenu?.n === n}
              onClick={(e) => setGuideMenu(guideMenu?.n === n ? null : { n, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" } })}
              className={cn("flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[6px] border border-bg-300 px-2 text-left text-[12px] text-text-200 hover:bg-bg-200", g.hidden && "opacity-60")}
            >
              <span className="h-3 w-3 shrink-0 rounded-[2px] ring-1 ring-black/15" style={{ background: g.color ?? GUIDE_COLOR }} />
              <span className="truncate">{summary(g)}</span>
            </button>
            <button type="button" aria-label={hideName(g)} aria-pressed={!!g.hidden} data-tooltip={g.hidden ? t.showOnCanvas : t.hideOnCanvas} onClick={() => setGuides(guides.map((x, i) => (i === n ? { ...x, hidden: !x.hidden } : x)))} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              {g.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button type="button" aria-label={removeName(g)} data-tooltip={removeName(g)} onClick={() => setGuides(guides.filter((_, i) => i !== n))} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </Row>
        ))
      )}
      {guideMenu && guides[guideMenu.n] && (
        <CascadeMenu anchor={guideMenu.anchor} width={260} onClose={() => setGuideMenu(null)}>
          {/* Its kind and a close button head the guide's settings. */}
          <div className="flex items-center justify-between px-1.5 pb-0.5 pt-0.5">
            <span className="text-[12px] font-medium text-text-100">{guides[guideMenu.n].kind === "columns" ? t.columns : guides[guideMenu.n].kind === "rows" ? t.rows : t.grid}</span>
            <button type="button" aria-label={t.close} onClick={() => setGuideMenu(null)} className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <GuideEditor guide={guides[guideMenu.n]} length={guides[guideMenu.n].kind === "rows" ? height : width} onChange={(g) => setGuides(guides.map((x, i) => (i === guideMenu.n ? g : x)))} t={t} />
        </CascadeMenu>
      )}
    </Section>
  );
}

function GuideEditor({ guide, length, onChange, t }: { guide: Guide; length: number; onChange: (g: Guide) => void; t: Record<string, string> }) {
  const set = (p: Partial<Guide>) => onChange({ ...guide, ...p });
  const e = effectiveGuide(guide);
  if (guide.kind === "grid") {
    return (
      <div className="flex flex-col gap-1 p-1">
        <Row label={t.size}>
          <NumInput label={t.size} value={e.size} min={1} max={2000} unit="px" onChange={(v) => set({ size: v })} />
        </Row>
        <Row label={t.color}>
          <ColorField value={e.color} label={t.color} onChange={(c) => set({ color: c })} />
        </Row>
      </div>
    );
  }
  const stretch = e.align === "stretch";
  const rows = guide.kind === "rows";
  return (
    <div className="flex flex-col gap-1 p-1">
      <Row label={t.count}>
        {/* Left to fit, stretching bands show no count; sized ones say Auto. */}
        <NumInput
          label={t.count}
          value={e.count === "auto" ? null : e.count}
          placeholder={stretch ? undefined : t.auto}
          min={1}
          max={64}
          onChange={(v) => set({ count: Math.round(v) })}
          onClear={stretch ? undefined : () => set({ count: "auto" })}
        />
      </Row>
      <Row label={t.type}>
        <Segmented
          label={t.type}
          value={e.align}
          options={[
            { value: "stretch", label: t.stretch },
            { value: "start", label: rows ? t.top : t.left },
            { value: "center", label: t.center },
            { value: "end", label: rows ? t.bottom : t.right },
          ]}
          // Stretching keeps the bands it fits now (at most 64) rather than refitting them.
          onChange={(v) => set(v === "stretch" && e.count === "auto" ? { align: v, count: Math.min(guideCount(guide, length), 64) } : { align: v })}
        />
      </Row>
      {stretch ? (
        <Row label={t.margin}>
          <NumInput label={t.margin} value={e.margin} min={0} max={4000} unit="px" onChange={(v) => set({ margin: v })} />
        </Row>
      ) : (
        <>
          <Row label={rows ? t.height : t.width}>
            <NumInput label={rows ? t.height : t.width} value={e.size} min={1} max={4000} unit="px" onChange={(v) => set({ size: v })} />
          </Row>
          {e.align !== "center" && (
            <Row label={t.offset}>
              <NumInput label={t.offset} value={e.offset} min={0} max={8000} unit="px" onChange={(v) => set({ offset: v })} />
            </Row>
          )}
        </>
      )}
      <Row label={t.gutter}>
        <NumInput label={t.gutter} value={e.gutter} min={0} max={4000} unit="px" onChange={(v) => set({ gutter: v })} />
      </Row>
      <Row label={t.color}>
        <ColorField value={e.color} label={t.color} onChange={(c) => set({ color: c })} />
      </Row>
    </div>
  );
}
