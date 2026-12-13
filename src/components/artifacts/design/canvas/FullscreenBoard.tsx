import { MAIN_BOARD_ID } from "@/lib/artifacts/design/model";
import { ArtboardFrame } from "../ArtboardFrame";
import type { DesignScope } from "./scope";

/** An artboard playing on the whole screen. */
export function FullscreenBoard({ fullscreen, allBoards, fullRef, artifactId, nonces }: Pick<DesignScope, "fullscreen" | "allBoards" | "fullRef" | "artifactId" | "nonces">) {
  return (
    <>
      {fullscreen && (() => {
        const b = allBoards.find((x) => x.board.id === fullscreen)?.board;
        if (!b) return null;
        return (
          <div ref={fullRef} className="fixed inset-0 z-[300] flex items-center justify-center bg-black">
            <div style={{ width: b.w, height: b.h, maxWidth: "100vw", maxHeight: "100vh" }} className="bg-white">
              <ArtboardFrame artifactId={artifactId} item={b} nonce={nonces[b.source === "main" ? MAIN_BOARD_ID : b.id] ?? 0} tool="play" inert={false} frameKey={`${b.id}@full`} />
            </div>
          </div>
        );
      })()}
    </>
  );
}
