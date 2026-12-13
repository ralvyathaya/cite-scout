import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import { MailCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { billingSelectionQuery } from '@/client/lib/billing-selection';
import { GoogleColorIcon } from '@/client/components/brand-icons';
import { BrandLogo } from '@/client/components/BrandLogo';
import { Button } from '@/client/components/ui/button';
import { Input } from '@/client/components/ui/input';
import { Label } from '@/client/components/ui/label';
import { usePageTitle } from '@/client/use-page-title';
import './login.css';

interface LoginResponse {
  data?: { accepted: boolean; message: string };
  error?: { message: string };
}

export function Login() {
  const [params] = useSearchParams();
  const signup = params.get('mode') === 'signup';
  const requestedTrial = params.get('trial') === '1' && !billingSelectionQuery(params);
  usePageTitle(signup ? 'Create your account' : 'Sign in');
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  const selectionQuery = billingSelectionQuery(params);
  const switchParams = new URLSearchParams(selectionQuery);
  if (!signup) switchParams.set('mode', 'signup');
  if (requestedTrial) switchParams.set('trial', '1');
  const callbackURL = selectionQuery ? `/app/onboarding${selectionQuery}` : '/app/overview';
  const [email, setEmail] = useState('');
  const [trialAvailable, setTrialAvailable] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const widget = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  async function handleGoogleSignIn() {
    setGoogleLoading(true);
    setStatus('idle');
    setMessage('');
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          provider: 'google',
          callbackURL,
          disableRedirect: true,
        }),
      });
      const body = (await response.json()) as {
        url?: string;
        code?: string;
        message?: string;
        error?: { message?: string };
      };
      if (!response.ok || !body.url) {
        throw new Error(
          body.code === 'PROVIDER_NOT_FOUND'
            ? 'Google sign-in is not configured here yet. Use a secure email link instead.'
            : (body.error?.message ??
                body.message ??
                'Google sign-in is unavailable. Try again or use a secure email link.'),
        );
      }
      window.location.href = body.url;
    } catch (error) {
      setMessage(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Google sign-in took too long. Try again or use a secure email link.'
          : error instanceof Error
            ? error.message
            : 'Google sign-in failed. Try again or use a secure email link.',
      );
      setStatus('error');
      setGoogleLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    function unavailable() {
      if (signal.aborted) return;
      setTurnstileToken('');
      setStatus('error');
      setMessage('Could not load email verification. Refresh to try email sign-in again.');
    }
    void fetch('/api/public-config', { signal })
      .then(
        (response) =>
          response.json() as Promise<{
            data: {
              turnstileSiteKey: string;
              integrationsEnabled: boolean;
              geoTrialAvailable?: boolean;
            };
          }>,
      )
      .then(({ data }) => {
        if (signal.aborted) return;
        setTrialAvailable(data.geoTrialAvailable === true);
        if (!data.integrationsEnabled) {
          setTurnstileToken('local-development');
          return;
        }
        function renderVerification() {
          window.clearTimeout(timer);
          if (signal.aborted || !widget.current) return;
          if (!window.turnstile) {
            unavailable();
            return;
          }
          widgetId.current = window.turnstile.render(widget.current, {
            sitekey: data.turnstileSiteKey,
            action: 'magic_link',
            size: 'compact',
            callback: setTurnstileToken,
            'expired-callback': () => {
              setTurnstileToken('');
            },
            'error-callback': unavailable,
          });
        }
        // The async Turnstile script can finish after the config request.
        if (window.turnstile) {
          renderVerification();
          return;
        }
        const script = document.querySelector(
          'script[src*="challenges.cloudflare.com/turnstile/"]',
        );
        script?.addEventListener('load', renderVerification, { once: true, signal });
        script?.addEventListener('error', unavailable, { once: true, signal });
        timer = window.setTimeout(unavailable, 10000);
      })
      .catch(unavailable);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (widgetId.current) window.turnstile?.remove?.(widgetId.current);
      widgetId.current = undefined;
    };
  }, []);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!turnstileToken || googleLoading || status === 'sending' || status === 'sent') return;
    setStatus('sending');
    setMessage('');
    try {
      const response = await fetch('/api/login/magic-link', {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          turnstileToken,
          callbackURL,
        }),
      });
      const body = (await response.json()) as LoginResponse;
      if (!response.ok) throw new Error(body.error?.message ?? 'Unable to request a link.');
      setMessage(body.data?.message ?? 'Check your inbox.');
      setStatus('sent');
    } catch (error) {
      setMessage(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Your email request timed out. Please try again.'
          : error instanceof Error
            ? error.message
            : 'Unable to request a link.',
      );
      setStatus('error');
    } finally {
      if (widgetId.current && window.turnstile?.reset) {
        setTurnstileToken('');
        window.turnstile.reset(widgetId.current);
      }
    }
  }

  const sent = status === 'sent';
  const sending = status === 'sending';
  return (
    <main id="main" className="auth-page">
      <aside className="auth-art" aria-hidden="true">
        <p>See your brand through your buyers’ questions.</p>
      </aside>
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-inner">
          <Link to="/" className="inline-flex" aria-label="CiteScout home">
            <BrandLogo />
          </Link>
          <h1 id="auth-title">{signup ? 'Create your account' : 'Sign in to CiteScout'}</h1>
          <p className="auth-intro">
            {signup
              ? requestedTrial && trialAvailable
                ? 'Create a workspace to try ChatGPT Search for 7 days. No card required.'
                : 'Set up your workspace with Google or a secure email link.'
              : 'Continue with Google or a secure email link.'}
          </p>

          <Button
            type="button"
            variant="outline"
            disabled={googleLoading || sending}
            aria-busy={googleLoading}
            onClick={() => {
              void handleGoogleSignIn();
            }}
          >
            <GoogleColorIcon className="size-5" />
            {googleLoading ? 'Connecting to Google…' : 'Continue with Google'}
          </Button>

          <div className="auth-divider">or</div>
          <form
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            <div className="auth-email">
              <Label htmlFor="email">Work email</Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                readOnly={sending || sent}
                value={email}
                placeholder="you@company.com"
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
              />
            </div>
            <div ref={widget} className="auth-verification" hidden={sent} />
            {!sent && (
              <Button
                type="submit"
                disabled={sending || googleLoading || !turnstileToken}
                aria-busy={sending}
              >
                {sending ? 'Sending…' : 'Email my secure link'}
              </Button>
            )}
            <div className="auth-message" data-state={status} role="status" aria-live="polite">
              {sent && <MailCheck size={20} aria-hidden="true" />}
              {message}
            </div>
            {sent && (
              <button
                className="auth-retry"
                type="button"
                onClick={() => {
                  setStatus('idle');
                  setMessage('');
                  document.getElementById('email')?.focus();
                }}
              >
                Edit email or request another link
              </button>
            )}
            {import.meta.env.DEV && sent && turnstileToken === 'local-development' && (
              <p className="text-sm text-muted-foreground">
                Local development only. Check the dev server terminal for the link.
              </p>
            )}
          </form>

          <p className="auth-switch">
            {signup ? 'Already have an account?' : 'New to CiteScout?'}{' '}
            <Link to={{ pathname: '/login', search: switchParams.toString() }}>
              {signup ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
          <p className="auth-legal">
            Email links are single-use and expire after 10 minutes. By continuing, you agree to our{' '}
            <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.
          </p>
        </div>
      </section>
    </main>
  );
}
