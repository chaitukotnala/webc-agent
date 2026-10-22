import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';

export interface EditorSpec {
  kind: 'draft' | 'organization' | 'member' | 'delete' | 'preview';
  heading: string;
  title?: string;
  body?: string;
  confirmLabel?: string;
  onSave?: (title: string, body: string) => Promise<void>;
}

/** Native modal supplies focus containment, inert background and Escape semantics. */
export function EditorDialog({ spec, onClose }: { spec: EditorSpec; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement);
  const [title, setTitle] = useState(spec.title || '');
  const [body, setBody] = useState(spec.body || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    const previous = returnFocus.current;
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      dialog.current?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !spec.onSave) return;
    setBusy(true);
    setError('');
    try { await spec.onSave(title.trim(), body.trim()); onClose(); }
    catch { setError('Unable to save this change. Your text is kept here. Check your session and workspace access, then try again.'); }
    finally { setBusy(false); }
  }
  const edit = spec.kind === 'draft';
  const field = edit || spec.kind === 'organization' || spec.kind === 'member';
  return <dialog ref={dialog} className="editor-dialog" aria-labelledby="editor-heading"
    aria-describedby="editor-description"
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')];
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={event => void submit(event)} aria-busy={busy}>
      <div className="dialog-heading"><div><p className="eyebrow">WEBC STUDIO</p><h2 id="editor-heading">{spec.heading}</h2></div>
        <button type="button" className="close-button" aria-label="Close dialog" disabled={busy} onClick={onClose}>×</button></div>
      <p id="editor-description" className="dialog-copy">{edit ? 'Shape your message. Drafts stay in this workspace; saving never publishes.'
        : spec.kind === 'preview' ? 'Local text preview only. No AI analysis or publishing has taken place.'
        : spec.kind === 'delete' ? 'This removes the selected item from this workspace.' : 'Access is verified by the server.'}</p>
      {error && <p role="alert" className="notice error">{error}</p>}
      {field && <label className="field-label">{edit ? 'Draft title' : spec.kind === 'organization' ? 'Workspace name' : 'Existing WebC user ID'}
        <input required value={title} maxLength={edit ? 120 : spec.kind === 'organization' ? 80 : 200}
          onChange={event => setTitle(event.target.value)} disabled={busy} /></label>}
      {edit && <label className="field-label">Caption<textarea aria-label="Caption" required rows={8} maxLength={2200} value={body}
        onChange={event => setBody(event.target.value)} disabled={busy} aria-describedby="caption-help" />
        <span id="caption-help" className="field-help">{body.length.toLocaleString()} / 2,200 characters · Any language can be entered; AI feedback is not available yet.</span></label>}
      {spec.kind === 'preview' && <article className="caption-preview"><span className="badge">MOCK PREVIEW</span>
        <h3>{title}</h3><p dir="auto">{body}</p></article>}
      {spec.kind === 'delete' && <p className="delete-summary">{title}</p>}
      <div className="dialog-actions">
        <button type="button" className="outline-button" disabled={busy} onClick={onClose}>{spec.kind === 'preview' ? 'Close preview' : 'Cancel'}</button>
        {spec.onSave && <button type="submit" className={spec.kind === 'delete' ? 'danger-button' : 'primary-button'}
          disabled={busy || (field && !title.trim()) || (edit && !body.trim())}>{busy ? 'Saving…' : spec.confirmLabel || 'Save draft'}</button>}
      </div>
    </form>
  </dialog>;
}



