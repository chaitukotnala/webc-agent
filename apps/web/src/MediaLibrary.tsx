import { useState, useEffect, useRef, useCallback } from 'react';

export interface MediaAsset {
  id: string;
  organization_id: string;
  actor_id: string;
  filename: string;
  mime_type: 'image/jpeg';
  byte_size: number;
  width: number;
  height: number;
  aspect_ratio: number;
  sha256_hash: string;
  storage_key: string;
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MediaLibrary({ org, canManage, isOwner, api }: MediaLibraryProps) {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const prefix = `/api/organizations/${encodeURIComponent(org)}/media`;

  const loadAssets = useCallback(async () => {
    try {
      const res = await api<{ assets: MediaAsset[] }>(prefix);
      setAssets(res.assets || []);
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

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so same file can be selected again
    if (fileInputRef.current) fileInputRef.current.value = '';

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.jpg') && !lowerName.endsWith('.jpeg')) {
      setError('Only JPEG images (.jpg, .jpeg) are supported for Instagram publishing.');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setError('Image exceeds Instagram 8 MB size limit.');
      return;
    }

    setUploading(true);
    setError('');
    setNotice('');

    try {
      // 1. Create upload intent
      const intentRes = await api<{ intent: { id: string } }>(`${prefix}/intent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ maxBytes: file.size })
      });

      // 2. Binary upload
      const uploadUrl = `${prefix}/upload?intent=${encodeURIComponent(intentRes.intent.id)}&filename=${encodeURIComponent(file.name)}`;
      await api(uploadUrl, {
        method: 'POST',
        headers: { 'content-type': 'image/jpeg' },
        body: file
      });

      setNotice(`"${file.name}" uploaded successfully. EXIF stripped, dimensions verified.`);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed');
    } finally {
      setUploading(false);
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
              accept="image/jpeg,image/jpg"
              style={{ display: 'none' }}
              aria-label="Upload photo"
              disabled={uploading}
              onChange={e => void onFileSelected(e)}
            />
            <button
              className="primary-button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? 'Validating & uploading…' : 'Upload photo'}
            </button>
          </div>
        )}
      </div>

      <p className="section-copy">
        Instagram-ready JPEG media (320px–1440px wide, aspect ratio 4:5 to 1.91:1, up to 8 MB).
        Location and camera metadata are stripped automatically upon upload for privacy.
      </p>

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
          <p>Upload your first photo to begin creating visually compelling Instagram drafts.</p>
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
                  <img
                    src={fileUrl}
                    alt={asset.filename}
                    className="media-thumbnail"
                    loading="lazy"
                  />
                  <span className="media-badge">Cleaned</span>
                </div>
                <div className="media-info">
                  <h3 className="media-filename" title={asset.filename}>
                    {asset.filename}
                  </h3>
                  <div className="media-meta">
                    <span>{asset.width} × {asset.height} px</span>
                    <span>Ratio {asset.aspect_ratio}:1</span>
                    <span>{formatBytes(asset.byte_size)}</span>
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
