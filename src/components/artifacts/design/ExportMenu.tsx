import type { ArtboardItem } from "@/lib/artifacts/design/model";
import { paperOf } from "@/lib/artifacts/design/pdf";
import { CascadeMenu, MenuItem, MenuSeparator, type MenuAnchor } from "../CascadeMenu";
import { pngFits, type ExportKind } from "./exportDesign";

/** An artboard's export menu: PNG 1× and 2× (with the size, or its full length when it flows),
 *  PDF, HTML; every artboard of the page, the selected ones; the whole project. Each says what
 *  it makes. */
export function ExportMenu({
  anchor,
  board,
  selectedCount,
  pageBoards = 1,
  onExport,
  onClose,
  t,
}: {
  anchor: MenuAnchor;
  board: ArtboardItem;
  selectedCount: number;
  /** The page's framed artboards, for the "all" exports' counts. */
  pageBoards?: number;
  onExport: (kind: ExportKind) => void;
  onClose: () => void;
  t: Record<string, string>;
}) {
  const full = board.print === "flow" || board.expand === "fill";
  const paper = paperOf(board) === "a4" ? "A4" : t.letter;
  const png = (scale: 1 | 2) => {
    const w = Math.round(board.w * scale);
    const h = Math.round(board.h * scale);
    const size = full ? t.pngFullLength.replace("{width}", String(w)) : t.pngSize.replace("{width}", String(w)).replace("{height}", String(h));
    const fits = pngFits(board.w, board.h, scale);
    return <MenuItem label={t.exportPng.replace("{scale}", String(scale))} hint={fits ? size : t.tooLarge.replace("{size}", `${w} × ${h}`)} disabled={!fits} onSelect={() => onExport(scale === 1 ? "png1" : "png2")} />;
  };
  const pdfAbout = board.print === "flow" ? t.pdfPaginated.replace("{paper}", paper) : board.expand === "fill" ? t.pdfOneOrPaper.replace("{paper}", paper) : t.pdfOnePage;
  const allAbout =
    pageBoards === 1
      ? board.print === "flow"
        ? t.allPdfOnePaginated.replace("{paper}", paper)
        : board.expand === "fill"
          ? t.allPdfOneOrPaper.replace("{paper}", paper)
          : t.allPdfOne
      : t.inCanvasOrder.replace("{count}", String(pageBoards));
  return (
    <CascadeMenu anchor={anchor} width={300} onClose={onClose} label={t.exportArtboard}>
      {png(1)}
      {png(2)}
      <MenuItem label={t.exportPdf} onSelect={() => onExport("pdf")}>
        {pdfAbout}
      </MenuItem>
      <MenuItem label={t.exportHtml} onSelect={() => onExport("html")}>
        {t.exportHtmlAbout}
      </MenuItem>
      <MenuSeparator />
      <MenuItem label={t.exportAllPdf} onSelect={() => onExport("allPdf")}>
        {allAbout}
      </MenuItem>
      <MenuItem label={t.exportAllPng} onSelect={() => onExport("allPng")}>
        {t.allPngAbout.replace("{count}", String(pageBoards))}
      </MenuItem>
      <MenuItem label={t.exportSelectedPdf} disabled={selectedCount < 2} reason={t.exportSelectedAbout} onSelect={() => onExport("selectedPdf")}>
        {selectedCount >= 2 ? t.inCanvasOrder.replace("{count}", String(selectedCount)) : undefined}
      </MenuItem>
      <MenuSeparator />
      <MenuItem label={t.exportProject} onSelect={() => onExport("project")}>
        {t.exportProjectAbout}
      </MenuItem>
    </CascadeMenu>
  );
}
