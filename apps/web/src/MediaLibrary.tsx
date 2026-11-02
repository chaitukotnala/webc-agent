import {AuthenticatedVideo} from './AuthenticatedVideo.tsx';
import {VideoUpload} from './VideoUpload.tsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import {AuthenticatedImage} from './AuthenticatedImage.tsx';

export interface MediaAsset {
  id: string;
  filename: string;
  mime_type: 'image/jpeg'|'video/mp4';
  video?:{durationMs:number;format:string;verification:string};
  byte_size: number;
  width: number;
  height: number;
  aspect_ratio: number;
  sha256_hash: string;
  status: 'quarantined' | 'ready' | 'deleted';
  created_at: number;
  updated_at: number;
}

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

interface MediaLibraryProps {
  org: string;
  canManage: boolean;
  isOwner: boolean;
  api: Api;
}

const MAX_UPLOAD_BYTES = 2_000_000; // 2 MB limit (2,000,000 bytes)
const MAX_SOURCE_PIXELS = 8_388_608; // 8.4 MP source limit (supports 1872 x 4096 = 7,667,712 px)
const MAX_SOURCE_DIMENSION = 4096;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface UploadProgressState {
  filename: string;
  stage: 'normalizing' | 'intent' | 'uploading' | 'complete';
  percent: number;
  originalSize: number;
  normalizedSize: number | null;
  dimensions: string | null;
}

interface PendingTransformation {
  file: File;
  img: HTMLImageElement;
  srcWidth: number;
  srcHeight: number;
  aspectRatio: number;
  mode: 'crop-to-4:5' | 'fit-with-padding';
  cropAlign: 'top' | 'center' | 'bottom';
}

