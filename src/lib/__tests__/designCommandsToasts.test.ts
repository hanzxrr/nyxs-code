import { describe, expect, it, vi } from "vitest";
import { createCommands } from "@/components/artifacts/design/commands";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

function commands(textOpen: boolean) {
  const toast = vi.fn();
  const cmd = createCommands({
    artifactId: "d1",
    doc: () => null,
    pageId: () => "p1",
    sel: () => ({ items: ["n1"], el: null }),
    setSel: () => {},
    toast,
    t,
    viewCenter: () => ({ x: 0, y: 0 }),
    textOpen: () => textOpen,
  });
  return { cmd, toast };
}

describe("the design editor's commands", () => {
  it("wait while a text box is open, and say so", async () => {
    const { cmd, toast } = commands(true);
    for (const run of [cmd.del, cmd.cut, cmd.duplicate, cmd.group, cmd.pasteProps]) await run();
    expect(toast).toHaveBeenCalledTimes(5);
    expect(toast).toHaveBeenLastCalledWith(t.textBoxOpen);
  });

  it("say nothing was copied when copying a piece's properties fails", async () => {
    const { cmd, toast } = commands(false);
    await cmd.copyProps();
    expect(toast).not.toHaveBeenCalledWith(t.propertiesCopied);
  });
});
