// Keep the public config gate independent of the full synthetic workspace bundle.
export const fixtureStorageKey = 'citescout-fixture-workspace';

export function fixtureRequested() {
  return (
    new URLSearchParams(window.location.search).get('fixture') === '1' ||
    sessionStorage.getItem(fixtureStorageKey) === '1'
  );
}
