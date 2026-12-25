function member(value) {
  return value?.first?.second;
}

function call(callback) {
  return callback?.();
}

member({ first: { second: 1 } });
member(null);
call(null);
