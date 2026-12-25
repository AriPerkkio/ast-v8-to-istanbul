import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TraceMap } from "@jridgewell/trace-mapping";
import { type IfStatement, type Node } from "estree";

import type { BranchType } from "@vitest/istanbul-lib-coverage";

import {
  type FunctionNodes,
  getFunctionName,
  type getWalker,
  isSyntheticBlock,
  type OptionalLink,
} from "./ast";
import {
  addBranch,
  addFunction,
  addStatement,
  type CoverageMapData,
  createCoverageMapData,
} from "./coverage-map";
import { createEmptySourceMap, getInlineSourceMap, Locator } from "./location";
import { getCount, normalize } from "./script-coverage";
import type { Options } from "./types";

type Normalized = ReturnType<typeof normalize>;

export class CoverageMapper<T = Node> {
  private constructor(
    private code: string,
    private locator: Locator,
    private coverageMapData: CoverageMapData,
    private ranges: Normalized,
    private wrapperLength: number,
    private directory: string,
    private hasSourceMap: boolean,
    private onIgnoreNode: ReturnType<typeof getWalker>["onIgnore"],
    private ignoreNode?: Options<T>["ignoreNode"],
    private ignoreSourceCode?: Options<T>["ignoreSourceCode"],
  ) {}

  static async create<T = Node, Program = T & { type: "Program" }>(
    options: Options<T, Program>,
    onIgnoreNode: ReturnType<typeof getWalker>["onIgnore"],
  ): Promise<CoverageMapper<T>> {
    const filename = fileURLToPath(options.coverage.url);
    const directory = dirname(filename);

    const sourceMap =
      (options.sourceMap as typeof options.sourceMap & { version: 3 }) ||
      (await getInlineSourceMap(filename, options.code));

    const map = new TraceMap(sourceMap || createEmptySourceMap(filename, options.code));

    return new CoverageMapper<T>(
      options.code,
      new Locator(options.code, map, directory),
      createCoverageMapData(filename, map),
      normalize(options.coverage),
      options.wrapperLength || 0,
      directory,
      Boolean(sourceMap),
      onIgnoreNode,
      options.ignoreNode,
      options.ignoreSourceCode,
    );
  }

