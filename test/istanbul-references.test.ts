import { randomUUID } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { type Profiler } from "node:inspector";
import { normalize, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { createCoverageMap, type FileCoverage } from "@vitest/istanbul-lib-coverage";
import { describe, expect, onTestFinished, test } from "vitest";
import yaml from "yaml";

import convert from "../src";
import { parse } from "./utils";

declare global {
  var args: any, output: any;
}

type TestCase = {
  name: string;
  code: string;
  tests: {
    name: string;
    filename: string;
    args: any[];
    out: any[];
    lines: { [key: string]: number };
    statements: { [key: string]: number };
    functions: { [key: string]: number };
    branches: { [key: string]: number };
  }[];
  instrumentOpts?: {
    ignoreClassMethods?: string[];
    reportOptionalChain?: boolean;
  };
};

// V8 reports no block coverage for default values of parameters, so used and unused defaults
// look identical. Only "nothing specified" passes, as there every default value is used.
const DEFAULT_ARGS_LIMITATION =
  "V8 does not report uncovered AssignmentPattern: https://github.com/nodejs/node/issues/57435";

/**
 * Test cases that cannot pass due to known V8 limitations, see "Limitations" in README.md.
 * Keyed by `<suite> > <case> > <test>`.
 */
const V8_LIMITATIONS: Record<string, string> = {
  "default-args.yaml > ES6 default arguments > everything specified": DEFAULT_ARGS_LIMITATION,
  "default-args.yaml > ES6 default arguments > 2 of 4 specified": DEFAULT_ARGS_LIMITATION,
};

const directory = resolve(import.meta.dirname, "./istanbul-references");
const files = await readdir(directory);

const suites = await Promise.all(
  files
    .filter((file) => file.endsWith(".yaml"))
    .map(async (suite) => {
      const content = await readFile(`${directory}/${suite}`, "utf8");
      const parsed: TestCase[] = yaml.parseAllDocuments(content).map((doc) => doc.toJSON());

      parsed.forEach(({ tests }) => {
        tests.forEach((t) => {
          const filename = `${suite}-${t.name}-${randomUUID()}.js`
            .replaceAll(".yaml", "")
            .replaceAll(" ", "-")
            .replaceAll("%", "")
            .replaceAll("/", "-");

          t.filename = filename;
        });
      });

      return { suite, tests: parsed };
    }),
);

describe.each(suites)("$suite", async ({ suite, tests }) => {
  describe.each(tests)("$name", (t) => {
    test.for(t.tests)("$name", async (testCase, ctx) => {
      const limitation = V8_LIMITATIONS[`${suite} > ${t.name} > ${testCase.name}`];
      if (limitation) {
        ctx.skip(limitation);
      }

      const { filename, args, out, ...expected } = testCase;
      const fullname = normalize(`${directory}/${filename}`);

      onTestFinished(() => rm(fullname, { force: true }));
      await writeFile(fullname, t.code);

      const worker = new Worker(
        resolve(import.meta.dirname, "./utils/collect-coverage-in-worker.mjs"),
        { workerData: { args, filename: fullname } },
      );

      const { coverage, output } = await new Promise<{
        coverage: Profiler.ScriptCoverage;
        output: unknown;
      }>((res, rej) => {
        worker.on("error", rej);
        worker.on("message", (message) => res(JSON.parse(message)));
      });

      await worker.terminate();

      const data = await convert({
        code: t.code,
        coverage,
        ast: parse(t.code),
        ignoreClassMethods: t.instrumentOpts?.ignoreClassMethods,
        reportOptionalChain: t.instrumentOpts?.reportOptionalChain,
      });

      if (out !== undefined) {
        expect.soft(output).toEqual(out);
      }

      const message = `\nCode: \n\n${t.code}\n`;

      const coverageMap = createCoverageMap(data);
      const isEmpty = coverageMap.files().length === 0;
      const fileCoverage = isEmpty ? ({} as FileCoverage) : coverageMap.fileCoverageFor(fullname);

      if (expected.statements) {
        expect.soft(fileCoverage.s, message).toEqual(expected.statements);
      }
      if (expected.functions) {
        expect.soft(fileCoverage.f, message).toEqual(expected.functions);
      }
      if (expected.branches) {
        expect.soft(fileCoverage.b, message).toEqual(expected.branches);
      }
      if (expected.lines) {
        expect.soft(fileCoverage.getLineCoverage(), message).toEqual(expected.lines);
      }
    });
  });
});
