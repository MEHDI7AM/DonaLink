import { describe, expect, it } from "vitest";
import { addDays, endOfMonth, endOfWeek, isISODate, weekdayOf } from "@/lib/dates";
import { departmentFromPostal, formatDistance, geocodeOffline, haversineKm, snapToGrid } from "@/lib/geo";
import { canTransition, conditionMeets } from "@/lib/constants";
import { compatibleSlots, describeWeekdays, fitsDonor, intersect, subtract, type OrgRule, type Window } from "@/lib/scheduling";
import { matchDonation, scoreAgainstNeed, type MatchContext, type MatchDonation, type MatchNeed } from "@/lib/matching";

describe("dates", () => {
  it("computes weekdays and ranges without timezone drift", () => {
    expect(weekdayOf("2027-01-04")).toBe(1); // Monday
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(endOfWeek("2027-01-04")).toBe("2027-01-10");
    expect(endOfMonth("2027-02-10")).toBe("2027-02-28");
    expect(isISODate("2027-02-30")).toBe(false);
    expect(isISODate("2027-02-28")).toBe(true);
  });
});

describe("geo", () => {
  it("haversine: Savenay → Nantes is about 31 km", () => {
    const d = haversineKm(47.3592, -1.9419, 47.2184, -1.5536);
    expect(d).toBeGreaterThan(29);
    expect(d).toBeLessThan(34);
  });
  it("maps postal codes to départements, including Corsica and overseas", () => {
    expect(departmentFromPostal("44260")).toBe("44");
    expect(departmentFromPostal("20000")).toBe("2A");
    expect(departmentFromPostal("20200")).toBe("2B");
    expect(departmentFromPostal("97400")).toBe("974");
    expect(departmentFromPostal("abcde")).toBeNull();
  });
  it("offline geocoder finds towns, tolerates accents/case and falls back to the département", () => {
    expect(geocodeOffline("44260", "Savenay")?.precision).toBe("town");
    expect(geocodeOffline("44000", "NANTES")?.label).toBe("Nantes");
    expect(geocodeOffline("44500", "La Baule")?.label).toBe("La Baule-Escoublac");
    expect(geocodeOffline("44999", "Nowhereville")?.precision).toBe("department");
    expect(geocodeOffline(null, null)).toBeNull();
  });
  it("snapping is irreversible: nearby points collapse to the same cell", () => {
    const a = snapToGrid(47.3592, -1.9419);
    const b = snapToGrid(47.3601, -1.9423);
    expect(a).toEqual(b);
  });
  it("formats distances", () => {
    expect(formatDistance(0.4)).toBe("< 1 km");
    expect(formatDistance(3.46)).toBe("3.5 km");
    expect(formatDistance(31.2)).toBe("31 km");
    expect(formatDistance(12, true)).toBe("≈ 12 km");
  });
});

describe("request state machine", () => {
  it("allows the intended flow and blocks the rest", () => {
    expect(canTransition("pending", "accepted")).toBe(true);
    expect(canTransition("pending", "negotiation")).toBe(true);
    expect(canTransition("accepted", "collection_scheduled")).toBe(true);
    expect(canTransition("collection_scheduled", "completed")).toBe(true);
    expect(canTransition("pending", "completed")).toBe(false); // cannot skip agreeing a date
    expect(canTransition("rejected", "accepted")).toBe(false);
    expect(canTransition("completed", "cancelled")).toBe(false);
  });
  it("orders conditions", () => {
    expect(conditionMeets("excellent", "good")).toBe(true);
    expect(conditionMeets("fair", "good")).toBe(false);
    expect(conditionMeets("for_parts", "for_parts")).toBe(true);
  });
});

describe("interval maths", () => {
  it("intersects and subtracts", () => {
    expect(intersect([[540, 720]], [[600, 900]])).toEqual([[600, 720]]);
    expect(intersect([[540, 600]], [[600, 900]])).toEqual([]);
    expect(subtract([[540, 1020]], [[720, 780]])).toEqual([
      [540, 720],
      [780, 1020],
    ]);
  });
  it("describes weekdays", () => {
    expect(describeWeekdays([1, 2, 3, 4, 5])).toBe("Mon–Fri");
    expect(describeWeekdays([6, 0])).toBe("Weekends");
    expect(describeWeekdays([3, 1])).toBe("Mon, Wed");
    expect(describeWeekdays(null)).toBe("Every day");
  });
});

