// @vitest-environment node
// The mock's client labels follow capp-backend's rules.
import { describe, expect, it } from "vitest";
import { applyLabels, checkLabels, filterOf } from "../mock-server/labels";

const sel = (...f: string[]) => filterOf(new URLSearchParams(f.map((v) => ["filter", v])));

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

  it("filters on labels by exact match, every ?filter= at once", () => {
    const l = { "studio.rcs.dana.io/app": "shop", tier: "web" };
    expect(filterOf(new URLSearchParams())).toBeUndefined();
    expect(sel("labels.studio.rcs.dana.io/app=shop")!(l)).toBe(true);
    expect(sel("labels.studio.rcs.dana.io/app=cart")!(l)).toBe(false);
    expect(sel("labels.studio.rcs.dana.io/app=shop", "labels.tier=web")!(l)).toBe(true);
    expect(sel("labels.studio.rcs.dana.io/app=shop", "labels.tier=db")!(l)).toBe(false);
    expect(sel("labels.studio.rcs.dana.io/app=shop")!(undefined)).toBe(false);
  });

  it("refuses what capp-backend refuses", () => {
    expect(() => sel("labels.studio.rcs.dana.io/app")).toThrow(/invalid filter .*want "<field>=<value>"/);
    expect(() => sel("name=shop")).toThrow(/cannot filter on "name"/);
    expect(() => sel("labels.a=b", "labels.a=c")).toThrow(/filtered on twice/);
  });
});
