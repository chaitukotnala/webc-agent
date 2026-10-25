import { useLayoutEffect, useRef, useState, useEffect, type FormEvent } from 'react';

export interface QuotaInfo {
  readonly used: number;
  readonly limit: number;
  readonly remaining: number;
  readonly day: string;
}

export interface SuggestionVariant {
  readonly id: string;
  readonly hook: string;
  readonly caption: string;
  readonly callToAction: string;
  readonly hashtags: readonly string[];
}

export interface GenerationResponse {
  readonly variants: readonly [SuggestionVariant, SuggestionVariant, SuggestionVariant];
  readonly metadata: {
    readonly model: string;
    readonly isSynthetic: boolean;
    readonly policyVersion: string;
    readonly promptHash: string;
    readonly language: string;
    readonly generatedAt: number;
  };
  readonly quota: QuotaInfo;
}

export interface AIDraftingDialogProps {
  readonly org: string;
  readonly api: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  readonly onClose: () => void;
  readonly onDraftSaved: () => Promise<void>;
}

export function AIDraftingDialog({ org, api, onClose, onDraftSaved }: AIDraftingDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement);

  // Form inputs
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [language, setLanguage] = useState<'en' | 'te' | 'hi'>('en');
  const [tone, setTone] = useState<'engaging' | 'professional' | 'casual' | 'educational'>('engaging');
  const [objective, setObjective] = useState<'engagement' | 'awareness' | 'promotion' | 'storytelling'>('engagement');
  const [length, setLength] = useState<'short' | 'medium' | 'long'>('medium');
  const [facts, setFacts] = useState('');

  // Generation state
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [variants, setVariants] = useState<readonly SuggestionVariant[] | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');

  // Editable draft fields
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');

  // Status
  const [loadingQuota, setLoadingQuota] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [edited, setEdited] = useState(false);
  const [replacement, setReplacement] = useState<SuggestionVariant | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current=true;return () => { mounted.current = false; }; }, []);

  // Focus trap and modal setup
  useLayoutEffect(() => {
    const previous = returnFocus.current;
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')?.focus();
    return () => {
      dialog.current?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  // Fetch initial quota
  useEffect(() => {
    let active = true;
    async function loadQuota() {
      try {
        const res = await api<{ quota: QuotaInfo }>(
          `/api/organizations/${encodeURIComponent(org)}/drafts/quota`
        );
        if (active && res?.quota) {
          setQuota(res.quota);
        }
      } catch (err: unknown) {
        if (active) {
          const msg = err instanceof Error ? err.message : 'Failed to fetch quota';
          setError(msg);
        }
      } finally {
        if (active) setLoadingQuota(false);
      }
    }
    void loadQuota();
    return () => { active = false; };
  }, [org, api]);

  function handleSelectVariant(variant: SuggestionVariant) {
    if (edited) { setReplacement(variant); return; }
    applyVariant(variant);
  }
  function applyVariant(variant: SuggestionVariant) {
    setSelectedVariantId(variant.id);
    const titleSnippet = topic.length > 50 ? `${topic.slice(0, 47)}…` : topic;
    setDraftTitle(`${titleSnippet} (${variant.id.toUpperCase()})`);
    const formatted = `${variant.hook}\n\n${variant.caption}\n\n${variant.callToAction}\n\n${variant.hashtags.join(' ')}`;
    setDraftBody(formatted);
    setEdited(false);
    setReplacement(null);
  }

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    if (generating || !topic.trim() || (quota && quota.remaining <= 0)) return;
    setGenerating(true);
    setError('');

    try {
      const payload = {
        topic: topic.trim(),
        audience: audience.trim() || undefined,
        language,
        tone,
        objective,
        length,
        facts: facts.trim() || undefined
      };

      const res = await api<GenerationResponse>(
        `/api/organizations/${encodeURIComponent(org)}/drafts/generate`,
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );
      if (!mounted.current) return;

      setVariants(res.variants);
      setQuota(res.quota);

      // Auto-select the first variant
      if (!edited && res.variants.length > 0) {
        const first = res.variants[0];
        if (first) {
          handleSelectVariant(first);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Generation failed';
      if(mounted.current)setError(msg);
    } finally {
      if(mounted.current)setGenerating(false);
    }
  }

  async function handleSaveDraft() {
    if (saving || !draftTitle.trim() || !draftBody.trim()) return;
    setSaving(true);
    setError('');

    try {
      await api(
        `/api/organizations/${encodeURIComponent(org)}/drafts`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: draftTitle.trim(),
            body: draftBody.trim()
          })
        }
      );
      if(!mounted.current)return;
      await onDraftSaved();
      if(mounted.current)onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save draft';
      if(mounted.current)setError(msg);
    } finally {
      if(mounted.current)setSaving(false);
    }
  }

  const busy = generating || saving;

  return (
    <dialog
      ref={dialog}
      className="editor-dialog ai-drafting-dialog"
      aria-labelledby="ai-drafting-heading"
      aria-describedby="ai-drafting-description"
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]'
          )
        ];
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-heading">
        <div>
          <div className="ai-heading-pill-row">
            <p className="eyebrow">AI CONTENT ASSISTANT</p>
            {quota && (
              <span className={`quota-pill ${quota.remaining === 0 ? 'quota-exhausted' : ''}`}>
                Quota: {quota.remaining} / {quota.limit} today
              </span>
            )}
          </div>
          <h2 id="ai-drafting-heading">Draft with AI Suggestions</h2>
        </div>
        <button
          type="button"
          className="close-button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <p id="ai-drafting-description" className="dialog-copy">
        Generate structured, culturally adapted caption suggestions in English, Telugu, or Hindi using a deterministic local model. Select a suggestion, refine the wording, and save it directly to your workspace drafts.
      </p>

      {replacement && <div role="alert" className="notice warning">
        <p>Replace your edited draft with this suggestion?</p>
        <button type="button" onClick={()=>applyVariant(replacement)}>Replace edited draft</button>
        <button type="button" onClick={()=>setReplacement(null)}>Keep my edits</button>
      </div>}
      {error && (
        <div role="alert" className="notice error">
          <span>{error}</span>
        </div>
      )}

      {/* Input Section */}
      <form onSubmit={e => void handleGenerate(e)} aria-busy={generating}>
        <label className="field-label">
          Topic or Brief *
          <textarea
            required
            rows={2}
            maxLength={200}
            value={topic}
            placeholder="e.g. Announcing our new weekend filter coffee tasting session"
            onChange={e => setTopic(e.target.value)}
            disabled={busy}
          />
          <span className="field-help">{topic.length} / 200 characters</span>
        </label>

        <div className="ai-grid-2col">
          <label className="field-label">
            Language
            <select
              value={language}
              onChange={e => setLanguage(e.target.value as 'en' | 'te' | 'hi')}
              disabled={busy}
            >
              <option value="en">English (Global)</option>
              <option value="te">Telugu · తెలుగు</option>
              <option value="hi">Hindi · हिन्दी</option>
            </select>
          </label>

          <label className="field-label">
            Tone
            <select
              value={tone}
              onChange={e => setTone(e.target.value as any)}
              disabled={busy}
            >
              <option value="engaging">Engaging & Warm</option>
              <option value="professional">Professional & Direct</option>
              <option value="casual">Casual & Conversational</option>
              <option value="educational">Educational & Informative</option>
            </select>
          </label>
        </div>

        <div className="ai-grid-2col">
          <label className="field-label">
            Objective
            <select
              value={objective}
              onChange={e => setObjective(e.target.value as any)}
              disabled={busy}
            >
              <option value="engagement">Audience Engagement</option>
              <option value="awareness">Brand Awareness</option>
              <option value="promotion">Product / Offer Promotion</option>
              <option value="storytelling">Storytelling</option>
            </select>
          </label>

          <label className="field-label">
            Length
            <select
              value={length}
              onChange={e => setLength(e.target.value as any)}
              disabled={busy}
            >
              <option value="short">Short (Punchy, 1-2 lines)</option>
              <option value="medium">Medium (Standard, 3-4 lines)</option>
              <option value="long">Long (In-depth, 5+ lines)</option>
            </select>
          </label>
        </div>

        <div className="ai-grid-2col">
          <label className="field-label">
            Target Audience (Optional)
            <input
              type="text"
              maxLength={100}
              value={audience}
              placeholder="e.g. Local coffee lovers, students"
              onChange={e => setAudience(e.target.value)}
              disabled={busy}
            />
          </label>

          <label className="field-label">
            Key Facts / Context (Optional)
            <input
              type="text"
              maxLength={500}
              value={facts}
              placeholder="e.g. Free admission, limited seating"
              onChange={e => setFacts(e.target.value)}
              disabled={busy}
            />
          </label>
        </div>

        <div className="ai-generate-action-row">
          <button
            type="submit"
            className="primary-button ai-generate-btn"
            disabled={busy || topic.trim().length < 3 || (quota !== null && quota.remaining <= 0)}
          >
            {generating ? 'Generating suggestions…' : '✨ Generate 3 Suggestions'}
          </button>
          {quota && quota.remaining <= 0 && (
            <span className="quota-warning-text">Daily quota of 10 requests reached for today.</span>
          )}
        </div>
      </form>

      {/* Suggestion Variants Section */}
      {variants && variants.length > 0 && (
        <section className="ai-variants-section" aria-label="Generated suggestions">
          <h3 className="ai-section-subtitle">Select a Suggestion</h3>
          <div className="ai-variants-grid" role="radiogroup" aria-label="Suggestion variants">
            {variants.map(variant => {
              const isSelected = selectedVariantId === variant.id;
              return (
                <div
                  key={variant.id}
                  className={`ai-variant-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleSelectVariant(variant)}
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      handleSelectVariant(variant);
                    }
                  }}
                >
                  <div className="ai-variant-header">
                    <span className="ai-variant-badge">
                      Variant {variant.id.toUpperCase()}
                    </span>
                    <input
                      type="radio"
                      name="suggestion-variant"
                      checked={isSelected}
                      onChange={() => handleSelectVariant(variant)}
                      aria-label={`Select Variant ${variant.id.toUpperCase()}`}
                    />
                  </div>
                  <strong className="ai-variant-hook" dir="auto">
                    {variant.hook}
                  </strong>
                  <p className="ai-variant-caption" dir="auto">
                    {variant.caption}
                  </p>
                  <p className="ai-variant-cta" dir="auto">
                    👉 {variant.callToAction}
                  </p>
                  <div className="ai-variant-tags">
                    {variant.hashtags.map(tag => (
                      <span key={tag} className="ai-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Refine and Save Section */}
          <div className="ai-editor-section">
            <h3 className="ai-section-subtitle">Customize & Save as Draft</h3>
            <label className="field-label">
              Draft Title
              <input
                required
                maxLength={120}
                value={draftTitle}
                onChange={e => { setDraftTitle(e.target.value); setEdited(true); }}
                disabled={busy}
              />
            </label>

            <label className="field-label">
              Draft Caption
              <textarea
                required
                rows={7}
                maxLength={2200}
                value={draftBody}
                onChange={e => { setDraftBody(e.target.value); setEdited(true); }}
                disabled={busy}
                dir="auto"
              />
              <span className="field-help">
                {draftBody.length.toLocaleString()} / 2,200 characters · Bounded Instagram length
              </span>
            </label>

            <div className="dialog-actions">
              <button
                type="button"
                className="outline-button"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy || !draftTitle.trim() || !draftBody.trim()}
                onClick={() => void handleSaveDraft()}
              >
                {saving ? 'Saving draft…' : 'Save as draft'}
              </button>
            </div>
          </div>
        </section>
      )}
    </dialog>
  );
}

