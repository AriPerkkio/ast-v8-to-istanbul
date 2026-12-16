import { createCoverageMap } from "@vitest/istanbul-lib-coverage";
import { describe, expect, test as baseTest, vi } from "vitest";

import convert from "../src/index";
import { assertCoverage, parse, test } from "./utils";

vi.mock(import("node:os"), async (importOg) => ({
  ...(await importOg()),
  EOL: "\n",
}));

test("ignore file", async ({ actual, expected }) => {
  expect(actual).toMatchInlineSnapshot(`{}`);

  expect(actual).toEqual(expected);
});

test("ignore next", async ({ actual, expected }) => {
  expect(actual).toMatchInlineSnapshot(`
    {
      "branches": "3/4 (75%)",
      "functions": "4/5 (80%)",
      "lines": "11/13 (84.61%)",
      "statements": "11/13 (84.61%)",
    }
  `);

  assertCoverage(actual, expected);
});

test("ignore if else", async ({ actual, expected }) => {
  expect(actual).toMatchInlineSnapshot(`
    {
      "branches": "2/2 (100%)",
      "functions": "2/2 (100%)",
      "lines": "9/9 (100%)",
      "statements": "9/9 (100%)",
    }
  `);

  assertCoverage(actual, expected);
});

test("ignore try catch", async ({ actual, expected }) => {
  expect(actual).toMatchInlineSnapshot(`
    {
      "branches": "0/0 (100%)",
      "functions": "2/2 (100%)",
      "lines": "7/8 (87.5%)",
      "statements": "7/8 (87.5%)",
    }
  `);

  assertCoverage(actual, expected);
});

test("ignore start stop", async ({ actual, __fixture }) => {
  expect(actual).toMatchInlineSnapshot(`
    {
      "branches": "0/0 (100%)",
      "functions": "1/2 (50%)",
      "lines": "3/4 (75%)",
      "statements": "3/4 (75%)",
    }
  `);

  expect({ code: __fixture.sources, lines: actual.getLineCoverage() }).toMatchInlineSnapshot(`
    [
      "  return "uncovered";",
      "  return "covered";",
      "covered();",
      "covered2();",
    ]
  `);
});

test("ignore next lines", async ({ actual, __fixture }) => {
  expect(actual).toMatchInlineSnapshot(`
    {
      "branches": "2/4 (50%)",
      "functions": "1/1 (100%)",
      "lines": "5/6 (83.33%)",
      "statements": "5/6 (83.33%)",
    }
  `);

  expect({ code: __fixture.sources, lines: actual.getLineCoverage() }).toMatchInlineSnapshot(`
        [
          "  const out: string[] = [];",
          "  if (options.enabled) {",
          "  if (options.enabled) {",
          "    out.push("uncovered");",
          "  return out;",
          "run({ enabled: false });",
        ]
      `);
});

describe("class methods", () => {
  test.override({ ignoreClassMethods: ["excluded"] });

  test("ignore class methods", async ({ actual, expected }) => {
    expect(actual).toMatchInlineSnapshot(`
      {
        "branches": "0/0 (100%)",
        "functions": "3/4 (75%)",
        "lines": "8/9 (88.88%)",
        "statements": "8/9 (88.88%)",
      }
    `);

    assertCoverage(actual, expected);
  });
});

describe("ignore hints without source maps", () => {
  async function getBranchMap(code: string) {
    const data = await convert({
      code,
      ast: parse(code),
      coverage: { functions: [], url: import.meta.url },
      sourceMap: undefined,
    });

    const coverageMap = createCoverageMap(data);
    const fileCoverage = coverageMap.fileCoverageFor(coverageMap.files()[0]);

    return Object.values(fileCoverage.branchMap).map((branch) => ({
      type: branch.type,
      line: branch.loc.start.line,
      locations: branch.locations.length,
    }));
  }

  baseTest("ignored if-consequents without else are separate branches", async () => {
    const branches = await getBranchMap(`\
function run(a) {
  /* istanbul ignore if */ if (a) a++;
  /* istanbul ignore if */ if (!a) a++;
}
`);

    expect(branches).toStrictEqual([
      { type: "if", line: 2, locations: 1 },
      { type: "if", line: 3, locations: 1 },
    ]);
  });

  baseTest("ignore next before parenthesized operand of logical expression", async () => {
    const branches = await getBranchMap(`\
function run(a, b, c) {
  return a || /* istanbul ignore next */ (b && c);
}
`);

    expect(branches).toStrictEqual([{ type: "binary-expr", line: 2, locations: 1 }]);
  });
});
