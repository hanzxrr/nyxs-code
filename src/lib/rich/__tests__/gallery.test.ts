import { expect, it } from "vitest";
import { imagesOnly, withGalleries } from "../gallery";

it("sees a stretch that is only pictures", () => {
  expect(imagesOnly("![Uno](a.png)\n![Dos](<C:/mis fotos/b.png>)")).toEqual([
    { alt: "Uno", src: "a.png" },
    { alt: "Dos", src: "C:/mis fotos/b.png" },
  ]);
  expect(imagesOnly("Mira: ![Uno](a.png)")).toBeNull();
  expect(imagesOnly("![Uno](a.png) y esto")).toBeNull();
});

it("joins pictures that follow one another, and leaves one alone as it was", () => {
  expect(withGalleries(["Antes", "![1](a.png)", "![2](b.png)\n![3](c.png)", "Después", "![4](d.png)"])).toEqual([
    "Antes",
    [
      { alt: "1", src: "a.png" },
      { alt: "2", src: "b.png" },
      { alt: "3", src: "c.png" },
    ],
    "Después",
    "![4](d.png)",
  ]);
});
