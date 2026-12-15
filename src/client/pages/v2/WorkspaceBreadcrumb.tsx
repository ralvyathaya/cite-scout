import { ChevronRight } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { answerParent } from '../../lib/answer-navigation';

export function WorkspaceBreadcrumb({
  activePage,
  workspaceName = 'Workspace',
}: {
  activePage: string;
  workspaceName?: string;
}) {
  const location = useLocation();
  const detail = /^\/app\/observations\/[^/]+$/u.test(location.pathname);
  const legacy = /^\/app\/questions\/[^/]+$/u.test(location.pathname);
  const parent = detail ? answerParent(location.state, new URLSearchParams(location.search)) : null;
  const parts: { label: string; to?: string; mobileHidden?: boolean }[] = parent
    ? [{ label: workspaceName, mobileHidden: true }, parent, { label: 'Answer details' }]
    : legacy
      ? [
          { label: 'Monitoring', to: '/app/questions', mobileHidden: true },
          { label: 'Prompts', to: '/app/questions' },
          { label: 'Previous answers' },
        ]
      : [{ label: workspaceName, mobileHidden: true }, { label: activePage }];
  return (
    <nav aria-label="Breadcrumb" className="text-body min-w-0 text-text-secondary">
      <ol className="flex min-w-0 items-center gap-2 sm:gap-3">
        {parts.map((part, index) => (
          <li
            key={part.label}
            className={`min-w-0 items-center gap-2 sm:gap-3 ${part.mobileHidden ? 'hidden sm:flex' : 'flex'}`}
          >
            {index > 0 && (
              <ChevronRight
                className={`size-3 shrink-0 text-muted-foreground ${parts[index - 1]?.mobileHidden || (parent && index === parts.length - 1) ? 'hidden sm:block' : ''}`}
                aria-hidden="true"
              />
            )}
            {part.to ? (
              <Link
                className="truncate rounded-sm text-text-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                to={part.to}
              >
                {part.label}
              </Link>
            ) : (
              <span
                className={`truncate font-medium text-foreground ${parent && index === parts.length - 1 ? 'sr-only sm:not-sr-only' : ''}`}
                aria-current={index === parts.length - 1 ? 'page' : undefined}
              >
                {part.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
