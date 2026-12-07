import {useMemo, type JSX} from 'react';
import type {Service} from '@core/schema/services/service';
import {fillTemplate} from '@core/youtube';
import {useThemes} from '@renderer/platform/documents/themes';
import {worshipSnapshot} from './worshipSnapshot';
import {youtubeTemplateHelpSections} from './youtubeTemplateHelpSections';
import styles from './YoutubeTemplateHelp.module.css';

interface HelpProps {
  readonly title: string;
  readonly service?: Service | undefined;
  readonly broadcastLink?: string | undefined;
}

/** Explains the template syntax and shows examples from the open service. */
export function YoutubeTemplateHelp({
  title,
  service,
  broadcastLink,
}: HelpProps): JSX.Element {
  const themes = useThemes(state => state.themes);
  const snapshot = useMemo(
    () =>
      service === undefined
        ? undefined
        : {
            ...worshipSnapshot(service, new Date(), themes),
            ...(broadcastLink === undefined ? {} : {broadcastLink}),
          },
    [service, themes, broadcastLink],
  );
  const sections = useMemo(
    () => youtubeTemplateHelpSections(snapshot),
    [snapshot],
  );
  return (
    <main className={styles.help}>
      <h1>{title}</h1>
      <nav aria-label="목차" className={styles.contents}>
        <h2>목차</h2>
        <ul>
          {sections.map(({id, title}) => (
            <li key={id}>
              <a
                href={`#${id}`}
                onClick={event => {
                  event.preventDefault();
                  const heading = document.getElementById(id);
                  heading?.focus();
                }}
              >
                {title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {sections.map(({id, title, rules, examples}) => (
        <section key={id} className={styles.section} aria-labelledby={id}>
          <h2 id={id} tabIndex={-1}>
            {title}
          </h2>
          <ul className={styles.rules}>
            {rules.map(rule => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          {examples.map(example => (
            <div key={example} className={styles.example}>
              <div>
                <div className={styles.label}>쓰는 것</div>
                <code className={styles.exampleText}>{example}</code>
              </div>
              {snapshot === undefined ? null : (
                <>
                  <span aria-hidden="true" className={styles.arrow}>
                    →
                  </span>
                  <div>
                    <div className={styles.label}>나오는 것</div>
                    <div className={styles.exampleText}>
                      {fillTemplate(example, snapshot)}
                    </div>
                  </div>
                </>
              )}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}