  onFunction(
    node: FunctionNodes,
    positions: {
      loc: Pick<Node, "start" | "end">;
      decl: Pick<Node, "start" | "end">;
      /** Position used for looking up the execution count. Defaults to `node`. */
      count?: Pick<Node, "start" | "end">;
    },
  ) {
    if (this.#onIgnore(node, "function")) {
      return;
    }

    const loc = this.locator.getLoc(positions.loc);
    if (loc === null) return;

    const decl = this.locator.getLoc(positions.decl);
    if (decl === null) return;

    const countNode = positions.count || node;
    const covered = getCount(
      {
        startOffset: countNode.start + this.wrapperLength,
        endOffset: countNode.end + this.wrapperLength,
      },
      this.ranges,
    );

    if (this.ignoreSourceCode) {
      const current = this.locator.getLoc(node) || loc;
      const sources = this.locator.getSourceLines(current, this.#getSourceFilename(current));

      if (
        sources != null &&
        this.ignoreSourceCode(sources, "function", {
          start: { line: current.start.line, column: current.start.column },
          end: { line: current.end.line, column: current.end.column },
        })
      ) {
        return;
      }
    }

    addFunction({
      coverageMapData: this.coverageMapData,
      covered,
      loc,
      decl,
      filename: this.#getSourceFilename(loc),
      name: getFunctionName(node),
    });
  }

  onStatement(node: Node, parent?: Node) {
    if (this.#onIgnore(parent || node, "statement")) {
      return;
    }

    const loc = this.locator.getLoc(node);
    if (loc === null) return;

    const covered = getCount(
      {
        startOffset: (parent || node).start + this.wrapperLength,
        endOffset: (parent || node).end + this.wrapperLength,
      },
      this.ranges,
    );

    if (this.ignoreSourceCode) {
      const current = (parent && this.locator.getLoc(parent)) || loc;
      const sources = this.locator.getSourceLines(current, this.#getSourceFilename(current));

      if (
        sources != null &&
        this.ignoreSourceCode(sources, "statement", {
          start: { line: current.start.line, column: current.start.column },
          end: { line: current.end.line, column: current.end.column },
        })
      ) {
        return;
      }
    }

    addStatement({
      coverageMapData: this.coverageMapData,
      loc,
      covered,
      filename: this.#getSourceFilename(loc),
    });
  }

  onBranch(
    type: Exclude<BranchType, "optional-chain">,
    node: Node,
    branches: (Node | null | undefined)[],
  ) {
    if (this.#onIgnore(node, "branch")) {
      return;
    }

    const loc = this.locator.getLoc(node);
    if (loc === null) return;

    const locations = [];
    const covered: number[] = [];

    for (const branch of branches) {
      if (!branch) {
        locations.push({
          start: { line: undefined, column: undefined },
          end: { line: undefined, column: undefined },
        });

        if (node.type === "IfStatement") {
          covered.push(this.#getElseCount(node));
        } else {
          const count = getCount(
            {
              startOffset: node.start + this.wrapperLength,
              endOffset: node.end + this.wrapperLength,
            },
            this.ranges,
          );
          covered.push(count - (covered.at(-1) || 0));
        }

        continue;
      }

      const location = this.locator.getLoc(branch);
      if (location !== null) {
        locations.push(location);
      }

      // V8 has no counter for empty `else ;`. Its offset falls in the range of the preceding code.
      if (node.type === "IfStatement" && branch === node.alternate && isEmptyArm(branch)) {
        covered.push(this.#getElseCount(node));
        continue;
      }

      covered.push(this.#getBranchCount(branch));
    }

    // Istanbul uses the whole if-statement as location of the consequent. Not when it's ignored.
    if (type === "if" && node.type === "IfStatement" && branches[0] === node.consequent) {
      if (locations.length > 0) {
        locations[0] = loc;
      }
    }

    if (locations.length === 0) {
      return;
    }

    // Istanbul's source map remapping keeps implicit else only when it follows a mapped location.
    // When consequent is ignored, implicit else is the only location and the branch is dropped.
    if (this.hasSourceMap && locations.every((location) => location.start.line === undefined)) {
      return;
    }

    if (this.#isBranchSourceIgnored(loc)) {
      return;
    }

    addBranch({
      coverageMapData: this.coverageMapData,
      loc,
      locations,
      type,
      covered,
      filename: this.#getSourceFilename(loc),
    });
  }

  /**
   * Adds an `optional-chain` branch for each optional link of the chain, e.g. `?.b` and `?.c` of `a?.b?.c`.
   * The paths of a branch are the continuation of the chain at the link, e.g. `?.b`, and its short-circuit, the `?.` token.
   * V8 counts the continuation of each link as a block. The short-circuit of a link is the rest of the evaluations of the chain,
   * including the ones short-circuited by earlier links of the chain.
   */
  onOptionalChain(node: Node, links: OptionalLink[]) {
    if (this.#onIgnore(node, "branch")) {
      return;
    }

    const innermost = links.at(-1);
    if (!innermost) return;

    let chainCount = this.#getCount(node.start);

    // The chain starts at a function or a class, e.g. `function() {}?.call`, whose count is the count of its calls.
    // These are never nullish, so the innermost link always continues.
    if (isFunctionOrClass(getTested(innermost))) {
      const operator = findOptionalOperator(this.code, getTested(innermost).end);
      if (operator !== null) {
        chainCount = this.#getCount(operator);
      }
    }

    for (const link of links) {
      const operator = findOptionalOperator(this.code, getTested(link).end);
      if (operator === null) continue;

      const loc = this.locator.getLoc(link);
      if (loc === null) continue;

      const continuation = this.locator.getLoc({ start: operator, end: link.end });
      if (continuation === null) continue;

      const shortCircuit = this.locator.getLoc({ start: operator, end: operator + 2 });
      if (shortCircuit === null) continue;

      if (this.#isBranchSourceIgnored(loc)) {
        continue;
      }

      const continued = this.#getCount(operator);

      addBranch({
        coverageMapData: this.coverageMapData,
        loc,
        locations: [continuation, shortCircuit],
        type: "optional-chain",
        covered: [continued, Math.max(0, chainCount - continued)],
        filename: this.#getSourceFilename(loc),
      });
    }
  }

  #getCount(offset: number) {
    return getCount(
      { startOffset: offset + this.wrapperLength, endOffset: offset + this.wrapperLength },
      this.ranges,
    );
  }

  #isBranchSourceIgnored(loc: NonNullable<ReturnType<Locator["getLoc"]>>) {
    if (!this.ignoreSourceCode) {
      return false;
    }

    const sources = this.locator.getSourceLines(loc, this.#getSourceFilename(loc));

    return (
      sources != null &&
      Boolean(
        this.ignoreSourceCode(sources, "branch", {
          start: { line: loc.start.line, column: loc.start.column },
          end: { line: loc.end.line, column: loc.end.column },
        }),
      )
    );
  }

  generate(): CoverageMapData {
    this.locator.reset();
    return this.coverageMapData;
  }

  /** Else is taken whenever the consequent is not, even when the consequent is ignored */
  #getElseCount(node: IfStatement) {
    const count = getCount(
      {
        startOffset: node.start + this.wrapperLength,
        endOffset: node.end + this.wrapperLength,
      },
      this.ranges,
    );

    return count - this.#getBranchCount(node.consequent);
  }

  #getBranchCount(branch: Node) {
    // Skip the braces of block statements. Synthetic blocks of unbraced statements have none.
    const bias = branch.type === "BlockStatement" && !isSyntheticBlock(branch) ? 1 : 0;

    return getCount(
      {
        startOffset: branch.start + bias + this.wrapperLength,
        endOffset: branch.end - bias + this.wrapperLength,
      },
      this.ranges,
    );
  }

  #getSourceFilename(position: {
    start: { filename: string | null };
    end: { filename: string | null };
  }) {
    const sourceFilename = position.start.filename || position.end.filename;

    if (!sourceFilename) {
      throw new Error(`Missing original filename for ${JSON.stringify(position, null, 2)}`);
    }

    if (sourceFilename.startsWith("file://")) {
      return fileURLToPath(sourceFilename);
    }

    return resolve(this.directory, sourceFilename);
  }

