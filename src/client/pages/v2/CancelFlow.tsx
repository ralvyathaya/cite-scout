import { useId, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../components/ui/alert-dialog';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/textarea';
import { cancelReasons, type CancelReason } from '../../../shared/cancel-reasons';
import { api } from './api';
import './cancel-flow.css';

/**
 * Two-step cancel: an optional reason, then what the customer keeps, then the Dodo portal where
 * the real cancel happens. Skipping the survey still reaches the portal, and a failed survey save
 * never blocks it.
 */
export function CancelFlow({
  disabled,
  onContinue,
}: {
  disabled: boolean;
  onContinue: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'reason' | 'keep'>('reason');
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();

  function reset(next: boolean) {
    setOpen(next);
    if (!next) {
      setStep('reason');
      setReason(null);
      setNote('');
    }
  }

  async function continueToPortal() {
    if (busy) return;
    setBusy(true);
    try {
      if (reason) {
        const trimmed = note.trim();
        await api('/api/billing/cancel-reason', trimmed ? { reason, note: trimmed } : { reason })
          // The survey is optional; the portal opens even when saving the reason fails.
          .catch(() => undefined);
      }
      await onContinue();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={reset}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" disabled={disabled}>
          Cancel subscription
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        {step === 'reason' ? (
          <div key="reason" className="cancel-flow-step grid gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>Before you go</AlertDialogTitle>
              <AlertDialogDescription>
                Why are you cancelling? This is optional and helps us improve.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <fieldset
              role="radiogroup"
              aria-labelledby={`${id}-legend`}
              className="cancel-flow-reasons"
            >
              <legend id={`${id}-legend`} className="sr-only">
                Cancel reason
              </legend>
              {cancelReasons.map((item) => (
                <label key={item.id} className="cancel-flow-reason">
                  <input
                    type="radio"
                    name={`${id}-reason`}
                    value={item.id}
                    checked={reason === item.id}
                    onChange={() => {
                      setReason(item.id);
                    }}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-1">
              <label htmlFor={`${id}-note`} className="text-sm font-medium">
                Anything else? (optional)
              </label>
              <Textarea
                id={`${id}-note`}
                value={note}
                maxLength={500}
                rows={3}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            </div>
            <AlertDialogFooter>
              <Button
                variant="ghost"
                onClick={() => {
                  setReason(null);
                  setNote('');
                  setStep('keep');
                }}
              >
                Skip
              </Button>
              <Button
                disabled={!reason}
                onClick={() => {
                  setStep('keep');
                }}
              >
                Next
              </Button>
            </AlertDialogFooter>
          </div>
        ) : (
          <div key="keep" className="cancel-flow-step grid gap-4">
            <AlertDialogHeader>
              <AlertDialogTitle>What you keep</AlertDialogTitle>
              <AlertDialogDescription>
                You finish cancelling in the billing portal.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <ul className="cancel-flow-keep">
              <li>Cancelling stops renewal. Nothing is charged after this period.</li>
              <li>Monitoring stays on until the end of the paid period.</li>
              <li>Saved answers stay available to read after that.</li>
            </ul>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Keep subscription</AlertDialogCancel>
              <Button
                variant="destructive"
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={() => void continueToPortal()}
              >
                {busy ? 'Opening billing portal…' : 'Continue to cancel'}
              </Button>
            </AlertDialogFooter>
          </div>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
