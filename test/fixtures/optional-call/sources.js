function call(handler) {
  handler?.();
}

call(() => {});
call(undefined);
