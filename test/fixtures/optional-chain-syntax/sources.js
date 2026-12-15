function multiline(value) {
  return value
    // comment ?.
    /* comment */ ?.property;
}

function parenthesized(value) {
  return (value)?.property ?? (value?.first)?.second;
}

function parenthesizedCall(object) {
  return (object.method)?.() ?? (object?.method)?.();
}

function ignored(value) {
  return /* istanbul ignore next */ value?.property;
}

function ignoredNested(value) {
  return value?.[/* istanbul ignore next */ value?.key];
}

function sequence(value) {
  return (value, value)?.property;
}

multiline(null);
multiline({ property: 1 });

parenthesized(null);
parenthesized({ first: { second: 1 } });

parenthesizedCall({});
parenthesizedCall({ method() {} });

ignored(null);
ignoredNested(null);
ignoredNested({ key: "key" });

sequence(null);
