interface Options {
  enabled: boolean;
}

function run(options: Options) {
  const out: string[] = [];

  if (options.enabled) {
    // v8 ignore next 2
    out.push("uncovered but excluded");
    out.push("uncovered but excluded");
  }

  if (options.enabled) {
    /* node:coverage ignore next 1 */
    out.push("uncovered but excluded");
    out.push("uncovered");
  }

  return out;
}

run({ enabled: false });
