import { useState } from 'react';
import { StateBlock } from '../../components/app';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { notify } from '../../lib/notify';
import { api, useResource } from '../v2/api';

interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

const day = (value: string | null) => (value ? value.slice(0, 10) : 'Never');

/** "Connected AI tools" card: create, copy once, list and revoke personal access tokens. */
export function AiTools() {
  const list = useResource<{ tokens: TokenRow[] }>('/api/mcp-tokens');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const tokens = list.data?.tokens ?? [];

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api<{ token: string }>('/api/mcp-tokens', { name: trimmed });
      setFresh(created.token);
      setName('');
      await list.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the token.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/mcp-tokens/${encodeURIComponent(id)}`, undefined, 'DELETE');
      await list.reload();
      notify('success', 'Token revoked');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not revoke the token.');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh);
      notify('success', 'Token copied');
    } catch {
      setError('Copy failed. Select the token and copy it by hand.');
    }
  }

  return (
    <Card aria-labelledby="ai-tools-title">
      <CardHeader>
        <CardTitle id="ai-tools-title">Connected AI tools</CardTitle>
        <CardDescription>
          Let a coding tool read your AI visibility with a personal access token. Tokens are
          read-only. You can have up to 5.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {fresh ? (
          <div className="space-y-2 rounded-md border p-3" role="status">
            <p className="text-sm font-medium">
              Copy this token now. It is shown once and cannot be shown again.
            </p>
            <code className="block break-all rounded bg-muted p-2 text-xs">{fresh}</code>
            <div className="flex gap-2">
              <Button type="button" size="sm" onClick={() => void copy()}>
                Copy token
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFresh(null);
                }}
              >
                I saved it
              </Button>
            </div>
          </div>
        ) : null}

        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <div className="grid flex-1 gap-1">
            <Label htmlFor="ai-tool-name">Token name</Label>
            <Input
              id="ai-tool-name"
              value={name}
              maxLength={60}
              placeholder="Claude Code on my laptop"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </div>
          <Button type="submit" disabled={busy || name.trim() === ''}>
            Create token
          </Button>
        </form>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {list.error ? (
          <p role="alert" className="text-sm text-destructive">
            {list.error.message}
          </p>
        ) : tokens.length === 0 ? (
          <StateBlock
            variant="empty"
            title="No tokens yet."
            description="Create a token to connect Claude Code, Codex or Cursor."
            className="py-6"
            primaryAction={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => document.getElementById('ai-tool-name')?.focus()}
              >
                Create your first token
              </Button>
            }
          />
        ) : (
          <ul className="divide-y">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{token.name}</p>
                  <p className="text-muted-foreground">
                    {token.prefix}… · Created {day(token.createdAt)} · Last used{' '}
                    {day(token.lastUsedAt)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Revoke ${token.name}`}
                  onClick={() => void revoke(token.id)}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
