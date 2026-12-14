export function isPlaybookListState(state: unknown): state is { playbookList: true } {
  return Boolean(
    state && typeof state === 'object' && 'playbookList' in state && state.playbookList === true,
  );
}
