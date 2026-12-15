import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BrandLogo } from '@/client/components/BrandLogo';
import '@/client/pages/login.css';

interface AuthShellProps {
  /** Short line on the blue art panel (hidden on mobile, decorative). */
  artText?: string;
  /** Page heading (h1). */
  title: ReactNode;
  /** Muted line under the heading. */
  intro?: ReactNode;
  /** Main content: buttons, forms, steps. */
  children: ReactNode;
  /** Small print under the content, such as legal text. */
  footer?: ReactNode;
}

/** Shared split layout for Login and onboarding: art panel, logo, heading, card and footer. */
export function AuthShell({
  artText = 'See your brand through your buyers’ questions.',
  title,
  intro,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main id="main" className="auth-page">
      <aside className="auth-art" aria-hidden="true">
        <p>{artText}</p>
      </aside>
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-inner">
          <Link to="/" className="inline-flex" aria-label="CiteScout home">
            <BrandLogo />
          </Link>
          <h1 id="auth-title">{title}</h1>
          {intro && <p className="auth-intro">{intro}</p>}
          {children}
          {footer}
        </div>
      </section>
    </main>
  );
}
