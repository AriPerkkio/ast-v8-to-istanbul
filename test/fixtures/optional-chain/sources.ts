type Value = any;

function member(value: Value) {
  return value?.property;
}

function computed(value: Value, key: string) {
  return value?.[key];
}

function call(callback: Value) {
  return callback?.(1, 2);
}

function methodCall(object: Value) {
  return object.method?.();
}

class Base {
  method() {
    return "base";
  }
}

class Child extends Base {
  run() {
    return super.method?.();
  }

  missing() {
    // @ts-expect-error -- intentional
    return super.missing?.();
  }
}

function multiLink(value: Value) {
  return value?.first.second?.third;
}

function nested(value: Value, key: Value) {
  return value?.[key?.name];
}

function chainedCalls(object: Value) {
  return object?.method?.();
}

function withLogical(value: Value) {
  return value?.first || (value?.second ? 1 : 2);
}

function functionLiteral() {
  return function () {}?.name;
}

function uncovered(value: Value) {
  return value?.first?.second;
}

member({ property: 1 });
member(null);
member(undefined);

computed({ key: 1 }, "key");
computed(null, "key");

call((a: number, b: number) => a + b);

methodCall({ method() {} });
methodCall({});

new Child().run();
new Child().missing();

multiLink({ first: { second: { third: 1 } } });
multiLink({ first: { second: null } });
multiLink(null);

nested({ a: 1 }, { name: "a" });
nested(null, null);
nested({}, null);

chainedCalls(null);
chainedCalls({});
chainedCalls({ method() {} });

withLogical({ second: 1 });
withLogical(null);

functionLiteral();
functionLiteral();

export { uncovered };
