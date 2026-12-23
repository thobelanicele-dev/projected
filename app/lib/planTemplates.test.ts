import { describe, expect, it } from "vitest";
import { PLAN_TEMPLATES } from "./planTemplates";

const textOf = (t: (typeof PLAN_TEMPLATES)[number]) => [t.title, t.description, ...Object.values(t.guide)].join(" ");

describe("planner templates", () => {
  it("uses no trading jargon", () => {
    for (const t of PLAN_TEMPLATES) {
      expect(textOf(t)).not.toMatch(/breakout|breakdown|fakeout|support|resistance|swing|retest|\blong\b|\bshort\b|range|session|candle|bullish|bearish/i);
    }
  });

  it("never names a market or a price, so it can't read as a trade tip", () => {
    for (const t of PLAN_TEMPLATES) expect(textOf(t)).not.toMatch(/\d|[A-Z]{3}\/?[A-Z]{3}|gold|bitcoin/);
  });

  it("offers as many ways to sell as to buy", () => {
    const buys = PLAN_TEMPLATES.filter((t) => t.direction === "long").length;
    expect(buys * 2).toBe(PLAN_TEMPLATES.length);
    expect(new Set(PLAN_TEMPLATES.map((t) => t.id)).size).toBe(PLAN_TEMPLATES.length);
  });
});