describe("scheduling", () => {
  // Monday 4 Jan 2027
  const today = "2027-01-04";
  const donorWeekdays: Window = { dateStart: "2027-01-04", dateEnd: "2027-01-15", weekdays: [1, 2, 3, 4, 5], timeStart: "09:00", timeEnd: "16:00" };

  it('"every weekday between 9 AM and 4 PM" intersected with recipient Tue/Thu mornings', () => {
    const rules: OrgRule[] = [{ kind: "available", dateStart: null, dateEnd: null, weekdays: [2, 4], timeStart: "08:00", timeEnd: "12:00" }];
    const slots = compatibleSlots({
      windows: [donorWeekdays], flexible: false, availableFrom: null, deadline: "2027-01-15", recipientRules: rules, from: today,
    });
    expect(slots.map((s) => s.date)).toEqual(["2027-01-05", "2027-01-07", "2027-01-12", "2027-01-14"]);
    expect(slots[0]).toEqual({ date: "2027-01-05", start: "09:00", end: "12:00" });
  });

  it("respects the collection deadline ('25 chairs before January 15')", () => {
    const slots = compatibleSlots({
      windows: [{ ...donorWeekdays, dateEnd: "2027-03-01" }], flexible: false, availableFrom: null, deadline: "2027-01-15",
      recipientRules: [], from: today,
    });
    expect(slots.at(-1)?.date).toBe("2027-01-15");
    expect(slots.every((s) => s.date <= "2027-01-15")).toBe(true);
  });

  it("subtracts recipient unavailable periods, including part-day blocks", () => {
    const rules: OrgRule[] = [
      { kind: "unavailable", dateStart: "2027-01-05", dateEnd: "2027-01-06", weekdays: null, timeStart: null, timeEnd: null },
      { kind: "unavailable", dateStart: "2027-01-07", dateEnd: "2027-01-07", weekdays: null, timeStart: "09:00", timeEnd: "13:00" },
    ];
    const slots = compatibleSlots({
      windows: [donorWeekdays], flexible: false, availableFrom: null, deadline: null, recipientRules: rules, from: today, horizonDays: 4,
    });
    expect(slots.map((s) => `${s.date} ${s.start}-${s.end}`)).toEqual(["2027-01-04 09:00-16:00", "2027-01-07 13:00-16:00", "2027-01-08 09:00-16:00"]);
  });

  it("returns nothing when there is no overlap, and flags soft-checks", () => {
    const rules: OrgRule[] = [{ kind: "available", dateStart: null, dateEnd: null, weekdays: [6], timeStart: null, timeEnd: null }];
    const none = compatibleSlots({ windows: [donorWeekdays], flexible: false, availableFrom: null, deadline: null, recipientRules: rules, from: today });
    expect(none).toEqual([]);
    expect(fitsDonor({ date: "2027-01-05", start: "10:00", end: "12:00" }, { windows: [donorWeekdays], flexible: false, availableFrom: null, deadline: null })).toBe(true);
    expect(fitsDonor({ date: "2027-01-05", start: "15:00", end: "17:00" }, { windows: [donorWeekdays], flexible: false, availableFrom: null, deadline: null })).toBe(false);
  });
});

