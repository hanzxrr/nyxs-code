import { useEffect, useState } from "react";
import { asOneStep } from "@/lib/artifacts/design/designStore";
import {
  ask,
  onPageEvent,
  type ColorUse,
} from "@/lib/artifacts/design/boardBridge";
import {
  colorRole,
  ROLE_ORDER,
  type ColorRole,
} from "@/lib/artifacts/design/designColors";
import { parseColor } from "@/lib/artifacts/design/colors";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";
import { tweakLabel, tweakSections } from "@/lib/artifacts/design/tweaks";
import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { boardOfWindow, frameFor } from "@/lib/artifacts/design/frames";
import {
  ColorField,
  EmptyHint,
  NumInput,
  Row,
  Section,
  TextInput,
} from "./fields";

type Var = { name: string; value: string };

const label = tweakLabel;

/** Tweaks: the controls a design declares for its artboard. Nyxs reads them from
 *  the page's CSS variables (on :root, html or body): colors get a color field, lengths and
 *  numbers a number, the rest text. Changes apply at once; Reset puts the page's values back. */
export function TweaksTab({
  board,
  t,
}: {
  board: ArtboardItem | null;
  t: Record<string, string>;
}) {
  const [vars, setVars] = useState<Var[] | null>(null);
  const [initial, setInitial] = useState<Var[] | null>(null);
  const frame = board ? frameFor(board.id) : undefined;
  const boardId = board?.id;
  useEffect(() => {
    let alive = true;
    if (!boardId) return;
    const load = () =>
      void ask<Var[]>(frameFor(boardId), "vars").then((v) => {
        if (!alive || !v) return;
        setVars(v);
        setInitial((cur) => cur ?? v);
      });
    load();
    // The artboard may still be loading, or Nyxs may change its page: read them again then.
    const off = onPageEvent((win, e) => {
      if (
        boardOfWindow(win)?.replace(/@.*$/, "") === boardId &&
        (e.type === "ready" || e.type === "changed")
      )
        load();
    });
    return () => {
      alive = false;
      off();
    };
  }, [boardId]);
  if (!board)
    return <EmptyHint title={t.noArtboardOpen} hint={t.noArtboardOpenHint} />;
  if (!vars) return null;
  if (!vars.length) return <EmptyHint hint={t.noTweaks} />;
  const set = (name: string, value: string) => {
    setVars(
      (cur) => cur?.map((v) => (v.name === name ? { ...v, value } : v)) ?? cur,
    );
    void ask(frame, "setVar", { name, value });
  };
  const changed =
    initial &&
    vars.some((v) => initial.find((i) => i.name === v.name)?.value !== v.value);
  const first = (name: string) => initial?.find((i) => i.name === name)?.value;
  return (
    <div data-testid="dc-props-panel">
      {tweakSections(vars).map((group) => (
        <Section
          key={group.section}
          title={group.section ? label(group.section) : board.title}
        >
          {group.vars.map((v) => {
            const color = parseColor(v.value);
            const num = /^(-?[\d.]+)(px|rem|em|%|deg|ms|s)?$/.exec(v.value);
            const was = first(v.name);
            return (
              <Row
                key={v.name}
                label={label(v.name)}
                title={v.name}
                onReset={
                  was !== undefined && was !== v.value
                    ? () => set(v.name, was)
                    : undefined
                }
                resetLabel={t.resetLabel.replace("{label}", label(v.name))}
              >
                {color ? (
                  <ColorField
                    value={v.value}
                    label={label(v.name)}
                    onChange={(c) => set(v.name, c)}
                  />
                ) : num ? (
                  <NumInput
                    label={label(v.name)}
                    value={Number(num[1])}
                    unit={num[2]}
                    step={num[2] === "rem" || num[2] === "em" ? 0.1 : 1}
                    onChange={(n) => set(v.name, `${n}${num[2] ?? ""}`)}
                  />
                ) : (
                  <TextInput
                    label={label(v.name)}
                    value={v.value}
                    onCommit={(s) => set(v.name, s)}
                  />
                )}
              </Row>
            );
          })}
        </Section>
      ))}
      {changed && (
        <div className="flex justify-end gap-2 border-t border-bg-300 px-3 py-2">
          <button
            type="button"
            onClick={() => {
              for (const v of initial ?? []) set(v.name, v.value);
            }}
            className="h-7 rounded-[6px] px-2.5 text-[12px] text-text-200 hover:bg-bg-200"
          >
            {t.reset}
          </button>
          <button
            type="button"
            onClick={() => setInitial(vars)}
            className="h-7 rounded-[6px] bg-text-100 px-2.5 text-[12px] text-bg-0 hover:opacity-90"
          >
            {t.saveAsDefaults}
          </button>
        </div>
      )}
    </div>
  );
}

/** Theme: the colors the page's artboards paint, by role (numbered when a role has
 *  several), each changed on every artboard at once; and that the design has no design system,
 *  with a way to ask Nyxs for one. */
