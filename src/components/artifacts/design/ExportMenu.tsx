import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { CascadeMenu, MenuItem, MenuSeparator, type MenuAnchor } from "../CascadeMenu";
import type { ExportKind } from "./exportDesign";

const MAX_PX = 16384;

/** An artboard's export menu, as Claude's: PNG 1× and 2× (with the size), PDF, HTML; every
 *  artboard of the page, the selected ones; the whole project. */
export function ExportMenu({
  anchor,
  board,
  selectedCount,
  onExport,
  onClose,
  t,
}: {
  anchor: MenuAnchor;
  board: ArtboardItem;
  selectedCount: number;
  onExport: (kind: ExportKind) => void;
  onClose: () => void;
  t: Record<string, string>;
}) {
  const png = (scale: 1 | 2) => {
    const w = Math.round(board.w * scale);
    const h = Math.round(board.h * scale);
    const big = w > MAX_PX || h > MAX_PX;
    return (
      <MenuItem
        label={t.exportPng.replace("{scale}", String(scale))}
        hint={big ? t.tooLarge.replace("{size}", `${w} × ${h}`) : `${w} × ${h}`}
        disabled={big}
        onSelect={() => onExport(scale === 1 ? "png1" : "png2")}
      />
    );
  };
  return (
    <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={t.exportArtboard}>
      {png(1)}
      {png(2)}
      <MenuItem label={t.exportPdf} onSelect={() => onExport("pdf")} />
      <MenuItem label={t.exportHtml} onSelect={() => onExport("html")}>
        {t.exportHtmlAbout}
      </MenuItem>
      <MenuSeparator />
      <MenuItem label={t.exportAllPdf} onSelect={() => onExport("allPdf")} />
      <MenuItem label={t.exportAllPng} onSelect={() => onExport("allPng")} />
      <MenuItem label={t.exportSelectedPdf} disabled={selectedCount < 2} onSelect={() => onExport("selectedPdf")}>
        {selectedCount < 2 ? t.exportSelectedAbout : undefined}
      </MenuItem>
      <MenuSeparator />
      <MenuItem label={t.exportProject} onSelect={() => onExport("project")}>
        {t.exportProjectAbout}
      </MenuItem>
    </CascadeMenu>
  );
}
