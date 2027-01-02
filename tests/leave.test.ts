import assert from "node:assert/strict";
import test from "node:test";
import { balanceFor, readRule, requestError, ruleError, sameRule, type LeaveBalance } from "../src/lib/leave-rules";
import { calendarApplies } from "../src/lib/holiday-rules";

const vacation: LeaveBalance = { id: 1, name: "พักร้อน", code: "VL", used: 2, pending: 1, base: 6, rule: { mode: "default" } };
const custom = (days: number) => ({ mode: "custom" as const, days });

test("missing override follows current organization quota and reserves pending leave", () => {
  assert.equal(balanceFor(vacation).remaining, 3);
  assert.equal(balanceFor({ ...vacation, base: 8 }).remaining, 5);
  assert.equal(requestError(vacation, 3), null);
  assert.ok(requestError(vacation, 3.5));
});

test("explicit zero denies requests even if company quota is unlimited", () => {
  const row = { ...vacation, used: 0, pending: 0, base: null };
  assert.equal(requestError(row, 1), null);
  assert.equal(ruleError(row, custom(0)), null);
  assert.ok(requestError({ ...row, rule: readRule("VL", "0.0") }, 0.5));
  assert.equal(readRule("VL", undefined).mode, "default");
  assert.equal(readRule("VL", null).mode, "unlimited");
  assert.equal(requestError({ ...vacation, rule: readRule("VL", null) }, 50), null);
});

test("half-day override remains independent from organization changes", () => {
  const v = { ...vacation, rule: custom(3.5), base: 12 };
  assert.equal(balanceFor(v).remaining, 0.5);
  assert.equal(requestError(v, 0.5), null);
  assert.ok(requestError(v, 1));
  assert.equal(balanceFor(v, { mode: "default" }).remaining, 9);
  assert.ok(sameRule(v.rule, readRule("VL", "3.5")));
  assert.ok(!sameRule(v.rule, custom(4)));
});

test("reducing below approved plus pending, including by reset, is rejected", () => {
  assert.equal(ruleError(vacation, custom(3)), null);
  assert.ok(ruleError(vacation, custom(2.5)));
  assert.ok(ruleError({ ...vacation, base: 1 }, { mode: "default" }));
  assert.ok(ruleError(vacation, { mode: "calendar" }));
  for (const n of [-1, 3.2, 367, NaN, Infinity]) assert.ok(ruleError(vacation, custom(n)));
});

test("annual holiday settings never turn the company calendar into unlimited PH requests", () => {
  const b = { ...vacation, code: "PH", base: null };
  assert.equal(readRule("PH", null).mode, "calendar");
  assert.ok(requestError(b, 1));
  assert.ok(ruleError(b, { mode: "unlimited" }));
  assert.ok(ruleError(b, { mode: "calendar" }));
  assert.ok(ruleError(b, custom(13.5)));
  assert.equal(ruleError(b, custom(13)), null);
  assert.equal(balanceFor(b, custom(13)).remaining, 10);
  const years = new Map([[2026, 15], [2027, null]]);
  assert.equal(calendarApplies("2026-12-31", "cal", years), false);
  assert.equal(calendarApplies("2027-01-01", "quota", years), true);
  assert.equal(calendarApplies("2028-01-01", "quota", years), false);
});
