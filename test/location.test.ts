import { type EncodedSourceMap, TraceMap } from "@jridgewell/trace-mapping";
import { describe, test, expect } from "vitest";
import { createEmptySourceMap, Locator } from "../src/location";

const code = `\
function sum(a, b) {
  return a + b;
}
Object.defineProperty(__vite_ssr_exports__, "sum", { enumerable: true, configurable: true, get(){ return sum }});
function subtract(a, b) {
  return a - b;
}
Object.defineProperty(__vite_ssr_exports__, "subtract", { enumerable: true, configurable: true, get(){ return subtract }});
function multiply(a, b) {
  return a * b;
}
Object.defineProperty(__vite_ssr_exports__, "multiply", { enumerable: true, configurable: true, get(){ return multiply }});
function remainder(a, b) {
  return a % b;
}
Object.defineProperty(__vite_ssr_exports__, "remainder", { enumerable: true, configurable: true, get(){ return remainder }});
`;
const map = new TraceMap(createEmptySourceMap("example.js", code));

test("offsetToNeedle picks correct positions", () => {
  const locator = new Locator(code, map, "");

  expect({
    start: locator.offsetToNeedle(0),
    end: locator.offsetToNeedle(38),
  }).toEqual({
    start: { line: 1, column: 0 },
    end: { line: 3, column: 1 },
  });

  expect({
    start: locator.offsetToNeedle(153),
    end: locator.offsetToNeedle(196),
  }).toEqual({
    start: { line: 5, column: 0 },
    end: { line: 7, column: 1 },
  });

  expect({
    start: locator.offsetToNeedle(321),
    end: locator.offsetToNeedle(364),
  }).toEqual({
    start: { line: 9, column: 0 },
    end: { line: 11, column: 1 },
  });

  expect({
    start: locator.offsetToNeedle(489),
    end: locator.offsetToNeedle(533),
  }).toEqual({
    start: { line: 13, column: 0 },
    end: { line: 15, column: 1 },
  });
});

test("bug repro #1", () => {
  const code = `\
// test/fixtures/function-declaration/sources.ts
function sum(a, b) {
  return a + b;
}
  `;
  const locator = new Locator(code, new TraceMap(createEmptySourceMap("example.js", code)), "");

  expect({
    start: locator.offsetToNeedle(58),
    end: locator.offsetToNeedle(61),
  }).toEqual({
    start: { line: 2, column: 9 },
    end: { line: 2, column: 12 },
  });
});

test("windows end-of-line", () => {
  const code = `\
// test/fixtures/function-declaration/sources.ts
function sum(a, b) {
  return a + b;
}
    `
    .split("\n")
    .join("\r\n");

  const locator = new Locator(code, new TraceMap(createEmptySourceMap("example.js", code)), "");

  const start = code.indexOf("sum");
  const end = start + "sum".length;

  expect(locator.offsetToNeedle(start)).toEqual({ line: 2, column: 9 });
  expect(locator.offsetToNeedle(end)).toEqual({ line: 2, column: 12 });
});

test("getLoc returns mapped location for positions without end mapping", () => {
  const code = `\
export function isEven(a: number) {
  return a % 2 === 0
}

export function isOdd(a: number) {
  return !isEven(a)
}
`;
  const map = {
    version: 3 as const,
    mappings:
      "AAAA,OAAO,SAAS,OAAO,GAAW;AAChC,QAAO,IAAI,MAAM;;AAGnB,OAAO,SAAS,MAAM,GAAW;AAC/B,QAAO,CAAC,OAAO,EAAE",
    sources: ["even.ts"],
    names: [],
  };

  const locator = new Locator(code, new TraceMap(map), "");

  expect(locator.getLoc({ start: 25, end: 50 })).toEqual({
    start: {
      filename: "even.ts",
      line: 1,
      column: 23,
    },
    end: {
      source: "even.ts",
      filename: "even.ts",
      line: 2,
      column: 15,
      name: null,
    },
  });
});

