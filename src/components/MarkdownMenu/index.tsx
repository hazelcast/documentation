import React, {useEffect, useRef, useState, type ReactNode} from 'react';
import clsx from 'clsx';
import Head from '@docusaurus/Head';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {Check, ChevronDown, Copy, Download, FileText} from 'react-feather';

import styles from './styles.module.css';

// Copies or downloads the page's Markdown copy, which plugins/markdown-pages writes next to the HTML at build time.
// That plugin skips unlisted pages, so they get no menu. The file exists only in a build: on the dev server both
// actions fail. HIVE has no dropdown (its ContextMenu opens on right-click only), so this uses Infima's, as the
// navbar's version dropdown does.
// The menu also adds a <link rel="alternate" type="text/markdown"> to the page's head, which tells an agent that reads
// the HTML where the Markdown copy is.

type CopyState = 'idle' | 'copied' | 'failed';

export default function MarkdownMenu(): ReactNode {
  const {permalink, unlisted} = useDoc().metadata;
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<CopyState>('idle');
  const root = useRef<HTMLDivElement>(null);

  // Close on a click outside or on Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (copy === 'idle') return undefined;
    const timer = setTimeout(() => setCopy('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copy]);

  if (unlisted) return null;
  // A version's root doc has a trailing slash (/hazelcast/5.7/) but its copy is /hazelcast/5.7.md.
  const href = `${permalink.replace(/\/$/, '')}.md`;

  const copyMarkdown = () => {
    setOpen(false);
    // The fetch goes inside the ClipboardItem: Safari allows a clipboard write only while the click is being handled.
    const text = fetch(href).then((response) => {
      if (!response.ok) throw new Error(`${response.status} ${href}`);
      return response.blob().then((blob) => new Blob([blob], {type: 'text/plain'}));
    });
    navigator.clipboard
      .write([new ClipboardItem({'text/plain': text})])
      .then(() => setCopy('copied'))
      .catch(() => setCopy('failed'));
  };

  const label = {idle: 'Markdown', copied: 'Copied', failed: 'Copy failed'}[copy];

  return (
    <div ref={root} className={clsx('dropdown', 'dropdown--right', open && 'dropdown--show')}>
      <Head>
        <link rel="alternate" type="text/markdown" href={href} />
      </Head>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}>
        {copy === 'copied' ? <Check size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
        <span aria-live="polite">{label}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
      <ul className={clsx('dropdown__menu', styles.menu)} role="menu">
        <li role="none">
          <button type="button" role="menuitem" className={clsx('dropdown__link', styles.item)} onClick={copyMarkdown}>
            <Copy size={14} aria-hidden />
            Copy Markdown
          </button>
        </li>
        <li role="none">
          <a role="menuitem" className={clsx('dropdown__link', styles.item)} href={href} download onClick={() => setOpen(false)}>
            <Download size={14} aria-hidden />
            Download Markdown
          </a>
        </li>
      </ul>
    </div>
  );
}
