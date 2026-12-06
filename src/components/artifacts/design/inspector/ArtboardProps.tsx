import { paperOf } from "@/lib/artifacts/design/pdf";
import { useEffect, useState } from "react";
import { Ellipsis, Eye, EyeOff, X } from "@/components/artifacts/design/claudeIcons";
import { cn } from "@/lib/utils";
import { ask } from "@/lib/artifacts/design/boardBridge";
import { defaultGuide } from "@/lib/artifacts/design/guides";
import { MAX_GUIDES, type ArtboardItem, type Guide } from "@/lib/artifacts/design/model";
import { CascadeMenu, MenuItem, type MenuAnchor } from "../../CascadeMenu";
import { frameFor } from "@/lib/artifacts/design/frames";
import { ColorField, NumInput, Row, Section, Segmented, Toggle } from "./fields";

/** An artboard's properties, as Claude's: its size (Fit to content), print mode and paper, its
 *  background and corners, and its layout guides. Nyxs adds whether it plays as a prototype. */
export function ArtboardProps({ board, onPatch, t }: { board: ArtboardItem; onPatch: (p: Partial<ArtboardItem>) => void; t: Record<string, string> }) {
  const [bg, setBg] = useState<string | null>(null);
  const [heightMenu, setHeightMenu] = useState<MenuAnchor | null>(null);
  const [guideMenu, setGuideMenu] = useState<{ n: number; anchor: MenuAnchor } | null>(null);
  const frame = frameFor(board.id);
  useEffect(() => {
    let alive = true;
    void ask<{ background: string }>(frame, "bodyInfo").then((r) => {
      if (alive && r) setBg(r.background === "rgba(0, 0, 0, 0)" ? "#ffffff" : r.background);
    });
    return () => {
      alive = false;
    };
  }, [frame, board.id]);
  const guides = board.guides ?? [];
  const setGuides = (next: Guide[]) => onPatch({ guides: next });
  const summary = (g: Guide) => {
    if (g.kind === "grid") return `${g.size ?? 8}px`;
    const count = g.count === "auto" ? t.auto : String(g.count ?? 1);
    if ((g.align ?? "stretch") === "stretch") return `${count} · ${t.stretch}`;
    return `${count} × ${g.size ?? 8}px · ${g.align === "start" ? (g.kind === "rows" ? t.top : t.left) : g.align === "end" ? (g.kind === "rows" ? t.bottom : t.right) : t.center}`;
  };
  return (
    <div data-testid="dc-artboard-settings">
      <Section title={t.artboard}>
        <Row label={t.width}>
          <NumInput label={t.artboardWidth} value={board.w} min={120} max={8000} unit="px" disabled={board.locked} onChange={(v) => onPatch({ w: Math.round(v) })} />
        </Row>
        <Row label={t.height}>
          <NumInput label={t.artboardHeight} value={board.h} min={120} max={8000} unit="px" disabled={board.locked} onChange={(v) => onPatch({ h: Math.round(v) })} />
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
        <Row label={t.printMode} title={board.print === "fixed" ? t.fixedAbout : t.flowAbout}>
          <Segmented
            label={t.printMode}
            value={board.print ?? "flow"}
            options={[
              { value: "flow", label: t.flow },
              { value: "fixed", label: t.fixed },
            ]}
            onChange={(v) => onPatch({ print: v })}
          />
        </Row>
        <Row label={t.paper} title={t.paperAbout}>
          <Segmented
            label={t.paper}
            value={paperOf(board)}
            disabled={board.print === "fixed"}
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
        <Row label={t.background}>
          <ColorField
            value={bg}
            label={t.background}
            onChange={(css) => {
              setBg(css);
              void ask(frame, "background", { value: css });
            }}
          />
        </Row>
        <Row label={t.radius}>
          <NumInput label={t.radius} value={board.radius ?? 0} min={0} max={4000} unit="px" onChange={(v) => onPatch({ radius: v })} />
        </Row>
      </Section>
      <Section
        title={t.layoutGuide}
        addLabel={t.addLayoutGuide}
        addItems={guides.length < MAX_GUIDES ? [{ id: "columns", label: t.columns }, { id: "rows", label: t.rows }, { id: "grid", label: t.grid }] : []}
        onAdd={(k) => setGuides([...guides, defaultGuide(k as Guide["kind"], board.w)])}
      >
        {guides.map((g, n) => (
          <div key={n} className="flex items-center gap-1">
            <button
              type="button"
              data-menu-trigger
              onClick={(e) => setGuideMenu(guideMenu?.n === n ? null : { n, anchor: { rect: e.currentTarget.getBoundingClientRect(), align: "start" } })}
              className={cn("flex h-7 min-w-0 flex-1 items-center gap-2 rounded-[6px] border border-bg-300 px-2 text-left text-[12px] text-text-200 hover:bg-bg-200", g.hidden && "opacity-50")}
            >
              <span className="h-3 w-3 shrink-0 rounded-[2px]" style={{ background: g.color ?? "rgba(255,0,0,0.1)", outline: "1px solid rgba(255,0,0,0.4)" }} />
              <span className="shrink-0 text-text-100">{g.kind === "columns" ? t.columns : g.kind === "rows" ? t.rows : t.grid}</span>
              <span className="truncate text-text-400">{summary(g)}</span>
            </button>
            <button type="button" aria-label={g.hidden ? t.showOnCanvas : t.hideOnCanvas} data-tooltip={g.hidden ? t.showOnCanvas : t.hideOnCanvas} onClick={() => setGuides(guides.map((x, i) => (i === n ? { ...x, hidden: !x.hidden } : x)))} className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              {g.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            <button type="button" aria-label={t.removeGuide} data-tooltip={t.removeGuide} onClick={() => setGuides(guides.filter((_, i) => i !== n))} className="flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 hover:bg-bg-200 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </Section>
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
      {guideMenu && guides[guideMenu.n] && (
        <CascadeMenu anchor={guideMenu.anchor} width={260} onClose={() => setGuideMenu(null)}>
          <GuideEditor guide={guides[guideMenu.n]} onChange={(g) => setGuides(guides.map((x, i) => (i === guideMenu.n ? g : x)))} t={t} />
        </CascadeMenu>
      )}
    </div>
  );
}

/** Letter in the countries that use it, A4 elsewhere (Claude's default by locale). */

function GuideEditor({ guide, onChange, t }: { guide: Guide; onChange: (g: Guide) => void; t: Record<string, string> }) {
  const set = (p: Partial<Guide>) => onChange({ ...guide, ...p });
  if (guide.kind === "grid") {
    return (
      <div className="flex flex-col gap-1 p-1">
        <Row label={t.size}>
          <NumInput label={t.size} value={guide.size ?? 8} min={1} max={2000} unit="px" onChange={(v) => set({ size: v })} />
        </Row>
        <Row label={t.color}>
          <ColorField value={guide.color ?? "rgba(255,0,0,0.1)"} label={t.color} onChange={(c) => set({ color: c })} />
        </Row>
      </div>
    );
  }
  const stretch = (guide.align ?? "stretch") === "stretch";
  const rows = guide.kind === "rows";
  return (
    <div className="flex flex-col gap-1 p-1">
      <Row label={t.count}>
        <NumInput label={t.count} value={guide.count === "auto" ? null : (guide.count ?? 1)} placeholder={t.auto} min={1} max={64} onChange={(v) => set({ count: Math.round(v) })} onClear={() => set({ count: "auto" })} />
      </Row>
      <Row label={t.type}>
        <Segmented
          label={t.type}
          value={guide.align ?? "stretch"}
          options={[
            { value: "stretch", label: t.stretch },
            { value: "start", label: rows ? t.top : t.left },
            { value: "center", label: t.center },
            { value: "end", label: rows ? t.bottom : t.right },
          ]}
          onChange={(v) => set({ align: v })}
        />
      </Row>
      {stretch ? (
        <Row label={t.margin}>
          <NumInput label={t.margin} value={guide.margin ?? 0} min={0} max={4000} unit="px" onChange={(v) => set({ margin: v })} />
        </Row>
      ) : (
        <>
          <Row label={rows ? t.height : t.width}>
            <NumInput label={rows ? t.height : t.width} value={guide.size ?? 8} min={1} max={4000} unit="px" onChange={(v) => set({ size: v })} />
          </Row>
          <Row label={t.offset}>
            <NumInput label={t.offset} value={guide.offset ?? 0} min={0} max={8000} unit="px" onChange={(v) => set({ offset: v })} />
          </Row>
        </>
      )}
      <Row label={t.gutter}>
        <NumInput label={t.gutter} value={guide.gutter ?? 0} min={0} max={4000} unit="px" onChange={(v) => set({ gutter: v })} />
      </Row>
      <Row label={t.color}>
        <ColorField value={guide.color ?? "rgba(255,0,0,0.1)"} label={t.color} onChange={(c) => set({ color: c })} />
      </Row>
    </div>
  );
}
