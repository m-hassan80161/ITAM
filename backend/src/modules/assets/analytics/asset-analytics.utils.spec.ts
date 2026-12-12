import {
  ageBucketRanges, buildAssetSql, buildAssetWhere, classifyAge, createdAtRange, csvCell, deriveStatus, percent,
} from "./asset-analytics.utils";

describe("asset analytics utils", () => {
  const now = new Date("2026-06-15T12:00:00.000Z");

  it("derives mutually exclusive statuses", () => {
    expect(deriveStatus({ retiredAt: new Date(), employeeId: "e1" })).toBe("RETIRED");
    expect(deriveStatus({ retiredAt: null, employeeId: "e1" })).toBe("ASSIGNED");
    expect(deriveStatus({ retiredAt: null, employeeId: null })).toBe("AVAILABLE");
  });

  it("computes percentages safely", () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(5, 0)).toBe(0);
  });

  it("builds an inclusive date range for date-only values", () => {
    const range = createdAtRange({ from: "2026-01-01", to: "2026-01-31" });
    expect(range?.gte?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(range?.lte?.toISOString()).toBe("2026-01-31T23:59:59.999Z");
    expect(createdAtRange({})).toBeUndefined();
  });

  it("maps filters to a Prisma where clause", () => {
    expect(buildAssetWhere({})).toEqual({});
    const where = buildAssetWhere({ type: "PC", branch: "North", department: "IT", employeeId: "e1", status: "ASSIGNED", from: "2026-01-01" });
    expect(where.AND).toEqual(expect.arrayContaining([
      { type: "PC" }, { branch: "North" }, { department: "IT" }, { employeeId: "e1" },
      { retiredAt: null, employeeId: { not: null } },
      { createdAt: { gte: new Date("2026-01-01") } },
    ]));
    expect(buildAssetWhere({ status: "RETIRED" }).AND).toEqual([{ retiredAt: { not: null } }]);
    expect(buildAssetWhere({ status: "AVAILABLE" }).AND).toEqual([{ retiredAt: null, employeeId: null }]);
  });

  it("builds parameterised SQL without inlining values", () => {
    const sql = buildAssetSql({ branch: "x'; DROP TABLE \"TrackedAsset\";--", status: "RETIRED" });
    expect(sql.sql).toContain('"branch" = ?');
    expect(sql.sql).not.toContain("DROP");
    expect(sql.values).toContain("x'; DROP TABLE \"TrackedAsset\";--");
    expect(buildAssetSql({}).sql).toBe("");
  });

  it("classifies asset age into non-overlapping buckets from the registration date", () => {
    const at = (years: number, extraDays = 0) => {
      const date = new Date(now);
      date.setUTCFullYear(date.getUTCFullYear() - years);
      date.setUTCDate(date.getUTCDate() - extraDays);
      return date;
    };
    expect(classifyAge(at(0, 10), now)).toBe("UNDER_1");
    expect(classifyAge(at(1, 0), now)).toBe("1_TO_3");
    expect(classifyAge(at(2), now)).toBe("1_TO_3");
    expect(classifyAge(at(3), now)).toBe("3_TO_5");
    expect(classifyAge(at(5), now)).toBe("OVER_5");
    expect(classifyAge(at(9), now)).toBe("OVER_5");
    const ranges = ageBucketRanges(now);
    expect(ranges.OVER_5.gt).toBeUndefined();
  });

  it("escapes CSV cells and neutralises formulas", () => {
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell("=SUM(A1)")).toBe("\"'=SUM(A1)\"");
    expect(csvCell(null)).toBe('""');
  });
});
