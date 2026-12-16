import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { BrandLogo } from '@/client/components/BrandLogo';
import { trialSignupPath, usePublicConfig } from '@/client/lib/public-config';
import './marketing.css';

const productLinks = [
  ['Product', '/#product'],
  ['How it works', '/#how-it-works'],
  ['Pricing', '/pricing'],
] as const;

function Logo() {
  return (
    <Link to="/" aria-label="CiteScout home">
      <BrandLogo />
    </Link>
  );
}

export function Header({ overHero = false }: { overHero?: boolean }) {
  const { pathname, hash, key } = useLocation();
  const trialAvailable = usePublicConfig()?.geoTrialAvailable === true;
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(() => window.scrollY > 16);
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [hash, key]);

  useEffect(() => {
    if (!overHero) return;
    function onScroll() {
      setScrolled(window.scrollY > 16);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, [overHero]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <header
      ref={header}
      className="site-header"
      data-hero={overHero}
      data-transparent={overHero && !scrolled && !open}
      onClick={(event) => {
        if ((event.target as Element).closest('a')) setOpen(false);
      }}
    >
      <div className="site-width site-bar">
        <Logo />
        <button
          type="button"
          ref={toggle}
          className="site-toggle"
          aria-label="Toggle navigation"
          aria-controls="public-navigation"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="public-navigation" aria-label="Main navigation" data-open={open}>
          <div className="site-links">
            {productLinks.map(([label, to]) => (
              <Link key={to} to={to} aria-current={pathname + hash === to ? 'location' : undefined}>
                {label}
              </Link>
            ))}
          </div>
          <div className="site-access">
            <Link to="/login">Sign in</Link>
            <Link
              to={trialAvailable ? trialSignupPath : '/login?mode=signup'}
              className="site-start"
            >
              {trialAvailable ? 'Start free trial' : 'Get started'}{' '}
              <ArrowUpRight size={15} aria-hidden />
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  const trialAvailable = usePublicConfig()?.geoTrialAvailable === true;
  return (
    <footer className="site-footer">
      <div className="site-width">
        {/* Layout adapted from the Arc UI site footer (uiarc.dev, MIT, (c) 2026 Elia Kuratli):
            intro, link columns, a quiet legal row and a large fading mark. CSS only, no motion. */}
        <div className="site-footer-grid">
          <div className="site-footer-intro">
            <Logo />
            <p>Track your brand in AI answers and follow the citations back to their sources.</p>
            <Link
              to={trialAvailable ? trialSignupPath : '/login?mode=signup'}
              className="site-footer-cta"
            >
              {trialAvailable ? 'Start free trial' : 'Get started'}
              <ArrowUpRight size={15} aria-hidden />
            </Link>
          </div>
          <nav aria-label="Product">
            <h2>Product</h2>
            <Link to="/#product">Overview</Link>
            <Link to="/demo">Demo</Link>
            <Link to="/pricing">Pricing</Link>
          </nav>
          <nav aria-label="Account">
            <h2>Account</h2>
            <Link to="/login">Sign in</Link>
            <a href="mailto:support@cite-scout.com">Support</a>
          </nav>
        </div>
        <div className="site-footer-bottom">
          <p className="site-copyright">
            © {String(new Date().getUTCFullYear())} CiteScout. All rights reserved.
          </p>
          <nav aria-label="Legal" className="site-footer-legal">
            <Link to="/privacy">Privacy Policy</Link>
            <Link to="/terms">Terms</Link>
          </nav>
        </div>
      </div>
      <div className="site-footer-mark" aria-hidden="true">
        CiteScout
      </div>
    </footer>
  );
}