describe("matching — the recyclerie scenario from the brief", () => {
  const today = "2027-01-04";
  const ancestors = new Map<string, string[]>([
    ["chairs", ["chairs", "furniture"]],
    ["tables", ["tables", "furniture"]],
    ["furniture", ["furniture"]],
  ]);
  const ctx = (needs: MatchNeed[], extra: Partial<MatchContext> = {}): MatchContext => ({
    needs,
    preferredCategoryIds: [],
    defaultRadiusKm: 50,
    canCollectThemselves: true,
    availabilityRules: [],
    ancestors,
    categoryNames: new Map([["chairs", "Chairs"], ["furniture", "Furniture"], ["tables", "Tables"]]),
    today,
    ...extra,
  });
  const need: MatchNeed = { id: "n1", title: "15 functional chairs", categoryId: "chairs", quantity: 15, minCondition: "good", radiusKm: 30, deadline: null, transport: "none" };
  const donation = (over: Partial<MatchDonation> = {}, itemOver: Partial<MatchDonation["items"][number]> = {}): MatchDonation => ({
    items: [{ id: "i1", name: "Office chairs", categoryId: "chairs", categoryName: "Chairs", unit: "piece(s)", qtyAvailable: 25, condition: "good", functionalStatus: "fully_functional", ...itemOver }],
    distanceKm: 12,
    services: [],
    availability: { windows: [], flexible: true, availableFrom: null, deadline: null },
    ...over,
  });

  it("ranks an ideal donor as an excellent match and explains why", () => {
    const r = scoreAgainstNeed(donation(), need, ctx([need]))!;
    expect(r.level).toBe("excellent");
    expect(r.score).toBeGreaterThanOrEqual(90);
    const text = r.reasons.map((x) => x.text).join(" | ");
    expect(text).toContain("25 piece(s) available — you need 15");
    expect(text).toContain("inside your 30 km");
    expect(text).toContain("Fully functional");
  });

  it("quantity caps the level: covering the whole need is excellent, ≥ half is good, less is partial", () => {
    const enough = scoreAgainstNeed(donation({}, { qtyAvailable: 15 }), need, ctx([need]))!;
    const most = scoreAgainstNeed(donation({}, { qtyAvailable: 9 }), need, ctx([need]))!;
    const few = scoreAgainstNeed(donation({}, { qtyAvailable: 6 }), need, ctx([need]))!;
    expect(enough.level).toBe("excellent");
    expect(most.level).toBe("good");
    expect(few.level).toBe("partial");
    expect(few.reasons.some((x) => x.tone === "warn" && x.text.includes("Only 6"))).toBe(true);
  });

  it("adds up several lots of the same category in one donation", () => {
    const d = donation({}, { qtyAvailable: 8 });
    d.items.push({ ...d.items[0], id: "i2", name: "Folding chairs", qtyAvailable: 9 });
    const r = scoreAgainstNeed(d, need, ctx([need]))!;
    expect(r.level).toBe("excellent");
    expect(r.reasons.map((x) => x.text).join(" ")).toContain("17 piece(s) available");
  });

  it("penalises distance beyond the radius unless the donor can deliver", () => {
    const far = scoreAgainstNeed(donation({ distanceKm: 80 }), need, ctx([need]))!;
    const farDelivery = scoreAgainstNeed(donation({ distanceKm: 80, services: ["delivery_to_recipient"] }), need, ctx([need]))!;
    expect(far.reasons.some((x) => x.tone === "bad" && x.text.includes("outside your 30 km"))).toBe(true);
    expect(far.level).not.toBe("excellent");
    expect(farDelivery.score).toBeGreaterThan(far.score);
  });

  it("flags a condition below the recipient's minimum", () => {
    const r = scoreAgainstNeed(donation({}, { condition: "needs_repair" }), need, ctx([need]))!;
    expect(r.level).not.toBe("excellent");
    expect(r.reasons.some((x) => x.text.includes("below your minimum"))).toBe(true);
  });

  it("does not match a different category, but matches via a parent category need", () => {
    const tables = donation({}, { categoryId: "tables", categoryName: "Tables" });
    expect(scoreAgainstNeed(tables, need, ctx([need]))).toBeNull();
    const broad: MatchNeed = { ...need, id: "n2", title: "Any furniture", categoryId: "furniture" };
    expect(scoreAgainstNeed(tables, broad, ctx([broad]))).not.toBeNull();
  });

  it("requires transport when the need says so", () => {
    const needTransport: MatchNeed = { ...need, transport: "required" };
    const without = scoreAgainstNeed(donation(), needTransport, ctx([needTransport]))!;
    const withT = scoreAgainstNeed(donation({ services: ["transport_by_donor"] }), needTransport, ctx([needTransport]))!;
    expect(without.reasons.some((x) => x.tone === "bad")).toBe(true);
    expect(withT.level).toBe("excellent");
  });

  it("picks the best need and falls back to preferred categories", () => {
    const worse: MatchNeed = { ...need, id: "n3", title: "100 chairs", quantity: 100 };
    expect(matchDonation(donation(), ctx([worse, need]))!.needId).toBe("n1");
    const fallback = matchDonation(donation(), ctx([], { preferredCategoryIds: ["furniture"] }))!;
    expect(fallback.level).toBe("partial");
    expect(fallback.needId).toBeNull();
    expect(matchDonation(donation(), ctx([]))).toBeNull();
  });
});