export function ThemeTab({
  boards,
  selected,
  onToast,
  t,
}: {
  boards: ArtboardItem[];
  selected: string[];
  onToast?: (text: string) => void;
  t: Record<string, string>;
}) {
  const scope = boards.filter((b) => selected.includes(b.id));
  const list = scope.length ? scope : boards;
  const [colors, setColors] = useState<
    (ColorUse & { boards: number })[] | null
  >(null);
  const [fonts, setFonts] = useState<string[]>([]);
  const ids = list.map((b) => b.id).join(",");
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const all = new Map<string, ColorUse & { boards: number }>();
      const fontSet = new Set<string>();
      for (const id of ids.split(",").filter(Boolean)) {
        const f = frameFor(id);
        const c = await ask<ColorUse[]>(f, "colors");
        for (const u of c ?? []) {
          const cur = all.get(u.value) ?? {
            value: u.value,
            uses: 0,
            roles: {},
            boards: 0,
          };
          cur.uses += u.uses;
          cur.boards += 1;
          for (const [r, n] of Object.entries(u.roles))
            cur.roles[r] = (cur.roles[r] ?? 0) + n;
          all.set(u.value, cur);
        }
        for (const font of (await ask<string[]>(f, "fonts")) ?? [])
          fontSet.add(font);
      }
      if (alive) {
        setColors([...all.values()].sort((a, b) => b.uses - a.uses));
        setFonts([...fontSet]);
      }
    };
    void load();
    const off = onPageEvent((win, e) => {
      const id = boardOfWindow(win)?.replace(/@.*$/, "");
      if (id && e.type === "changed" && ids.split(",").includes(id))
        void load();
    });
    return () => {
      alive = false;
      off();
    };
  }, [ids]);
  const title = !boards.length
    ? t.noArtboardsOnPage
    : scope.length
      ? t.nSelectedArtboards.replace("{n}", String(scope.length))
      : boards.length === 1
        ? t.thisPagesArtboard
        : t.allArtboardsOnPage.replace("{count}", String(boards.length));
  if (!boards.length) return <EmptyHint hint={title} />;
  const replace = async (from: string, to: string, label: string) => {
    let changed = 0;
    // One color across several artboards is one undo step.
    await asOneStep(async () => {
      for (const b of list) if (((await ask<number>(frameFor(b.id), "replaceColor", { from, to })) ?? 0) > 0) changed++;
    });
    if (changed > 1)
      onToast?.(
        t.colorChangedOn
          .replace("{color}", label)
          .replace("{n}", String(changed)),
      );
  };
  const ROLE_NAME: Record<ColorRole, string> = {
    background: t.roleBackground,
    surface: t.roleSurface,
    text: t.roleText,
    muted: t.roleMutedText,
    lines: t.roleLines,
    accent: t.roleAccent,
    other: t.roleOther,
  };
  // Each color with its role, in the order of roles, numbered within a role that has several.
  const shown = (colors ?? [])
    .slice(0, 32)
    .map((u) => ({
      u,
      role: colorRole(u.roles, parseColor(u.value)?.hex ?? "#000000"),
    }))
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const count = (r: ColorRole) => shown.filter((x) => x.role === r).length;
  const nth = new Map<ColorRole, number>();
  return (
    <div data-testid="dc-theme-tab">
      <Section title={title}>
        <p className="text-[12px] text-text-300">{t.noDesignSystem}</p>
        <button
          type="button"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent<string>(VISUAL_PROMPT_EVENT, {
                detail: t.askDesignSystemPrompt,
              }),
            )
          }
          className="mt-1 h-7 self-start rounded-[6px] border border-bg-300 px-2.5 text-[12px] text-text-200 hover:bg-bg-200"
        >
          {t.askNyxsForDesignSystem}
        </button>
      </Section>
      <Section title={t.colors} collapsible>
        {shown.map(({ u, role }) => {
          const n = (nth.get(role) ?? 0) + 1;
          nth.set(role, n);
          const label =
            count(role) > 1 ? `${ROLE_NAME[role]} ${n}` : ROLE_NAME[role];
          return (
            <Row
              key={u.value}
              label={label}
              title={t.colorUsesOn
                .replace("{color}", label)
                .replace("{n}", String(u.uses))
                .replace("{m}", String(u.boards))}
            >
              <ColorField
                value={u.value}
                label={label}
                onChange={(to) => void replace(u.value, to, label)}
              />
            </Row>
          );
        })}
        {colors && colors.length > 32 && (
          <p className="text-[11px] text-text-400">
            {t.moreColors.replace("{n}", String(colors.length - 32))}
          </p>
        )}
      </Section>
      {fonts.length > 0 && (
        <Section title={t.fonts}>
          {fonts.map((f) => (
            <p
              key={f}
              className="truncate text-[12px] text-text-200"
              style={{ fontFamily: f }}
            >
              {f}
            </p>
          ))}
        </Section>
      )}
    </div>
  );
}
