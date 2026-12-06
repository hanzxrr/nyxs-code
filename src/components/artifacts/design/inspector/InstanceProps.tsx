import { useEffect, useState } from "react";
import { ArrowRight } from "@/components/artifacts/design/claudeIcons";
import type { ElementInfo } from "@/lib/artifacts/design/boardBridge";
import { boardPage } from "@/lib/artifacts/design/designStore";
import { boardKey, componentNamed, instanceProps, readComponent, type PropSpec } from "@/lib/artifacts/design/components";
import type { DesignDoc } from "@/lib/artifacts/design/model";
import type { Commands } from "../commands";
import { Choice, ColorField, NumInput, Row, Section, TextInput, Toggle } from "./fields";

const px = (v: string | undefined) => (v && v !== "auto" ? parseFloat(v) : null);

/** A component instance's properties, as Claude's: its size, the component's props (set on the
 *  instance, or the component's defaults) and "Edit {component} →" to open the component. */
export function InstanceProps({ el, doc, cmd, onOpen, t }: { el: ElementInfo; doc: DesignDoc; cmd: Commands; onOpen: (name: string) => void; t: Record<string, string> }) {
  const name = el.attrs.name ?? "";
  const comp = componentNamed(doc, name);
  const [specs, setSpecs] = useState<PropSpec[] | null>(null);
  // What's set on the instance, kept here so a change shows before the page answers.
  const [values, setValues] = useState(() => instanceProps(el.attrs));
  const compKey = comp ? boardKey(comp) : "";
  useEffect(() => {
    if (!compKey) return;
    let alive = true;
    void boardPage(compKey)
      .catch(() => "")
      .then((html) => {
        if (alive) setSpecs(readComponent(html).props);
      });
    return () => {
      alive = false;
    };
  }, [compKey]);

  const set = (prop: string, value: string | null) => {
    setValues((v) => {
      const next = { ...v };
      if (value === null) delete next[prop];
      else next[prop] = value;
      return next;
    });
    void cmd.elAction("attr", { name: prop, value });
  };
  // Props the instance sets that the component doesn't declare still show, as text.
  const all: PropSpec[] = [...(specs ?? []), ...Object.keys(values).filter((k) => !specs?.some((s) => s.name === k)).map((k) => ({ name: k, kind: "text" as const, default: "" }))];
  const field = (p: PropSpec) => {
    const set1 = values[p.name];
    const cur = set1 ?? String(p.default);
    const label = t.propNamed.replace("{name}", p.name);
    if (p.kind === "boolean") return <Toggle on={cur === "true"} label={label} onChange={(on) => set(p.name, on ? "true" : "false")} />;
    if (p.kind === "number") return <NumInput label={label} value={cur === "" ? null : Number(cur)} onChange={(v) => set(p.name, String(v))} onClear={() => set(p.name, null)} />;
    if (p.kind === "color") return <ColorField label={label} value={cur} onChange={(v) => set(p.name, v)} />;
    if (p.kind === "enum") return <Choice label={label} value={cur} options={(p.options ?? []).map((o) => ({ value: o, label: o }))} onChange={(v) => set(p.name, v)} />;
    return <TextInput label={label} value={cur} placeholder={String(p.default)} onCommit={(v) => set(p.name, v === "" ? null : v)} />;
  };

  return (
    <div>
      <Section title={t.size}>
        <Row label={t.width}>
          <NumInput label={t.width} value={px(el.computed.width)} min={0} unit="px" disabled={el.locked} onChange={(v) => cmd.elStyle({ width: `${v}px` })} onClear={() => cmd.elStyle({ width: null })} />
        </Row>
        <Row label={t.height}>
          <NumInput label={t.height} value={px(el.computed.height)} min={0} unit="px" disabled={el.locked} onChange={(v) => cmd.elStyle({ height: `${v}px` })} onClear={() => cmd.elStyle({ height: null })} />
        </Row>
      </Section>
      <Section title={t.componentProps.replace("{name}", name)}>
        {!comp ? (
          <p className="text-[12px] text-text-400">{t.componentMissing.replace("{name}", name)}</p>
        ) : all.length ? (
          all.map((p) => (
            <Row key={p.name} label={p.name} onReset={values[p.name] != null ? () => set(p.name, null) : undefined} resetLabel={t.useComponentDefault}>
              {field(p)}
            </Row>
          ))
        ) : (
          <p className="text-[12px] text-text-400">{specs ? t.noInstanceProps : t.loading}</p>
        )}
        {comp && (
          <div className="mt-1">
            <button type="button" onClick={() => onOpen(name)} className="flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium text-[#785ee8] hover:bg-[#785ee8]/10">
              {t.editComponent.replace("{name}", name)}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <p className="px-2 text-[11px] text-text-400">{t.opensComponent.replace("{name}", name)}</p>
          </div>
        )}
      </Section>
    </div>
  );
}