describe("getLoc end mapping", () => {
  // `file.ts` transformed by OXC, its source map maps only the starts of the tokens
  const original = `interface Props {
  wide?: boolean
  narrow?: boolean
}

export function className(props: Props, isDesktop: boolean) {
  return (props.wide || isDesktop) && !props.narrow && 'ds--wide'
}

export const spaced = sum(  1,  2  )
`;
  const generated = `export function className(props, isDesktop) {
\treturn (props.wide || isDesktop) && !props.narrow && "ds--wide";
}
export const spaced = sum(1, 2);
`;
  const sourceMap: EncodedSourceMap = {
    version: 3,
    file: "file.js",
    sources: ["file.ts"],
    sourcesContent: [original],
    names: [],
    mappings:
      "AAKA,OAAO,SAAS,UAAU,OAAc,WAAoB;CAC1D,QAAQ,MAAM,QAAQ,cAAc,CAAC,MAAM,UAAU;AACvD;AAEA,OAAO,MAAM,SAAS,IAAM,GAAI,CAAG",
  };

  // the original code of the generated `text` on the 1-based `line`
  function remap(text: string, line: number, map = sourceMap, code = generated) {
    const lines = code.split("\n");
    const column = lines[line - 1].indexOf(text);
    expect(column).toBeGreaterThanOrEqual(0);

    const start = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0) + column;
    const loc = new Locator(code, new TraceMap(map), "").getLoc({
      start,
      end: start + text.length,
    });

    expect(loc).not.toBeNull();
    expect(loc!.start.line).toBe(loc!.end.line);

    const content = map.sourcesContent?.[0] ?? original;
    return content.split("\n")[loc!.start.line - 1].slice(loc!.start.column, loc!.end.column);
  }

  test("maps the ends of tokens that are followed by unmapped code", () => {
    expect(remap("isDesktop", 2)).toBe("isDesktop");
    expect(remap("props.wide", 2)).toBe("props.wide");
    expect(remap("!props.narrow", 2)).toBe("!props.narrow");
    expect(remap("props.wide || isDesktop", 2)).toBe("props.wide || isDesktop");
  });

  test("maps the ends of tokens at the end of the line", () => {
    expect(remap('"ds--wide"', 2)).toBe("'ds--wide'");
    expect(remap('!props.narrow && "ds--wide"', 2)).toBe("!props.narrow && 'ds--wide'");
    expect(remap("sum(1, 2)", 4)).toBe("sum(  1,  2  )");
  });

  test("maps the ends to the next mapping when the generated code has a different length", () => {
    // the original code has spaces in `sum(  1,  2  )`
    expect(remap("2", 4)).toBe("2  ");

    // `call(a)` has a single mapping
    const map: EncodedSourceMap = {
      version: 3,
      sources: ["file.ts"],
      sourcesContent: ["call(  a  )\n"],
      names: [],
      mappings: "AAAA",
    };
    expect(remap("call(a)", 1, map, "call(a)\n")).toBe("call(  a  )");
  });

  test("does not map the ends after the next mapping of the original code", () => {
    // `abcdefgh` has mappings for `a`, `f` and `c`, in that order
    const map: EncodedSourceMap = {
      version: 3,
      sources: ["file.ts"],
      sourcesContent: ["abcdefgh\n"],
      names: [],
      mappings: "AAAA,KAAK,CAAH",
    };
    expect(remap("abcd", 1, map, "abcdefgh\n")).toBe("ab");
  });

  test("does not compare the lengths to a mapping of another line or source", () => {
    // `abcd` is `a  bcd` of the first line, `x` is on another line or in another source
    const otherLine: EncodedSourceMap = {
      version: 3,
      sources: ["file.ts"],
      sourcesContent: ["a  bcd\n    x\n"],
      names: [],
      mappings: "AAAA,IACI",
    };
    expect(remap("abc", 1, otherLine, "abcdx\n")).toBe("a  bcd");

    const otherSource: EncodedSourceMap = {
      version: 3,
      sources: ["file.ts", "other.ts"],
      sourcesContent: ["a  bcd\n", "    x\n"],
      names: [],
      mappings: "AAAA,ICAI",
    };
    expect(remap("abc", 1, otherSource, "abcdx\n")).toBe("a  bcd");
  });

  test("does not map the ends before the start", () => {
    // `b;  a;  c;` is reordered to `a+b;  a;  c;`, `a` maps after `b`
    const map: EncodedSourceMap = {
      version: 3,
      sources: ["file.ts"],
      sourcesContent: ["b;  a;  c;\n"],
      names: [],
      mappings: "AAAI,EAAJ,QAAQ",
    };
    const loc = new Locator("a+b;  a;  c;\n", new TraceMap(map), "").getLoc({ start: 0, end: 4 });

    expect(loc?.start).toMatchObject({ line: 1, column: 4 });
    expect(loc?.end).toMatchObject({ line: 1, column: 4 });
  });

  test("does not need the original code", () => {
    const { sourcesContent: _, ...withoutContent } = sourceMap;
    expect(remap("isDesktop", 2, withoutContent)).toBe("isDesktop");
    expect(remap("!props.narrow", 2, withoutContent)).toBe("!props.narrow");
  });
});
