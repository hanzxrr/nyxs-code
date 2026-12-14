// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { followPointer, releaseHover } from "@/lib/pagePointer";

afterEach(cleanup);

it("tells what was under the mouse that it left, its parents too", () => {
  const left = vi.fn();
  const { getByRole } = render(<div onMouseLeave={left}><button type="button">Pick</button></div>);
  const button = getByRole("button");
  fireEvent.mouseEnter(button);
  const doc = { querySelectorAll: () => [button.parentElement, button] } as unknown as Document;
  releaseHover(doc);
  expect(left).toHaveBeenCalledTimes(1);
});

it("ignores a hover made up where the mouse was last, until it really comes back", () => {
  const entered = vi.fn();
  const { getByRole } = render(<button type="button" onMouseEnter={entered}>Text</button>);
  const button = getByRole("button");
  const left = followPointer();
  fireEvent.mouseDown(document.body, { clientX: 50, clientY: 60 });
  left();
  fireEvent.mouseOver(button, { clientX: 50, clientY: 60 });
  expect(entered).not.toHaveBeenCalled();
  fireEvent.mouseOver(button, { clientX: 51, clientY: 60 });
  expect(entered).toHaveBeenCalledTimes(1);
});
