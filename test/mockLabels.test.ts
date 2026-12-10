// @vitest-environment node
// The mock's client labels follow capp-backend's rules.
import { describe, expect, it } from "vitest";
import { applyLabels, checkLabels, selectorOf } from "../mock-server/labels";

const sel = (s: string) => selectorOf(new URLSearchParams({ labelSelector: s }));

describe("mock client labels", () => {
  it("accepts only the client prefixes", () => {
    expect(() => checkLabels({ "studio.rcs.dana.io/app": "shop" })).not.toThrow();
    expect(() => checkLabels(undefined)).not.toThrow();
    expect(() => checkLabels({ "dana.io/capp-managed": "true" })).toThrow(/clients may only set/);
  });

  it("an update without labels keeps them; with labels, the prefixed ones are replaced", () => {
    const cur = { "dana.io/capp-managed": "true", "studio.rcs.dana.io/app": "shop" };
    expect(applyLabels(cur, undefined)).toBe(cur);
    expect(applyLabels(cur, { "studio.rcs.dana.io/app": "cart" })).toEqual({ "dana.io/capp-managed": "true", "studio.rcs.dana.io/app": "cart" });
    expect(applyLabels(cur, {})).toEqual({ "dana.io/capp-managed": "true" });
    expect(applyLabels({ "studio.rcs.dana.io/app": "shop" }, {})).toBeUndefined();
  });

  it("selects by equality, inequality and existence", () => {
    const l = { "studio.rcs.dana.io/app": "shop", tier: "web" };
    expect(selectorOf(new URLSearchParams())).toBeUndefined();
    expect(sel("studio.rcs.dana.io/app=shop")!(l)).toBe(true);
    expect(sel("studio.rcs.dana.io/app==cart")!(l)).toBe(false);
    expect(sel("tier!=db,studio.rcs.dana.io/app")!(l)).toBe(true);
    expect(sel("!tier")!(l)).toBe(false);
    expect(sel("studio.rcs.dana.io/app=shop")!(undefined)).toBe(false);
    expect(() => sel("a=b=c")).toThrow(/invalid labelSelector/);
  });
});