  #onIgnore(node: Node, type: "function" | "statement" | "branch") {
    if (!this.ignoreNode) {
      return false;
    }

    const scope = this.ignoreNode(node as T, type);

    if (scope === "ignore-this-and-nested-nodes") {
      this.onIgnoreNode(node);
    }

    return scope;
  }
}

function isEmptyArm(node: Node) {
  return (
    node.type === "EmptyStatement" ||
    (node.type === "BlockStatement" &&
      isSyntheticBlock(node) &&
      node.body[0]?.type === "EmptyStatement")
  );
}

/** The value that an optional link tests for nullish, e.g. `a` of `a?.b` */
function getTested(link: OptionalLink): Node {
  return "callee" in link ? (link.callee as Node) : (link.object as Node);
}

function isFunctionOrClass(node: Node) {
  return (
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression" ||
    node.type === "ClassExpression"
  );
}

/**
 * Offset of the `?.` token that follows the tested value of a link, e.g. `a` in `a /* comment *\/ ?.b`.
 * Skips whitespace, comments and closing parentheses of the tested value, as some ASTs exclude them, e.g. `(a)?.b`.
 */
function findOptionalOperator(code: string, offset: number): number | null {
  let index = offset;

  while (index < code.length) {
    const char = code[index];

    if (char === ")" || /\s/.test(char)) {
      index++;
    } else if (code.startsWith("//", index)) {
      const end = code.indexOf("\n", index);
      index = end === -1 ? code.length : end;
    } else if (code.startsWith("/*", index)) {
      const end = code.indexOf("*/", index + 2);
      if (end === -1) return null;
      index = end + 2;
    } else {
      break;
    }
  }

  return code.startsWith("?.", index) ? index : null;
}
