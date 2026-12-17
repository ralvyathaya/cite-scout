import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronsUpDown, LoaderCircle, LogOut, UserRound, type LucideIcon } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import './account-menu.css';

// The account menu behind the sidebar avatar. Its layout (identity header, a short list of account
// destinations, sign out with progress, a bottom sheet on phones) is adapted from the Arc UI user
// menu (uiarc.dev, MIT, (c) 2026 Elia Kuratli), rebuilt on Radix DropdownMenu so keyboard and
// screen reader behaviour stay the menu semantics the app already had. The app has no dark theme
// switch, so the menu has no theme row.

const sheetQuery = '(max-width: 639px)';

function useSheet() {
  const [sheet, setSheet] = useState(() => matchMedia(sheetQuery).matches);
  useEffect(() => {
    const query = matchMedia(sheetQuery);
    const update = () => {
      setSheet(query.matches);
    };
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  }, []);
  return sheet;
}

function initials(name?: string, email?: string) {
  const words = name?.trim().split(/\s+/u).filter(Boolean) ?? [];
  if (words.length > 0)
    return words
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join('')
      .toUpperCase();
  return email ? email.slice(0, 2).toUpperCase() : null;
}

// The Google profile photo when there is one; initials for email sign-in or when the photo fails.
// no-referrer keeps Google's image host from rejecting the request or learning the app URL.
function Avatar({
  name,
  email,
  image,
  size,
}: {
  name?: string;
  email?: string;
  image?: string;
  size: 'sm' | 'md';
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const box = size === 'sm' ? 'size-7' : 'size-9';
  if (image && failed !== image)
    return (
      <img
        src={image}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => {
          setFailed(image);
        }}
        className={`account-menu-face shrink-0 rounded-full bg-surface-hover object-cover ${box}`}
      />
    );
  const letters = initials(name, email);
  return (
    <span
      aria-hidden="true"
      className={`account-menu-face grid shrink-0 place-items-center rounded-full bg-surface-hover font-medium text-text-secondary ${size === 'sm' ? 'text-meta' : 'text-sm'} ${box}`}
    >
      {letters ?? <UserRound className="size-4" />}
    </span>
  );
}

const item =
  'account-menu-item flex min-h-10 cursor-default items-center gap-2.5 rounded-md px-2.5 text-text-secondary outline-none select-none data-[highlighted]:bg-surface-hover data-[highlighted]:text-foreground [&_svg]:size-4 [&_svg]:shrink-0';

export function AccountMenu({
  email,
  name,
  image,
  planName,
  links,
  signingOut,
  onNavigate,
  onSignOut,
}: {
  email?: string;
  name?: string;
  image?: string;
  planName?: string;
  links: { label: string; path: string; Icon: LucideIcon }[];
  signingOut: boolean;
  onNavigate: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const sheet = useSheet();

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={sheet}>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          aria-label="Account"
          variant="ghost"
          // The sheet slides up under the finger. Opening on click (after the pointer is up)
          // keeps a press on the trigger from releasing on a sheet item such as Sign out.
          onPointerDown={(event) => {
            if (sheet) event.preventDefault();
          }}
          onClick={() => {
            if (sheet) setOpen(!open);
          }}
          className="workspace-sidebar-account h-11 w-full justify-start gap-2.5 px-1.5 text-left hover:bg-background data-[state=open]:bg-background"
        >
          <Avatar name={name} email={email} image={image} size="sm" />
          <span className="min-w-0 flex-1">
            {email && (
              <span className="text-meta block truncate text-foreground" title={email}>
                {email}
              </span>
            )}
            <span className={email ? 'text-meta block text-muted-foreground' : 'text-nav block'}>
              Account
            </span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      {open &&
        sheet &&
        createPortal(<div className="account-menu-scrim" aria-hidden="true" />, document.body)}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Account"
          className="workspace-theme account-menu z-[70] rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:slide-in-from-bottom-2 motion-reduce:animate-none"
        >
          <span className="account-menu-handle" aria-hidden="true" />
          <div className="flex items-center gap-3 px-2.5 pt-2 pb-2.5">
            <Avatar name={name} email={email} image={image} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground" title={email}>
                {email ?? 'Signed in'}
              </p>
              <div className="mt-1">
                {planName ? (
                  <Badge size="sm" variant="info">
                    {planName} plan
                  </Badge>
                ) : (
                  <Badge size="sm" variant="secondary">
                    No plan
                  </Badge>
                )}
              </div>
            </div>
          </div>
          <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-border" />
          {links.map(({ label, path, Icon }) => (
            <DropdownMenu.Item key={path} asChild className={item}>
              <Link to={path} onClick={onNavigate}>
                <Icon aria-hidden="true" />
                {label}
              </Link>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={`${item} data-[highlighted]:bg-danger-bg data-[highlighted]:text-danger`}
            aria-busy={signingOut || undefined}
            onSelect={(event) => {
              // Keep the menu open so the progress shows on the item; leaving the app closes it.
              event.preventDefault();
              if (signingOut) return;
              void onSignOut().finally(() => {
                setOpen(false);
              });
            }}
          >
            {signingOut ? (
              <LoaderCircle
                className="animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <LogOut aria-hidden="true" />
            )}
            {signingOut ? 'Signing out…' : 'Sign out'}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
