import { fixtureRequested, fixtureStorageKey } from '../../lib/fixture-session';
import { fixtureDisposition, GeoFixtureWorkspace } from './geo-fixture';
let workspace: GeoFixtureWorkspace | undefined;
export function fixtureMode() {
  if (new URLSearchParams(window.location.search).get('fixture') === '1')
    sessionStorage.setItem(fixtureStorageKey, '1');
  return fixtureDisposition(window.location.hostname, fixtureRequested());
}
export function leaveFixture() {
  sessionStorage.removeItem(fixtureStorageKey);
  sessionStorage.removeItem('citescout-geo-run');
  window.location.assign('/');
}
export async function fixtureRequest(path: string, body?: unknown, method?: string) {
  const mode = fixtureMode();
  if (!mode.enabled)
    throw new Error('Fixture mode is available only on localhost. No live request was made.');
  workspace ??= new GeoFixtureWorkspace(
    new Date(),
    new URLSearchParams(window.location.search).get('claudeFixture') === '1',
  );
  return workspace.request(path.replace(/^\/api\/v2/u, ''), body, method);
}
