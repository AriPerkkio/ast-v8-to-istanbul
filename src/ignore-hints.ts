import jsTokens from "js-tokens";

export interface IgnoreHint {
  type: "if" | "else" | "next" | "file";
  /**
   * - `start`: start of the comment
   * - `end`: start of the next token after the comment, ignoring whitespace
   * - `reach`: start of the next token after the comment, ignoring whitespace, comments and `(`
   *
   * Hint applies to nodes starting between `end` and `reach`, like Istanbul's `hintFor`
   */
  loc: { start: number; end: number; reach: number };
}

const IGNORE_PATTERN =
  /^\s*(?:istanbul|[cv]8|node:coverage)\s+ignore\s+(if|else|next|file)(?=\W|$)/;

const IGNORE_CANDIDATE_PATTERN =
  /(?:istanbul|[cv]8|node:coverage)\s+ignore\s+(if|else|next|file)(?=\W|$)/;

const IGNORE_LINES_PATTERN =
  /\s*(?:istanbul|[cv]8|node:coverage)\s+ignore\s+(start|stop|next\s+(\d+))(?=\W|$)/;

const EOL_PATTERN = /\r?\n/g;

/**
 * Parse ignore hints from **Javascript** code based on AST
 * - Most AST parsers don't emit comments in AST like Acorn does, so parse comments manually instead.
 */
export function getIgnoreHints(code: string): IgnoreHint[] {
  // Only tokenize candidates to distinguish real comments from strings and other code.
  if (!IGNORE_CANDIDATE_PATTERN.test(code)) {
    return [];
  }

  const ignoreHints: IgnoreHint[] = [];
  const tokens = jsTokens(code);

  let current = 0;
  let previousTokenWasIgnoreHint = false;

  // Hints whose reach extends over following comments and opening parenthesis
  const pending: IgnoreHint[] = [];

  for (const token of tokens) {
    const isComment = token.type === "SingleLineComment" || token.type === "MultiLineComment";

    if (
      pending.length > 0 &&
      !isComment &&
      token.type !== "WhiteSpace" &&
      token.type !== "LineTerminatorSequence" &&
      !(token.type === "Punctuator" && token.value === "(")
    ) {
      for (const hint of pending) {
        hint.loc.reach = current;
      }
      pending.length = 0;
    }

    if (
      previousTokenWasIgnoreHint &&
      token.type !== "WhiteSpace" &&
      token.type !== "LineTerminatorSequence"
    ) {
      // Make the comment end reach all the way to the next node so that
      // it's easier to check for ignore hints when inspecting node, kind of like
      // leadingComments AST attribute.
      const previous = ignoreHints.at(-1);
      if (previous) {
        previous.loc.end = current;
      }
      previousTokenWasIgnoreHint = false;
    }

    if (isComment) {
      const end = current + token.value.length;
      const loc = { start: current, end, reach: end };
      const comment = token.value
        // Start of multiline comment
        .replace(/^\/\*\*/, "")
        .replace(/^\/\*/, "")
        // End of multiline comment
        .replace(/\*\*\/$/, "")
        .replace(/\*\/$/, "")
        // Inline comment
        .replace(/^\/\//, "");

      const groups = comment.match(IGNORE_PATTERN);
      const type = groups?.[1];

      if (type === "file") {
        return [{ type: "file", loc: { start: 0, end: 0, reach: 0 } }];
      }

      if (type === "if" || type === "else" || type === "next") {
        const hint: IgnoreHint = { type, loc };
        ignoreHints.push(hint);
        pending.push(hint);
        previousTokenWasIgnoreHint = true;
      }
    }

    current += token.value.length;
  }

  return ignoreHints;
}

/**
 * Parse ignore start/stop and `next <count>` hints from **text file** based on regular expressions
 * - Does not understand what a comment is in Javascript (or JSX, Vue, Svelte)
 * - Parses source code (JS, TS, Vue, Svelte, anything) based on text search by
 *   matching for `/* <name> ignore start *\/` pattern - not by looking for real comments
 * - `ignore next <count>` ignores the line of the hint and `<count>` lines after it
 *
 * ```js
 * /* v8 ignore start *\/
 * <!-- /* v8 ignore start *\/ -->
 * <SomeFrameworkComment content="/* v8 ignore start *\/">
 * /* v8 ignore next 3 *\/
 * ```
 */
export function getIgnoredLines(text?: string): Set<number> {
  if (!text) {
    return new Set();
  }

  const ranges: { start: number; stop: number }[] = [];
  const nextRanges: { start: number; stop: number }[] = [];
  let lineNumber = 0;

  for (const line of text.split(EOL_PATTERN)) {
    lineNumber++;

    const match = line.match(IGNORE_LINES_PATTERN);
    if (match) {
      const [, type, count] = match;

      // Kept separate from start/stop ranges so that "ignore stop" pairs only with "ignore start"
      if (count !== undefined) {
        nextRanges.push({ start: lineNumber, stop: lineNumber + Number(count) });
        continue;
      }

      if (type === "stop") {
        const previous = ranges.at(-1);

        // Ignore whole "ignore stop" if no previous start was found
        if (previous && previous.stop === Infinity) {
          previous.stop = lineNumber;
        }

        continue;
      }

      ranges.push({ start: lineNumber, stop: Infinity });
    }
  }

  const ignoredLines = new Set<number>();

  for (const range of [...ranges, ...nextRanges]) {
    for (let line = range.start; line <= range.stop; line++) {
      ignoredLines.add(line);

      if (line >= lineNumber) {
        break;
      }
    }
  }

  return ignoredLines;
}
