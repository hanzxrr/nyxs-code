// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PlanUsageRing } from "@/components/sidebar/PlanUsageRing";
import type { PlanUsage } from "@/lib/claudeCode";

const usage = { subscription: "Max", limits: [{ kind: "weekly", utilization: 80, resetsAt: null }] } as unknown as PlanUsage;
const cached = () => usage;
const load = async () => usage;

/** The ring's right edge, in a sidebar whose left edge is at 0; the popover is 288px wide. */
let ringRight = 0;

beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.tagName === "ASIDE") return { left: 0 } as DOMRect;
    if (this.querySelector(":scope > button[aria-haspopup]")) return { right: ringRight } as DOMRect;
    return {} as DOMRect;
  };
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute("role") === "dialog" ? 288 : 0;
    },
  });
});
afterEach(cleanup);

function openAt(right: number) {
  ringRight = right;
  render(
    <aside>
      <PlanUsageRing load={load} cached={cached} />
    </aside>,
  );
  fireEvent.click(screen.getByRole("button"));
  return screen.getByRole("dialog");
}

describe("PlanUsageRing", () => {
  it("opens leftwards from the ring when the sidebar has room", () => {
    expect(openAt(400).style.right).toBe("0px");
  });

  it("starts at the sidebar's edge and goes right when the sidebar is narrow", () => {
    // 200 - 288 would start 88px past the edge; it starts 8px inside it instead.
    expect(openAt(200).style.right).toBe("-96px");
  });
});