export function MediaLibrary({ org, canManage, isOwner, api }: MediaLibraryProps) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [pendingTransform, setPendingTransform] = useState<PendingTransformation | null>(null);
  const [uploadsEnabled, setUploadsEnabled] = useState(true);
  const [videoUploadsEnabled, setVideoUploadsEnabled] = useState(false);
  const [storageNotice, setStorageNotice] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [processingEnabled,setProcessingEnabled]=useState(false);
  const [processingStatus,setProcessingStatus]=useState('');
  const [processingJob,setProcessingJob]=useState<string|null>(null);
  const [processingBusy,setProcessingBusy]=useState(false);
  const processingInput=useRef<HTMLInputElement|null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const prefix = `/api/organizations/${encodeURIComponent(org)}/media`;

  const loadAssets = useCallback(async () => {
    try {
      const res = await api<{
        assets?: MediaAsset[];
        uploadsEnabled?: boolean;
        videoUploadsEnabled?: boolean;
        storageStatus?: string;
        storageMessage?: string;
        processingEnabled?:boolean;
      }>(prefix);
      setAssets(res.assets || []);
      setProcessingEnabled(res.processingEnabled===true);
      setVideoUploadsEnabled(res.videoUploadsEnabled === true);
      if (res.uploadsEnabled === false) {
        setUploadsEnabled(false);
        setStorageNotice(res.storageMessage || 'Media upload is disabled in staging until durable storage is configured.');
      } else {
        setUploadsEnabled(true);
        setStorageNotice('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media assets');
    } finally {
      setLoading(false);
    }
  }, [api, prefix]);

  useEffect(() => {
    setLoading(true);
    setError('');
    setNotice('');
    void loadAssets();
  }, [loadAssets]);

  const processOriginal=async(file:File)=>{
    if(file.size>MAX_UPLOAD_BYTES||file.type!=='image/jpeg'){setError('Choose a JPEG original up to 2 MB.');return;}
    setProcessingBusy(true);setError('');setProcessingJob(null);setProcessingStatus('Uploading private original…');
    try{
      const {intent}=await api<{intent:{id:string}}>(`${prefix}/intent`,{method:'POST',body:JSON.stringify({expectedMime:'image/jpeg',maxBytes:file.size})});
      const {job}=await api<{job:{id:string}}>(`${prefix}/processing/upload?intent=${encodeURIComponent(intent.id)}`,
        {method:'POST',headers:{'content-type':'image/jpeg'},body:await file.arrayBuffer()});
      setProcessingJob(job.id);setProcessingStatus('Processing original…');
      const result=await api<{derivative:MediaAsset}>(`${prefix}/processing/${encodeURIComponent(job.id)}/process`,{method:'POST',body:'{}'});
      setProcessingStatus(`Candidate derivative ${result.derivative.id} verified. Original retained. Independent acceptance pending; publishing unavailable.`);
      await loadAssets();
    }catch{setProcessingStatus('Processing failed or interrupted. Publishing unavailable. Check status before retrying; an upload may need recovery.');}
    finally{setProcessingBusy(false);}
  };

  // Update transformation preview canvas whenever transformation parameters change
  useEffect(() => {
    if (!pendingTransform || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const targetWidth = 1080;
    const targetHeight = 1350;
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    // Fill white background for padding
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    const { img, srcWidth, srcHeight, mode, cropAlign } = pendingTransform;

    if (mode === 'crop-to-4:5') {
      const targetRatio = 4 / 5; // 0.80
      const srcRatio = srcWidth / srcHeight;
      let srcCropW = srcWidth;
      let srcCropH = srcHeight;
      let srcX = 0;
      let srcY = 0;

      if (srcRatio < targetRatio) {
        // Taller than 4:5
        srcCropW = srcWidth;
        srcCropH = Math.round(srcWidth / targetRatio);
        if (cropAlign === 'top') {
          srcY = 0;
        } else if (cropAlign === 'bottom') {
          srcY = Math.max(0, srcHeight - srcCropH);
        } else {
          srcY = Math.round((srcHeight - srcCropH) / 2);
        }
      } else {
        // Wider than 4:5
        srcCropH = srcHeight;
        srcCropW = Math.round(srcHeight * targetRatio);
        srcX = Math.round((srcWidth - srcCropW) / 2);
      }

      ctx.drawImage(img, srcX, srcY, srcCropW, srcCropH, 0, 0, targetWidth, targetHeight);
    } else {
      // fit-with-padding
      const scale = Math.min(targetWidth / srcWidth, targetHeight / srcHeight);
      const dstWidth = Math.round(srcWidth * scale);
      const dstHeight = Math.round(srcHeight * scale);
      const dstX = Math.round((targetWidth - dstWidth) / 2);
      const dstY = Math.round((targetHeight - dstHeight) / 2);

      ctx.drawImage(img, 0, 0, srcWidth, srcHeight, dstX, dstY, dstWidth, dstHeight);
    }
  }, [pendingTransform]);

  /**
   * Generates a compliant Instagram derivative JPEG blob from canvas with quality loop.
   */
  const exportCanvasToJpeg = async (canvas: HTMLCanvasElement): Promise<Blob> => {
    let quality = 0.90;
    let blob: Blob | null = null;
    while (quality >= 0.50) {
      blob = await new Promise<Blob | null>(resolve => {
        canvas.toBlob(resolve, 'image/jpeg', quality);
      });
      if (blob && blob.size <= MAX_UPLOAD_BYTES) break;
      quality -= 0.10;
    }
    if (!blob) throw new Error('Failed to encode image to JPEG format.');
    if (blob.size > MAX_UPLOAD_BYTES) {
      throw new Error(`Image derivative exceeds 2 MB limit (${formatBytes(blob.size)}).`);
    }
    return blob;
  };

  /**
   * Finalizes upload of an approved derivative blob.
   */
  const uploadDerivativeBlob = async (blob: Blob, originalFilename: string, note: string) => {
    setUploading(true);
    setUploadProgress({
      filename: originalFilename,
      stage: 'intent',
      percent: 40,
      originalSize: blob.size,
      normalizedSize: blob.size,
      dimensions: '1080 × 1350 px'
    });
    setError('');
    setNotice('');

    try {
      const finalFilename = originalFilename.replace(/\.[^.]+$/, '') + '.jpg';

      // 1. Create upload intent
      const intentRes = await api<{ intent: { id: string; maxBytes: number } }>(`${prefix}/intent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ maxBytes: blob.size })
      });

      setUploadProgress(prev => prev ? { ...prev, stage: 'uploading', percent: 75 } : null);

      // 2. Binary upload
      const uploadUrl = `${prefix}/upload?intent=${encodeURIComponent(intentRes.intent.id)}&filename=${encodeURIComponent(finalFilename)}`;
      await api(uploadUrl, {
        method: 'POST',
        headers: { 'content-type': 'image/jpeg' },
        body: blob
      });

      setUploadProgress(prev => prev ? { ...prev, stage: 'complete', percent: 100 } : null);
      setNotice(`"${finalFilename}" uploaded successfully. EXIF stripped, dimensions verified. (${note})`);
      setPendingTransform(null);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed');
    } finally {
      setUploading(false);
      setTimeout(() => setUploadProgress(null), 3000);
    }
  };

  const onConfirmTransformation = async () => {
    if (!pendingTransform || !previewCanvasRef.current) return;
    try {
      const blob = await exportCanvasToJpeg(previewCanvasRef.current);
      const note = pendingTransform.mode === 'crop-to-4:5'
        ? `cropped to 4:5 portrait, ${pendingTransform.cropAlign} align`
        : 'fitted with 4:5 clean padding';
      await uploadDerivativeBlob(blob, pendingTransform.file.name, note);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transformation failed');
    }
  };

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (fileInputRef.current) fileInputRef.current.value = '';

    const lowerName = file.name.toLowerCase();
    const isJpeg = lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || file.type === 'image/jpeg';
    const isPng = lowerName.endsWith('.png') || file.type === 'image/png';
    const isWebp = lowerName.endsWith('.webp') || file.type === 'image/webp';

    if (!isJpeg && !isPng && !isWebp) {
      setError('Unsupported image format. Only JPEG (.jpg, .jpeg), PNG (.png), and WebP (.webp) images are supported for Instagram publishing.');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`Image exceeds 2 MB upload limit (${formatBytes(file.size)}). Maximum allowed size is 2,000,000 bytes.`);
      return;
    }

    setError('');
    setNotice('');

    // Load image into an HTMLImageElement to inspect dimensions
    const objectUrl = URL.createObjectURL(file);
    let img: HTMLImageElement;
    try {
      img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to decode image.'));
        image.src = objectUrl;
      });
    } catch {
      URL.revokeObjectURL(objectUrl);
      setError('Failed to decode image. The file may be corrupt or not a valid image format.');
      return;
    }

    const srcWidth = img.naturalWidth || img.width;
    const srcHeight = img.naturalHeight || img.height;
    URL.revokeObjectURL(objectUrl);

    // Verify bounds against decompression bomb and excessive dimensions
    const totalPixels = srcWidth * srcHeight;
    if (totalPixels > MAX_SOURCE_PIXELS) {
      setError(`Image resolution (${totalPixels.toLocaleString()} px) exceeds safe limit of ${MAX_SOURCE_PIXELS.toLocaleString()} pixels (8.4 MP) to protect against decompression memory limits.`);
      return;
    }
    if (srcWidth > MAX_SOURCE_DIMENSION || srcHeight > MAX_SOURCE_DIMENSION) {
      setError(`Image dimensions (${srcWidth} × ${srcHeight} px) exceed maximum allowed dimension of ${MAX_SOURCE_DIMENSION}px.`);
      return;
    }
    if (srcWidth < 320 || srcHeight < 160) {
      setError(`Image dimensions (${srcWidth} × ${srcHeight} px) are below Instagram's minimum of 320 × 160 px.`);
      return;
    }

    const aspectRatio = srcWidth / srcHeight;

    // Check if aspect ratio is unsupported for Instagram feed (outside 4:5 [0.80] to 1.91:1)
    if (aspectRatio < 0.80 || aspectRatio > 1.91) {
      // NEVER CROP SILENTLY: Open the transformation preview dialog for user confirmation
      setPendingTransform({
        file,
        img,
        srcWidth,
        srcHeight,
        aspectRatio,
        mode: 'crop-to-4:5',
        cropAlign: 'center'
      });
      return;
    }

    // Compliant aspect ratio: scale down if needed and upload
    try {
      let targetWidth = srcWidth;
      let targetHeight = srcHeight;
      if (srcWidth > 1440 || srcHeight > 1800) {
        const scale = Math.min(1440 / srcWidth, 1800 / srcHeight);
        targetWidth = Math.round(srcWidth * scale);
        targetHeight = Math.round(srcHeight * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context is not available.');

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      const blob = await exportCanvasToJpeg(canvas);
      const note = targetWidth !== srcWidth
        ? `scaled to ${targetWidth} × ${targetHeight} px`
        : 'compliant dimensions';
      await uploadDerivativeBlob(blob, file.name, note);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process image');
    }
  };

  const executeDelete = async (asset: MediaAsset) => {
    setDeletingId(asset.id);
    setConfirmDeleteId(null);
    setError('');
    setNotice('');

    try {
      await api(`${prefix}/${encodeURIComponent(asset.id)}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({})
      });
      setNotice(`"${asset.filename}" was deleted.`);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete asset');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="media-studio" aria-labelledby="media-heading">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CONTENT ASSETS</p>
          <h1 id="media-heading">Media library</h1>
        </div>
        {canManage && (
          <div className="media-header-actions">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/jpeg,image/jpg,image/png,image/webp"
              style={{ display: 'none' }}
              aria-label="Upload photo"
              disabled={uploading || !uploadsEnabled}
              onChange={e => void onFileSelected(e)}
            />
            <button
              className="primary-button"
              disabled={uploading || !uploadsEnabled}
              onClick={() => fileInputRef.current?.click()}
            >
              {!uploadsEnabled ? 'Uploads unavailable' : uploading ? 'Validating & uploading…' : 'Upload photo'}
            </button>
          </div>
        )}
      </div>

      <p className="section-copy">
        Private media library: JPEG, PNG, or WebP (supports mobile photos up to 1872 × 4096 px, max 2 MB).
        Images are transformed to Instagram-compliant JPEG derivatives (320px–1440px wide, 4:5 to 1.91:1 ratio) with explicit user preview and confirmation.
        EXIF, GPS, and device metadata are stripped automatically upon upload for privacy.
      </p>

      {canManage&&videoUploadsEnabled&&<VideoUpload org={org} api={api} disabled={!uploadsEnabled||uploading} onUploaded={()=>void loadAssets()}/>}
      {isOwner&&processingEnabled&&<div className="notice warning">
        <input ref={processingInput} type="file" accept="image/jpeg" aria-label="Choose original JPEG for processing" hidden
          onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void processOriginal(file);}}/>
        <button disabled={processingBusy||!uploadsEnabled} onClick={()=>processingInput.current?.click()}>Process original JPEG</button>
        {processingJob&&<>
          <button onClick={()=>void api<{state:string}>(`${prefix}/processing/${encodeURIComponent(processingJob)}`).then(r=>setProcessingStatus(`Processing status: ${r.state}. Publishing unavailable.`)).catch(()=>setProcessingStatus('Processing status unavailable.'))}>Check processing status</button>
          {processingBusy&&<button onClick={()=>void api(`${prefix}/processing/${encodeURIComponent(processingJob)}/cancel`,{method:'POST',body:'{}'}).then(()=>setProcessingStatus('Cancellation recorded. Storage recovery may still be pending; quota retained.')).catch(()=>setProcessingStatus('Cancellation could not be confirmed. Check processing status.'))}>Cancel processing</button>}
        </>}
        <p role="status" aria-live="polite">{processingStatus||'Private processing produces an unaccepted candidate; publishing remains unavailable.'}</p>
      </div>}
      {storageNotice && (
        <div className="notice warning" role="status">
          <strong>Storage notice:</strong> {storageNotice}
        </div>
      )}

      {/* Transformation and Visual Preview Dialog (never crop silently) */}
      {pendingTransform && (
        <div className="transform-overlay" role="dialog" aria-modal="true" aria-labelledby="transform-dialog-title">
          <div className="transform-dialog">
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">IMAGE TRANSFORMATION</p>
                <h2 id="transform-dialog-title">Adapt photo for Instagram</h2>
              </div>
              <button
                className="close-button"
                aria-label="Close dialog"
                onClick={() => setPendingTransform(null)}
              >
                ×
              </button>
            </div>

            <p className="dialog-copy">
              Your photo ({pendingTransform.srcWidth} × {pendingTransform.srcHeight} px, ratio {pendingTransform.aspectRatio.toFixed(2)}:1)
              is taller than Instagram feed&apos;s 4:5 portrait limit. Choose how to adapt it, inspect the live visual preview below, and approve:
            </p>

            <div className="transform-options" role="radiogroup" aria-label="Transformation option">
              <label className={`transform-option-card ${pendingTransform.mode === 'crop-to-4:5' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="transform-mode"
                  checked={pendingTransform.mode === 'crop-to-4:5'}
                  onChange={() => setPendingTransform(prev => prev ? { ...prev, mode: 'crop-to-4:5' } : null)}
                />
                <div>
                  <strong>Crop to 4:5 (Full-bleed Portrait)</strong>
                  <p>Crops the vertical excess to fill a standard Instagram 4:5 frame (1080 × 1350 px).</p>
                </div>
              </label>

              {pendingTransform.mode === 'crop-to-4:5' && (
                <div className="crop-align-selector">
                  <span className="crop-align-label">Crop alignment:</span>
                  {(['top', 'center', 'bottom'] as const).map(align => (
                    <button
                      key={align}
                      type="button"
                      className={pendingTransform.cropAlign === align ? 'active' : ''}
                      onClick={() => setPendingTransform(prev => prev ? { ...prev, cropAlign: align } : null)}
                    >
                      {align.charAt(0).toUpperCase() + align.slice(1)}
                    </button>
                  ))}
                </div>
              )}

              <label className={`transform-option-card ${pendingTransform.mode === 'fit-with-padding' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="transform-mode"
                  checked={pendingTransform.mode === 'fit-with-padding'}
                  onChange={() => setPendingTransform(prev => prev ? { ...prev, mode: 'fit-with-padding' } : null)}
                />
                <div>
                  <strong>Fit with padding (No Crop)</strong>
                  <p>Preserves 100% of your photo without cropping, adding clean white padding on the sides (1080 × 1350 px).</p>
                </div>
              </label>
            </div>

            <div className="transform-preview-box">
              <p className="preview-label">Visual preview of approved derivative:</p>
              <div className="transform-canvas-container">
                <canvas ref={previewCanvasRef} className="transform-preview-canvas" />
              </div>
              <div className="transform-preview-meta">
                <span>Output: 1080 × 1350 px</span>
                <span>Aspect ratio: 4:5 (0.80)</span>
                <span>Format: Privacy-cleaned JPEG</span>
              </div>
            </div>

            <div className="dialog-actions">
              <button
                className="outline-button"
                onClick={() => setPendingTransform(null)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                disabled={uploading}
                onClick={() => void onConfirmTransformation()}
              >
                {uploading ? 'Processing & uploading…' : 'Approve & Upload Derivative'}
              </button>
            </div>
          </div>
        </div>
      )}

      {uploadProgress && (
        <div className="upload-progress-card" role="status" aria-live="polite">
          <div className="upload-progress-header">
            <span className="upload-progress-title">
              {uploadProgress.stage === 'normalizing' && 'Normalizing image for Instagram…'}
              {uploadProgress.stage === 'intent' && 'Authorizing upload intent…'}
              {uploadProgress.stage === 'uploading' && 'Uploading media asset…'}
              {uploadProgress.stage === 'complete' && 'Upload complete!'}
            </span>
            <span className="upload-progress-percent">{uploadProgress.percent}%</span>
          </div>
          <div className="upload-progress-bar-bg" aria-hidden="true">
            <div className="upload-progress-bar-fill" style={{ width: `${uploadProgress.percent}%` }} />
          </div>
          <div className="upload-progress-details">
            <span className="upload-progress-file">{uploadProgress.filename}</span>
            {uploadProgress.normalizedSize !== null && (
              <span className="upload-progress-sizes">
                {formatBytes(uploadProgress.originalSize)} → {formatBytes(uploadProgress.normalizedSize)}
              </span>
            )}
            {uploadProgress.dimensions && (
              <span className="upload-progress-dims">{uploadProgress.dimensions}</span>
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="notice success" role="status">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="empty-panel">Loading media assets…</div>
      ) : assets.length === 0 ? (
        <div className="empty-panel">
          <p>Your media library is empty.</p>
          {uploadsEnabled ? (
            <p>Upload your first photo to begin creating visually compelling Instagram drafts.</p>
          ) : (
            <p>Media uploads are temporarily disabled in this staging environment because durable cloud storage (Cloudflare R2) has not yet been provisioned.</p>
          )}
        </div>
      ) : (
        <div className="media-grid">
          {assets.map(asset => {
            const fileUrl = `${prefix}/${encodeURIComponent(asset.id)}/file`;
            const shortHash = `${asset.sha256_hash.slice(0, 8)}…${asset.sha256_hash.slice(-8)}`;
            const isDeleting = deletingId === asset.id;

            return (
              <article className="media-card" key={asset.id}>
                <div className="media-thumbnail-container">
                  {asset.mime_type==='video/mp4'?<AuthenticatedVideo api={api} path={fileUrl} label={asset.filename}/>:<AuthenticatedImage
                    api={api}
                    path={fileUrl}
                    alt={asset.filename}
                    className="media-thumbnail"
                  />}
                  <span className="media-badge">{asset.mime_type==='video/mp4'?'Unverified video':'Cleaned'}</span>
                </div>
                <div className="media-info">
                  <h3 className="media-filename" title={asset.filename}>
                    {asset.filename}
                  </h3>
                  <div className="media-meta">
                    <span>{asset.width} × {asset.height} px</span>
                    <span>Ratio {asset.aspect_ratio}:1</span>
                    <span>{formatBytes(asset.byte_size)}</span>{asset.video&&<span>{asset.video.durationMs/1000}s · {asset.video.format} · mock only</span>}
                  </div>
                  <div className="media-hash" title={`SHA-256: ${asset.sha256_hash}`}>
                    <code>{shortHash}</code>
                  </div>
                  {isOwner && (
                    <div className="media-actions">
                      {confirmDeleteId === asset.id ? (
                        <div className="media-delete-confirm">
                          <button
                            className="quiet-button"
                            disabled={isDeleting}
                            onClick={() => void executeDelete(asset)}
                          >
                            {isDeleting ? 'Deleting…' : 'Confirm delete'}
                          </button>
                          <button
                            className="outline-button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          className="quiet-button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(asset.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
