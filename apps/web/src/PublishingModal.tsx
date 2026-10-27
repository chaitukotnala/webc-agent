import {AuthenticatedVideo} from './AuthenticatedVideo.tsx';
import {VideoUpload} from './VideoUpload.tsx';
import {CarouselSelection} from './CarouselSelection.tsx';
import { useLayoutEffect, useRef, useState, useEffect, type FormEvent } from 'react';
import {AuthenticatedImage} from './AuthenticatedImage.tsx';
import {scheduleChoices,submissionKey,type Submission} from './publishing-workflow.ts';
import {verifiedPublishingCapability,type PublishingCapability} from './instagram-oauth.ts';

type Capability=PublishingCapability;
interface Execution {children?:{ordinal:number;state:string}[];state:string;reason:string;cancelRequested:boolean;mediaId:string|null}
interface DispatchEvent {operation:string;phase:string;outcome:string;created_at:number;attempt_id:string}

export interface Draft {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly provider: string;
  readonly status: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface MediaAsset {
  readonly id: string;
  readonly filename: string;
  readonly mime_type: string;
  readonly video?:{durationMs:number;format:string;verification:string;videoCodec:string};
  readonly byte_size: number;
  readonly width: number;
  readonly height: number;
  readonly aspect_ratio: number;
  readonly sha256_hash: string;
  readonly status: 'quarantined' | 'ready' | 'deleted';
}

export interface InstagramConnection {
  readonly id: string;
  readonly kind: 'short' | 'long';
  readonly expiresAt: number;
  readonly expired: boolean;
  readonly refreshDue?: boolean;
}

export interface InstagramProfile {
  readonly userId: string;
  readonly username: string;
}

export interface PhotoManifest {
  readonly schemaVersion: 1|2|3;
  readonly kind: 'PHOTO'|'CAROUSEL'|'REEL';
  readonly items?:{assetId:string;assetSha256:string}[];
  readonly organizationId: string;
  readonly draftId: string;
  readonly draftVersion: number;
  readonly connectionId: string;
  readonly connectionGeneration: number;
  readonly publishingAccountId: string;
  readonly grantVersion: number;
  readonly assetId: string;
  readonly assetSha256: string;
  readonly caption: string;
  readonly scheduledUtc: string | null;
  readonly timeZone: string;
  readonly consentVersion: 'photo-publish-v1'|'carousel-publish-v1'|'reel-publish-v1';
}

export interface PhotoPreviewResponse {
  readonly manifest: PhotoManifest;
  readonly digest: string;
  readonly publishEligible: boolean;
  readonly dispatchEnabled: boolean;
  readonly warning?: string;
}

export interface PhotoJob {
  readonly id: string;
  readonly approval_id: string;
  readonly state: 'queued' | 'scheduled' | 'canceled' | 'simulated';
  readonly due_at: number;
  readonly expires_at: number;
  readonly fingerprint: string;
}

export interface PublishingModalProps {
  readonly actorId?: string;
  readonly org: string;
  readonly isOwner: boolean;
  readonly drafts: readonly Draft[];
  readonly initialDraftId?: string | undefined;
  readonly connections: readonly InstagramConnection[];
  readonly profiles: Record<string, InstagramProfile>;
  readonly api: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  readonly onClose: () => void;
  readonly onJobCreated?: (() => void) | undefined;
  readonly capabilityRevision?:number;
  readonly onManageConnection?:()=>void;
}

export function PublishingModal({
  actorId = 'session',
  org,
  isOwner,
  drafts,
  initialDraftId,
  connections,
  profiles,
  api,
  onClose,
  onJobCreated,
  capabilityRevision=0,
  onManageConnection
}: PublishingModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef(document.activeElement);

  // Form selections
  const [selectedDraftId, setSelectedDraftId] = useState(initialDraftId || drafts[0]?.id || '');
  const [selectedAssetId, setSelectedAssetId] = useState('');
  const [contentKind,setContentKind]=useState<'PHOTO'|'CAROUSEL'|'REEL'>('PHOTO');
  const [carouselIds,setCarouselIds]=useState<string[]>([]);
  const [schedulerAvailable,setSchedulerAvailable]=useState(false);
  const [selectedConnectionId, setSelectedConnectionId] = useState(connections[0]?.id || '');

  // Scheduling state
  const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'scheduled'>('immediate');
  const [localScheduledTime, setLocalScheduledTime] = useState('');
  const [computedUtc, setComputedUtc] = useState<string | null>(null);
  const choices=scheduleMode==='scheduled'?scheduleChoices(localScheduledTime,userTimeZone):[];
  const [capability,setCapability]=useState<Capability|null>(null);
  const [mockAvailable,setMockAvailable]=useState(false);
  const [execution,setExecution]=useState<Execution|null>(null);
  const [history,setHistory]=useState<DispatchEvent[]>([]);
  const mounted=useRef(true);
  const lock=useRef(false);
  const recoveryKey=submissionKey(actorId,org);
  const [submission,setSubmission]=useState<Submission|null>(()=>{
    try {const value=JSON.parse(sessionStorage.getItem(recoveryKey)??'null') as Submission|null;
      return value&&/^[a-f0-9]{64}$/.test(value.digest)&&typeof value.key==='string'?value:null;
    }catch{return null;}
  });
  const saveSubmission=(s:Submission)=>{sessionStorage.setItem(recoveryKey,JSON.stringify(s));if(mounted.current)setSubmission(s);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);

  // Data fetching
  const [mediaAssets, setMediaAssets] = useState<readonly MediaAsset[]>([]);
  const [existingJobs, setExistingJobs] = useState<readonly PhotoJob[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // Preview & Approval state
  const [preview, setPreview] = useState<PhotoPreviewResponse | null>(null);
  const [activeJob, setActiveJob] = useState<PhotoJob | null>(null);
  const [ownerConsentChecked, setOwnerConsentChecked] = useState(false);

  // UI state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  // Selected entities
  const [editedDraft,setEditedDraft]=useState<Draft|null>(null);
  const [captionEdit,setCaptionEdit]=useState<string|null>(null);
  const selectedDraft = editedDraft?.id===selectedDraftId?editedDraft:drafts.find(d => d.id === selectedDraftId);
  const selectedAsset = mediaAssets.find(a => a.id === (contentKind==='CAROUSEL'?carouselIds[0]:selectedAssetId));
  const eligibleAssets=mediaAssets.filter(a=>a.mime_type===(contentKind==='REEL'?'video/mp4':'image/jpeg'));
  const selectedConnection = connections.find(c => c.id === selectedConnectionId);
  const selectedProfile = selectedConnection ? profiles[selectedConnection.id] : undefined;

  // Stale check
  const isDraftStale = Boolean(
    preview && selectedDraft && selectedDraft.version !== preview.manifest.draftVersion
  );

  // Focus trap and modal setup
  useLayoutEffect(() => {
    const previous = returnFocus.current;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  // Compute UTC when local scheduled time changes
  useEffect(() => {
    if (scheduleMode === 'immediate' || !localScheduledTime) {
      setComputedUtc(null);
      return;
    }
    try {
      const matches=scheduleChoices(localScheduledTime,userTimeZone);
      setComputedUtc(matches.length===1?matches[0]!:null);
    } catch {
      setComputedUtc(null);
    }
  }, [scheduleMode, localScheduledTime]);

  useEffect(()=>{
    let active=true;setCapability(null);
    if(selectedConnectionId)void api<{capability:Capability}>(`/api/organizations/${encodeURIComponent(org)}/instagram/publishing/capability?connectionId=${encodeURIComponent(selectedConnectionId)}`)
      .then(r=>{if(active)setCapability(r.capability);}).catch(()=>{if(active)setCapability({connectionId:selectedConnectionId,canPublish:false,state:'unlinked',accountType:null,publishingAccountId:null,expiresAt:null,expired:false,reasons:['Publishing permission could not be verified.']});});
    return()=>{active=false;};
  },[org,selectedConnectionId,api,capabilityRevision]);

  // Load Media Assets and existing Jobs
  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingData(true);
      try {
        const assetsRes = await api<{ assets: MediaAsset[] }>(
          `/api/organizations/${encodeURIComponent(org)}/media`
        );
        if (active && assetsRes?.assets) {
          const readyAssets = assetsRes.assets.filter(a => a.status === 'ready');
          setMediaAssets(readyAssets);
          if (readyAssets.length > 0 && !selectedAssetId) {
            setSelectedAssetId(readyAssets[0]!.id);
          }
        }

        if (isOwner) {
          const jobsRes = await api<{ jobs: PhotoJob[];mockExecutionAvailable?:boolean;schedulerAvailable?:boolean }>(
            `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs`
          );
          if (active && jobsRes?.jobs) {
            setExistingJobs(jobsRes.jobs);
            setMockAvailable(jobsRes.mockExecutionAvailable===true);setSchedulerAvailable(jobsRes.schedulerAvailable===true);
            if(submission?.jobId) setActiveJob(jobsRes.jobs.find(j=>j.id===submission.jobId)??null);
          }
        }
      } catch (err: unknown) {
        if (active) {
          const msg = err instanceof Error ? err.message : 'Failed to load publishing requirements';
          setError(msg);
        }
      } finally {
        if (active) setLoadingData(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [org, api, isOwner]);

  // Reset preview when core inputs change
  function resetPreview() {
    setPreview(null);
    setOwnerConsentChecked(false);
    setError('');
  }

  // Request Canonical Preview
  async function handleGeneratePreview(e?: FormEvent) {
    if (e) e.preventDefault();
    if (busy || !selectedDraft || !selectedAsset || captionEdit!==null || !selectedConnectionId) return;

    setBusy(true);
    setError('');
    setStatusNotice('');

    try {
      const payload = {
        draftId: selectedDraft.id,
        connectionId: selectedConnectionId,
        assetId: selectedAsset.id,
        ...(contentKind==='REEL'?{kind:'REEL'}:{}),...(contentKind==='CAROUSEL'?{assetIds:carouselIds}:{}),
        scheduledUtc: scheduleMode === 'scheduled' ? computedUtc : null,
        timeZone: userTimeZone,
        localTime: scheduleMode === 'scheduled' ? localScheduledTime : undefined
      };

      const res = await api<PhotoPreviewResponse>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/previews`,
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );

      if(!mounted.current)return;
      setPreview(res);
      setStatusNotice('Canonical manifest generated and cryptographically verified.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to generate publishing preview';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  // Owner Approve & Enqueue Job
  async function handleApproveAndEnqueue() {
    if (lock.current || busy || !preview || !isOwner || !ownerConsentChecked || isDraftStale || submission?.jobId) return;
    if(submission && submission.digest!==preview.digest){setError('Recover the pending submission before starting a different approval.');return;}
    lock.current=true;

    setBusy(true);
    setError('');
    setStatusNotice('');

    try {
      const approvePayload = {
        draftId: preview.manifest.draftId,
        connectionId: preview.manifest.connectionId,
        assetId: preview.manifest.assetId,
        ...(preview.manifest.kind==='REEL'?{kind:'REEL'}:{}),...(preview.manifest.kind==='CAROUSEL'?{assetIds:preview.manifest.items?.map(x=>x.assetId)}:{}),
        scheduledUtc: preview.manifest.scheduledUtc,
        timeZone: preview.manifest.timeZone,
        localTime: scheduleMode === 'scheduled' ? localScheduledTime : undefined,
        digest: preview.digest,
        consent: preview.manifest.consentVersion
      };

      let pending:Submission=submission??{digest:preview.digest,key:crypto.randomUUID(),approval:approvePayload};
      saveSubmission(pending);
      const approvalRes = pending.approvalId?{id:pending.approvalId}:await api<{ id: string; digest: string; expiresAt: number; publishEligible: boolean }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/approvals`,
        {
          method: 'POST',
          body: JSON.stringify(approvePayload)
        }
      );
      pending={...pending,approvalId:approvalRes.id};saveSubmission(pending);
      if(!mounted.current)return;
      const jobRes = await api<{ job: PhotoJob }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs`,
        {
          method: 'POST',
          body: JSON.stringify({
            approvalId: approvalRes.id,
            idempotencyKey:pending.key,
            digest: preview.digest
          })
        }
      );
      saveSubmission({...pending,jobId:jobRes.job.id});
      if(!mounted.current)return;
      setActiveJob(jobRes.job);
      setStatusNotice(`Approval recorded. Job ${jobRes.job.id.slice(0, 8)} durably ${jobRes.job.state}.`);

      // Refresh job list
      const updatedJobs = await api<{ jobs: PhotoJob[] }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs`
      );
      if (mounted.current && updatedJobs?.jobs) setExistingJobs(updatedJobs.jobs);

      if (onJobCreated) onJobCreated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Approval or enqueue failed';
      setError(msg);
    } finally {
      lock.current=false;if(mounted.current)setBusy(false);
    }
  }

  async function recoverSubmission() {
    if(!submission||busy)return;
    setBusy(true);setError('');
    try {
      const prefix=`/api/organizations/${encodeURIComponent(org)}/instagram/publishing`;
      const approval=submission.approvalId?{id:submission.approvalId}:await api<{id:string}>(prefix+'/approvals',{method:'POST',body:JSON.stringify(submission.approval)});
      const pending={...submission,approvalId:approval.id};saveSubmission(pending);
      if(!mounted.current)return;
      const r=await api<{job:PhotoJob}>(prefix+'/jobs',{method:'POST',body:JSON.stringify({approvalId:approval.id,digest:pending.digest,idempotencyKey:pending.key})});
      saveSubmission({...pending,jobId:r.job.id});if(mounted.current){setActiveJob(r.job);setStatusNotice('Original submission recovered.');}
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Recovery unavailable');}
    finally{if(mounted.current)setBusy(false);}
  }
  async function inspectJob(id:string,step=false) {
    if(busy)return;setBusy(true);setError('');
    try {
      const prefix=`/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs/${encodeURIComponent(id)}`;
      const r=await api<{execution:Execution}>(prefix+(step?'/step':'/execution'),step?{method:'POST',body:'{}'}:{});
      const h=await api<{history:DispatchEvent[]}>(prefix+'/history');
      if(mounted.current){setExecution(r.execution);setHistory(h.history);setActiveJob(existingJobs.find(j=>j.id===id)??activeJob);setStatusNotice(`Mock execution: ${r.execution.state}. ${r.execution.reason}`);}
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Execution unavailable');}
    finally{if(mounted.current)setBusy(false);}
  }

  // Cancel Job
  async function handleCancelJob(jobId: string) {
    if (busy) return;
    setBusy(true);
    setError('');

    try {
      const res = await api<{ job: PhotoJob;execution?:Execution }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs/${encodeURIComponent(jobId)}/cancel`,
        {
          method: 'POST',
          body: JSON.stringify({})
        }
      );

      if(!mounted.current)return;
      if(res.execution)setExecution(res.execution);
      if (activeJob && activeJob.id === jobId) {
        setActiveJob(res.job);
      }

      setStatusNotice(res.execution?.cancelRequested&&res.execution.state!=='canceled'?
        `Cancellation requested; current outcome is ${res.execution.state}. No remote undo is promised.`:
        `Job ${jobId.slice(0,8)} state: ${res.execution?.state??res.job.state}.`);

      // Refresh jobs list
      const updatedJobs = await api<{ jobs: PhotoJob[] }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/publishing/jobs`
      );
      if (updatedJobs?.jobs) setExistingJobs(updatedJobs.jobs);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel job';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  // Aspect ratio validator helper
  const isAspectRatioValid = selectedAsset ? contentKind==='REEL'?selectedAsset.mime_type==='video/mp4'&&!!selectedAsset.video:selectedAsset.mime_type==='image/jpeg'&&selectedAsset.aspect_ratio>=0.8&&selectedAsset.aspect_ratio<=1.91:false;
  const isSizeValid = selectedAsset ? selectedAsset.byte_size <= 2_000_000 : false;
  const mediaEligibilityBlocked = Boolean(selectedAsset && (!isAspectRatioValid || !isSizeValid)) || contentKind==='CAROUSEL'&&
    (carouselIds.length<2||carouselIds.length>10||carouselIds.some(id=>{const a=mediaAssets.find(x=>x.id===id);return !a||a.mime_type!=='image/jpeg'||a.byte_size>2_000_000||a.width!==selectedAsset?.width||a.height!==selectedAsset?.height;}));

  return (
    <dialog
      ref={dialog}
      className="editor-dialog publishing-modal"
      aria-labelledby="publishing-modal-heading"
      aria-describedby="publishing-modal-description"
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
          <div className="publishing-badge-row">
            <p className="eyebrow">STUDIO WORKFLOW</p>
            <span className="badge badge-subtle">PROTOTYPE ONLY</span>
            <span className="badge badge-warning">DISPATCH DISABLED</span>
          </div>
          <h2 id="publishing-modal-heading">Publish & Schedule {contentKind==='REEL'?'Reel':contentKind==='PHOTO'?'Photo':'Carousel'}</h2>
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

      <p id="publishing-modal-description" className="dialog-copy">
        Review your content draft, select a validated image asset from the media library, and inspect the exact immutable manifest before owner authorization.
      </p>

      {/* Warning regarding real publishing boundary */}
      <div className="notice warning" role="note">
        <div>
          <strong>Simulation Boundary:</strong> Real Instagram publishing is disabled. Approval queues a durable job. {schedulerAvailable?'The local mock scheduler can execute it when due.':'Automatic scheduling is disabled in this environment.'} {mockAvailable?'Use Run mock step to execute the local simulation.':'Mock execution is unavailable in this environment.'} Image delivery remains private.
        </div>
      </div>

      {error && (
        <div role="alert" className="notice error">
          <span>{error}</span>
        </div>
      )}
      {submission && <div className="notice" role="note">
        <p>{submission.jobId?'This submission already has a durable job.':'A submission is pending recovery. Retry uses its original approval and idempotency key.'}</p>
        {!submission.jobId && <button type="button" disabled={busy} onClick={()=>void recoverSubmission()}>Recover pending submission</button>}
        {submission.jobId && <button type="button" disabled={busy} onClick={()=>{sessionStorage.removeItem(recoveryKey);setSubmission(null);resetPreview();setActiveJob(null);setExecution(null);setHistory([]);}}>Start a distinct new publishing review</button>}
      </div>}

      {statusNotice && (
        <div role="status" className="notice success">
          <span>{statusNotice}</span>
        </div>
      )}

      {/* Step 1: Selection Configuration */}
      <section className="publishing-config-section">
        <div className="publishing-grid-2col">
          {/* Draft Picker */}
          <label className="field-label">
            1. Select Content Draft *
            <select
              value={selectedDraftId}
              disabled={busy}
              onChange={e => {
                setSelectedDraftId(e.target.value);setCaptionEdit(null);
                resetPreview();
              }}
            >
              {drafts.length === 0 && <option value="">No drafts available</option>}
              {drafts.map(d => (
                <option key={d.id} value={d.id}>
                  {d.title} (v{d.version})
                </option>
              ))}
            </select>
            {selectedDraft && (
              <span className="field-help">
                Draft length: {selectedDraft.body.length.toLocaleString()} / 2,200 chars
              </span>
            )}
          </label>

          {/* Account Picker */}
          <label className="field-label">
            Target Instagram Account *
            <select
              value={selectedConnectionId}
              disabled={busy || connections.length === 0}
              onChange={e => {
                setSelectedConnectionId(e.target.value);
                resetPreview();
              }}
            >
              {connections.length === 0 ? (
                <option value="">No connected Instagram account</option>
              ) : (
                connections.map(c => {
                  const p = profiles[c.id];
                  return (
                    <option key={c.id} value={c.id}>
                      {p?.username ? `@${p.username}` : `Instagram (${c.id.slice(0, 8)})`} {c.expired ? '(Expired)' : '· Connected'}
                    </option>
                  );
                })
              )}
            </select>
            <span className="field-help">
              {connections.length === 0
                ? 'Connect an Instagram Professional account to proceed.'
                : verifiedPublishingCapability(capability,selectedConnectionId)?'Publishing grant verified; real dispatch remains disabled.':capability?.reasons.join(' ')||'Publishing permission is unverified or expired.'}
            </span>
          </label>
        </div>

        <label className="field-label">Post format<select aria-label="Post format" value={contentKind} disabled={busy} onChange={e=>{const kind=e.target.value as 'PHOTO'|'CAROUSEL'|'REEL';setContentKind(kind);setSelectedAssetId(mediaAssets.find(a=>a.mime_type===(kind==='REEL'?'video/mp4':'image/jpeg'))?.id??'');resetPreview();}}>
          <option value="PHOTO">Single photo</option><option value="CAROUSEL">Carousel (2-10 images)</option><option value="REEL">Reel (local mock)</option></select></label>
        {contentKind==='REEL'&&<>
          <VideoUpload org={org} api={api} disabled={busy||!isOwner} onUploaded={()=>{void api<{assets:MediaAsset[]}>(`/api/organizations/${encodeURIComponent(org)}/media`).then(r=>{setMediaAssets(r.assets);setSelectedAssetId(r.assets.find(a=>a.mime_type==='video/mp4')?.id??'');resetPreview();}).catch(()=>setError('Could not refresh video library.'));}}/>
          <label className="field-label">Reel caption<textarea aria-label="Reel caption" maxLength={2200} value={captionEdit??selectedDraft?.body??''} disabled={busy} onChange={e=>{setCaptionEdit(e.target.value);resetPreview();}}/></label>
          <button type="button" disabled={busy||!selectedDraft||captionEdit===null} onClick={()=>{if(!selectedDraft||captionEdit===null)return;setBusy(true);setError('');void api<{draft:Draft}>(`/api/organizations/${encodeURIComponent(org)}/drafts/${encodeURIComponent(selectedDraft.id)}`,{method:'PATCH',body:JSON.stringify({title:selectedDraft.title,body:captionEdit,version:selectedDraft.version})}).then(r=>{setEditedDraft(r.draft);setCaptionEdit(null);resetPreview();}).catch(e=>setError(e instanceof Error?e.message:'Caption save failed.')).finally(()=>setBusy(false));}}>Save Reel caption</button>
          <p className="field-help">Only the saved caption is approved. Feed sharing is disabled; custom covers are not supported.</p>
        </>}
        {/* Media Asset Picker */}
        {onManageConnection&&<button type="button" className="outline-button" disabled={busy} onClick={onManageConnection}>Manage Instagram permission</button>}
        <div className="field-label">
          2. Select Validated Media Asset *
          {loadingData ? (
            <div className="field-help">Loading media assets…</div>
          ) : eligibleAssets.length === 0 ? (
            <div className="notice warning">
              No compatible assets found. Upload a photo in Media Library or a Reel video above.
            </div>
          ) : contentKind==='CAROUSEL' ? (
            <CarouselSelection assets={eligibleAssets} ids={carouselIds} onChange={ids=>{setCarouselIds(ids);resetPreview();}} disabled={busy} org={org} api={api}/>
          ) : (
            <div className="publishing-asset-selector">
              <select
                aria-label="Publishing media asset"
                value={selectedAssetId}
                disabled={busy}
                onChange={e => {
                  setSelectedAssetId(e.target.value);
                  resetPreview();
                }}
              >
                {eligibleAssets.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.filename} ({a.width}×{a.height} px, {a.aspect_ratio.toFixed(2)}:1, {(a.byte_size / 1024).toFixed(0)} KB)
                  </option>
                ))}
              </select>

              {/* Asset Details Preview */}
              {selectedAsset && (
                <div className="selected-asset-card">
                  {contentKind==='REEL'?<AuthenticatedVideo api={api} path={`/api/organizations/${encodeURIComponent(org)}/media/${encodeURIComponent(selectedAsset.id)}/file`} label="Selected Reel preview"/>:<AuthenticatedImage
                    api={api}
                    className="selected-asset-thumb"
                    path={`/api/organizations/${encodeURIComponent(org)}/media/${encodeURIComponent(selectedAsset.id)}/file`}
                    alt={selectedAsset.filename}
                  />}
                  <div className="selected-asset-meta">
                    <strong>{selectedAsset.filename}</strong>{selectedAsset.video&&<span>{selectedAsset.video.durationMs/1000}s · {selectedAsset.video.format} / {selectedAsset.video.videoCodec} · unverified · mock only</span>}
                    <span>Dimensions: {selectedAsset.width} × {selectedAsset.height} px (Ratio: {selectedAsset.aspect_ratio.toFixed(2)}:1)</span>
                    <span>File size: {(selectedAsset.byte_size / 1024).toFixed(1)} KB</span>
                    <span className="asset-hash-pill">SHA-256: {selectedAsset.sha256_hash.slice(0, 16)}…</span>
                  </div>
                </div>
              )}

              {/* Media Eligibility Blockers */}
              {mediaEligibilityBlocked && (
                <div role="alert" className="notice error">
                  <strong>Media Eligibility Blocker:</strong>
                  {!isAspectRatioValid && (
                    <p>Image aspect ratio ({selectedAsset?.aspect_ratio.toFixed(2)}:1) is outside Instagram limits. Must be between 0.8:1 (4:5 portrait) and 1.91:1 (landscape). Crop or adapt photo in Media Library first.</p>
                  )}
                  {!isSizeValid && (
                    <p>Image exceeds 2,000,000 bytes ceiling.</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Step 3: Scheduling Controls */}
        <div className="publishing-schedule-box">
          <span className="field-label-text">3. Publication Timing</span>
          <div className="schedule-radio-group">
            <label className="schedule-radio-label">
              <input
                type="radio"
                name="scheduleMode"
                value="immediate"
                checked={scheduleMode === 'immediate'}
                onChange={() => {
                  setScheduleMode('immediate');
                  resetPreview();
                }}
                disabled={busy}
              />
              <span>Publish Immediately (Queue Now)</span>
            </label>
            <label className="schedule-radio-label">
              <input
                type="radio"
                name="scheduleMode"
                value="scheduled"
                checked={scheduleMode === 'scheduled'}
                onChange={() => {
                  setScheduleMode('scheduled');
                  resetPreview();
                }}
                disabled={busy}
              />
              <span>Schedule for Future Date & Time</span>
            </label>
          </div>

          {scheduleMode === 'scheduled' && (
            <div className="scheduled-picker-details">
              <label className="field-label">
                Local Date and Time ({userTimeZone})
                <input
                  type="datetime-local"
                  required
                  value={localScheduledTime}
                  disabled={busy}
                  onChange={e => {
                    setLocalScheduledTime(e.target.value);
                    resetPreview();
                  }}
                />
              </label>

              {computedUtc && (
                <div className="schedule-utc-pill">
                  <span>Canonical UTC Instant:</span>
                  <code>{computedUtc}</code>
                </div>
              )}
              {choices.length>1 && <label>Choose the UTC occurrence for this repeated local time
                <select aria-label="DST occurrence" value={computedUtc??''} onChange={e=>{setComputedUtc(e.target.value||null);resetPreview();}}>
                  <option value="">Select an occurrence</option>{choices.map(x=><option key={x} value={x}>{x}</option>)}
                </select></label>}
              {localScheduledTime && choices.length===0 && <p role="alert">This local time does not exist or is invalid. Choose another time.</p>}
              <span className="field-help">
                Scheduling must be between now and 7 days in the future.
              </span>
            </div>
          )}
        </div>

        {/* Generate Preview Action */}
        <div className="preview-action-row">
          <button
            type="button"
            className="outline-button"
            disabled={
              busy ||
              !selectedDraft ||
              !selectedAsset ||
              !selectedConnectionId ||
              !verifiedPublishingCapability(capability,selectedConnectionId) ||
              mediaEligibilityBlocked ||
              (scheduleMode === 'scheduled' && !computedUtc)
            }
            onClick={() => void handleGeneratePreview()}
          >
            {busy ? 'Validating…' : 'Generate Canonical Preview'}
          </button>
        </div>
      </section>

      {/* Step 4: Canonical Preview & Manifest Display */}
      {preview && (
        <section className="canonical-preview-section" aria-label="Publishing preview manifest">
          <div className="preview-status-header">
            <h3>Canonical Publishing Preview</h3>
            <span className="status-pill status-pill-active">Awaiting Approval</span>
          </div>

          {isDraftStale && (
            <div role="alert" className="notice error">
              <strong>Draft Modified:</strong> The content draft has changed since this preview was generated. Generate a fresh preview before approving.
            </div>
          )}

          {/* Digest & Warning */}
          <div className="manifest-digest-card">
            <div className="manifest-digest-label">
              <span>MANIFEST DIGEST (SHA-256):</span>
              <code>{preview.digest}</code>
            </div>
            <div className="manifest-warning">
              <span>Gate Status: <code>publishEligible: false</code></span>
              <p>{preview.warning || 'Private media validation only; Meta delivery remains blocked.'}</p>
            </div>
          </div>

          {preview.manifest.kind==='CAROUSEL'&&<ol className="carousel-sequence" aria-label="Approved carousel sequence">{preview.manifest.items?.map((item,index)=><li key={item.assetId}>
            <AuthenticatedImage api={api} path={`/api/organizations/${encodeURIComponent(org)}/media/${encodeURIComponent(item.assetId)}/file`} alt={`Approved image ${index+1}`}/>
            <div><strong>Image {index+1}</strong><code>{item.assetSha256}</code></div></li>)}</ol>}
          {preview.manifest.kind==='REEL'&&<AuthenticatedVideo api={api} path={`/api/organizations/${encodeURIComponent(org)}/media/${encodeURIComponent(preview.manifest.assetId)}/file`} label="Approved Reel preview"/>}
          {/* Complete Caption Preview */}
          <div className="caption-display-card">
            <h4>Exact Post Caption</h4>
            <p className="caption-text" dir="auto">
              {preview.manifest.caption}
            </p>
            <div className="caption-stats">
              <span>Length: {preview.manifest.caption.length} / 2,200 chars</span>
              <span>Account: {selectedProfile?.username ? `@${selectedProfile.username}` : preview.manifest.publishingAccountId}</span>
              <span>Timezone: {preview.manifest.timeZone}</span>
              {preview.manifest.scheduledUtc && <span>UTC: {preview.manifest.scheduledUtc}</span>}
            </div>
          </div>

          {/* Step 5: Explicit Owner Approval */}
          <div className="owner-approval-section">
            {!isOwner ? (
              <div className="notice warning">
                <strong>Authorization Restriction:</strong> Only workspace owners can authorize publishing approvals and enqueue jobs.
              </div>
            ) : (
              <div className="approval-controls">
                <label className="owner-consent-checkbox">
                  <input
                    type="checkbox"
                    checked={ownerConsentChecked}
                    onChange={e => setOwnerConsentChecked(e.target.checked)}
                    disabled={busy || isDraftStale}
                  />
                  <span>
                    I consent to publish this exact manifest under <code>{preview.manifest.consentVersion}</code> policy.
                  </span>
                </label>

                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || !ownerConsentChecked || isDraftStale || !verifiedPublishingCapability(capability,selectedConnectionId) || !!submission?.jobId}
                  onClick={() => void handleApproveAndEnqueue()}
                >
                  {busy ? 'Recording Approval…' : 'Approve & Enqueue Job'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Step 6: Active Job & Status */}
      {activeJob && (
        <section className="active-job-section" aria-label="Current publishing job">
          <div className="job-card">
            <div className="job-card-header">
              <h4>Active Publishing Job</h4>
              <span className={`status-pill status-pill-${activeJob.state}`}>
                {activeJob.state.toUpperCase()}
              </span>
            </div>
            <div className="job-details-grid">
              <div>
                <span>Job ID:</span>
                <code>{activeJob.id}</code>
              </div>
              <div>
                <span>State:</span>
                <strong>{activeJob.state}</strong>
              </div>
              <div>
                <span>Due At:</span>
                <span>{new Date(activeJob.due_at).toLocaleString()}</span>
              </div>
              <div>
                <span>Approval / dispatch deadline:</span>
                <span>{new Date(activeJob.expires_at).toLocaleString()}</span>
              </div>
              <div>
                <span>Fingerprint:</span>
                <code>{activeJob.fingerprint.slice(0, 16)}…</code>
              </div>
            </div>

            {/* Cancel Button */}
            {mockAvailable && <div>
              <button type="button" disabled={busy} onClick={()=>void inspectJob(activeJob.id)}>Refresh execution and history</button>
              <button type="button" disabled={busy} onClick={()=>void inspectJob(activeJob.id,true)}>Run mock step</button>
              <p>Container checks may require a one-minute wait. Scheduled jobs wait until their due time.</p>
              {execution && <p role="status">Mock outcome: {execution.state} ({execution.reason}){execution.cancelRequested?' — cancellation requested':''}</p>}
              {execution?.children&&<ol aria-label="Carousel processing progress">{execution.children.map(child=><li key={child.ordinal}>Image {child.ordinal+1}: {child.state}</li>)}</ol>}
              <ol aria-label="Publishing execution history">{history.map((h,i)=><li key={h.attempt_id+':'+i}>{h.operation}: {h.phase} — {h.outcome}</li>)}</ol>
            </div>}
            {(activeJob.state === 'queued' || activeJob.state === 'scheduled') && (
              <div className="job-actions">
                <button
                  type="button"
                  className="quiet-button"
                  disabled={busy}
                  onClick={() => void handleCancelJob(activeJob.id)}
                >
                  Cancel Publishing Job
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Step 7: Existing Jobs History */}
      {isOwner && existingJobs.length > 0 && (
        <details className="publishing-jobs-history">
          <summary>Workspace Publishing Jobs ({existingJobs.length})</summary>
          <div className="jobs-history-list">
            {existingJobs.map(job => (
              <div key={job.id} className="history-job-row">
                <div>
                  <strong>Job {job.id.slice(0, 8)}</strong>
                  {mockAvailable && <button type="button" disabled={busy} onClick={()=>{setActiveJob(job);setExecution(null);setHistory([]);}}>View execution</button>}
                  <span className={`status-pill status-pill-${job.state}`}>{job.state}</span>
                </div>
                <div>
                  <span>Due: {new Date(job.due_at).toLocaleString()}</span>
                  <span>Expires: {new Date(job.expires_at).toLocaleString()}</span>
                </div>
                {(job.state === 'queued' || job.state === 'scheduled') && (
                  <button
                    type="button"
                    className="quiet-button"
                    disabled={busy}
                    onClick={() => void handleCancelJob(job.id)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      <div className="dialog-actions">
        <button
          type="button"
          className="outline-button"
          disabled={busy}
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
