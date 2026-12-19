'use client';
import {
  cloneElement,
  createContext,
  useContext,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { CompetitionFormIssue } from '../../lib/competition-errors';
const FeedbackContext = createContext<{
  issues: CompetitionFormIssue[];
  prefix: string;
}>({ issues: [], prefix: '' });
const fieldId = (prefix: string, path: string) =>
  `${prefix}-${path.replaceAll('.', '-')}`;
export function FormFeedback({
  issues,
  children,
}: {
  issues: CompetitionFormIssue[];
  children: ReactNode;
}) {
  const prefix = useId();
  return (
    <FeedbackContext.Provider value={{ issues, prefix }}>
      {children}
    </FeedbackContext.Provider>
  );
}
export function FormField({
  label,
  path,
  children,
  hint,
  group = false,
}: {
  label: string;
  path: string;
  hint?: string;
  group?: boolean;
  children: ReactElement<{
    id?: string;
    name?: string;
    required?: boolean;
    tabIndex?: number;
    'aria-labelledby'?: string;
    'aria-invalid'?: boolean;
    'aria-describedby'?: string;
  }>;
}) {
  const { issues, prefix } = useContext(FeedbackContext),
    id = fieldId(prefix, path);
  const errors = issues.filter((issue) => issue.path === path);
  return (
    <div className="form-field">
      {group ? (
        <span id={`${id}-label`}>{label}</span>
      ) : (
        <label
          className={children.props.required ? 'required-field' : undefined}
          htmlFor={id}
        >
          {label}
        </label>
      )}
      {cloneElement(children, {
        id,
        ...(group
          ? { tabIndex: -1, 'aria-labelledby': `${id}-label` }
          : { name: path }),
        'aria-invalid': errors.length > 0,
        'aria-describedby':
          [hint && `${id}-hint`, errors.length ? `${id}-error` : undefined]
            .filter(Boolean)
            .join(' ') || undefined,
      })}
      {hint && (
        <small className="field-hint" id={`${id}-hint`}>
          {hint}
        </small>
      )}
      {errors.length > 0 && (
        <small className="field-error" id={`${id}-error`}>
          {errors.map((error) => error.message).join(' ')}
        </small>
      )}
    </div>
  );
}
export function FormErrorSummary() {
  const { issues, prefix } = useContext(FeedbackContext);
  if (!issues.length) return null;
  return (
    <div
      role="alert"
      aria-label="Errori di compilazione"
      className="form-error-summary"
    >
      <p>Controlla i campi indicati prima di salvare:</p>
      <ul>
        {issues.map((issue, index) => (
          <li key={`${issue.path}-${index}`}>
            <a
              href={`#${fieldId(prefix, issue.path)}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(fieldId(prefix, issue.path))?.focus();
              }}
            >
              {issue.label}: {issue.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Uses the same generated IDs as fields, including focusable field groups. */
export function FormFieldLink({
  path,
  children,
}: {
  path: string;
  children: ReactNode;
}) {
  const { prefix } = useContext(FeedbackContext);
  const id = fieldId(prefix, path);
  return (
    <a
      href={`#${id}`}
      onClick={(event) => {
        event.preventDefault();
        const field = document.getElementById(id);
        field?.focus();
        field?.scrollIntoView({ block: 'center', behavior: 'instant' });
      }}
    >
      {children}
    </a>
  );
}
