import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { Navigate, Route, Routes } from 'react-router';
import { GeoSources } from './Sources';
import { ExecutiveReport } from './ExecutiveReport';
import {
  V2Shell,
  V2Questions,
  V2QuestionDetail,
  V2Settings,
  LegacyEvidenceRedirect,
} from './Workspace';
import { V2Onboarding } from './OnboardingPage';
import { V2Overview } from './Overview';
import {
  GeoObservations,
  GeoTrendsPage,
  GeoObservationDetail,
  GeoDiagnoses,
  GeoPlaybook,
  GeoCompetitors,
  GeoBilling,
} from './GeoWorkspace';

const loadMotionFeatures = () => import('./motion-features').then((module) => module.default);

export default function WorkspaceRoutes({ notFound }: { notFound: ReactNode }) {
  // Motion stays in this lazy app chunk: `m` components load only the DOM animation features, and
  // every animation follows the visitor's prefers-reduced-motion setting.
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">{routes(notFound)}</MotionConfig>
    </LazyMotion>
  );
}

function routes(notFound: ReactNode) {
  return (
    <Routes>
      <Route element={<V2Shell />}>
        <Route index element={<Navigate to="/app/overview" replace />} />
        <Route path="onboarding" element={<V2Onboarding />} />
        <Route path="questions" element={<V2Questions />} />
        <Route path="questions/:questionId" element={<V2QuestionDetail />} />
        <Route path="overview" element={<V2Overview />} />
        <Route path="report" element={<ExecutiveReport />} />
        <Route path="observations" element={<GeoObservations />} />
        <Route path="trends" element={<GeoTrendsPage />} />
        <Route path="observations/:observationId" element={<GeoObservationDetail />} />
        <Route path="diagnoses" element={<GeoDiagnoses />} />
        <Route path="playbook/:actionId?" element={<GeoPlaybook />} />
        <Route path="sources" element={<GeoSources />} />
        <Route path="competitors" element={<GeoCompetitors />} />
        <Route path="prompts" element={<Navigate to="/app/questions" replace />} />
        <Route path="responses" element={<LegacyEvidenceRedirect />} />
        <Route path="billing" element={<GeoBilling />} />
        <Route path="settings" element={<V2Settings />} />
      </Route>
      <Route path="*" element={notFound} />
    </Routes>
  );
}
