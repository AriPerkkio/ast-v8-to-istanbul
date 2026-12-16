function emptyConsequent(arg) {
  if (arg);
}

function emptyAlternate(arg) {
  if (arg) {
    noop();
  } else;
}

function emptyBoth(arg) {
  if (arg); else;
}

function ignoredEmptyConsequent(arg) {
  /* istanbul ignore if -- @preserve */
  if (arg);
  else noop();
}

function ignoredConsequentWithEmptyAlternate(arg) {
  /* istanbul ignore if -- @preserve */
  if (arg) {
    noop();
  } else;
}

emptyConsequent(true);
emptyConsequent(false);
emptyConsequent(false);

emptyAlternate(true);
emptyAlternate(false);
emptyAlternate(false);

emptyBoth(true);
emptyBoth(false);
emptyBoth(false);

ignoredEmptyConsequent(true);
ignoredEmptyConsequent(false);
ignoredEmptyConsequent(false);

ignoredConsequentWithEmptyAlternate(true);
ignoredConsequentWithEmptyAlternate(false);
ignoredConsequentWithEmptyAlternate(false);

function noop() {}
