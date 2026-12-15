import { createContext, useContext } from 'react';

export interface PublicConfig {
  geoTrialAvailable?: boolean;
  mcpAvailable?: boolean;
  onboardingSuggestionsAvailable?: boolean;
}

export const configContext = createContext<PublicConfig | null>(null);
export const trialSignupPath = '/login?mode=signup&trial=1';

export function usePublicConfig() {
  return useContext(configContext);
}
