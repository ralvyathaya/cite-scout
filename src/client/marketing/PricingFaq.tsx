import { Plus } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { publicPlans } from '@/shared/plans';

const pricingFaq = [
  {
    question: 'What does every plan include?',
    answer: `Starter, Growth and Pro include one brand workspace, Answers, Sources, Competitors, Diagnoses, Action Playbook and comparable follow-up measurements. The difference is capacity: ${publicPlans.map((plan) => `${plan.name} has ${String(plan.promptLimit)} active prompts and ${String(plan.dailyChecks)} daily checks`).join('; ')}. New plan sales remain closed until release checks are complete.`,
  },
  {
    question: 'What does CiteScout observe?',
    answer:
      'Each plan starts with Perplexity, OpenAI Web Search API, and Google AI Overviews. You can add Claude in Settings. With Claude enabled, a full round takes more checks than your daily allowance. API results can differ from consumer apps. A saved answer is a sample. A brand mention does not establish a ranking, recommendation, or change in revenue.',
  },
  {
    question: 'What is included in the pilot?',
    answer:
      'The guided pilot uses your account’s single free trial. It starts with three fixed questions on Perplexity. We schedule a follow-up for successful checks 72 hours after the first round ends. Availability and usage limits can delay checks. The pilot lasts 14 days from your first check. No card required.',
  },
  {
    question: 'How are checks counted?',
    answer:
      'One check means one prompt on one engine. Manual and scheduled checks share the daily allowance, with at most one new check for the same prompt and engine per UTC day. Reading or refreshing saved evidence does not use checks. Unused capacity does not roll over. An attempted check may return a partial answer or no AI answer.',
  },
  {
    question: 'How does annual billing work?',
    answer: `Annual subscriptions are billed upfront: ${publicPlans.map((plan) => `${plan.name} $${plan.annualPriceUsd.toLocaleString('en-US')}/year`).join(', ')}. This saves 16.7% compared with twelve monthly payments. Daily allowances stay the same throughout the year; annual billing does not provide a year of checks at once. Prices exclude applicable taxes.`,
  },
  {
    question: 'Can I change my prompts and competitors later?',
    answer:
      'The trial question set and brand configuration stay fixed while it runs. Paid plans allow prompt changes within the selected plan limit and up to three tracked competitors. Replacing a captured prompt keeps its history and starts a new comparison baseline. A downgrade preserves saved prompts and asks you to choose which remain active if you exceed the new limit.',
  },
  {
    question: 'Can I cancel anytime?',
    answer:
      'Yes, from the self-serve billing portal. Cancelling stops renewal; monitoring remains available until the end of the paid period, subject to usage and availability. Saved answers remain available to read after monitoring access ends.',
  },
  {
    question: 'What if my brand is missing or nothing changes?',
    answer:
      'Inspect the original answer and its supporting sources. A follow-up with no detected change is a valid result. CiteScout does not promise visibility gains, rankings or revenue.',
  },
] as const;

const trialItem = {
  question: 'What is included in the 7-day trial?',
  answer:
    'One website, three buyer questions in ChatGPT Search and one scheduled follow-up. Each account gets one free trial, including any guided pilot. Your trial starts when you request the first check. You can keep reading the results after it ends. A paid subscription starts only when you choose a plan and complete checkout.',
};

/**
 * Pricing FAQ. Layout adapted from the Arc UI FAQ section, accordion variant (uiarc.dev, MIT,
 * (c) 2026 Elia Kuratli): one open answer at a time, a plus icon that turns, ArrowUp/ArrowDown/
 * Home/End between questions and a contact row. CSS only (marketing.css), no motion library.
 */
export function PricingFaq({ trialAvailable }: { trialAvailable: boolean }) {
  const items = pricingFaq.map((item) =>
    trialAvailable && item.question === 'What is included in the pilot?' ? trialItem : item,
  );
  const [open, setOpen] = useState<number | null>(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1;
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % items.length
        : event.key === 'ArrowUp'
          ? (index - 1 + items.length) % items.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    buttons.current[next]?.focus();
  }

  return (
    <section className="pricing-faq" aria-labelledby="faq-heading">
      <h2 id="faq-heading">Frequently asked questions</h2>
      <div className="pricing-faq-list">
        {items.map((item, index) => {
          const isOpen = open === index;
          return (
            <div key={item.question} className="pricing-faq-item" data-open={isOpen}>
              <h3>
                <button
                  type="button"
                  ref={(element) => {
                    buttons.current[index] = element;
                  }}
                  id={`pricing-question-${String(index)}`}
                  aria-expanded={isOpen}
                  aria-controls={`pricing-answer-${String(index)}`}
                  onClick={() => {
                    setOpen(isOpen ? null : index);
                  }}
                  onKeyDown={(event) => {
                    onKeyDown(event, index);
                  }}
                >
                  <span>{item.question}</span>
                  <Plus className="pricing-faq-icon" size={18} aria-hidden="true" />
                </button>
              </h3>
              <p
                id={`pricing-answer-${String(index)}`}
                role="region"
                aria-labelledby={`pricing-question-${String(index)}`}
                hidden={!isOpen}
              >
                {item.answer}
              </p>
            </div>
          );
        })}
      </div>
      <p className="pricing-faq-contact">
        Still have questions? Email{' '}
        <a href="mailto:support@cite-scout.com">support@cite-scout.com</a>.
      </p>
    </section>
  );
}
