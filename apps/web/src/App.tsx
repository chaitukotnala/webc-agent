import { useAuth, SignIn, useClerk } from '@clerk/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EditorDialog, type EditorSpec } from './EditorDialog.tsx';
import { AIDraftingDialog } from './AIDraftingDialog.tsx';
import { PublishingModal } from './PublishingModal.tsx';
import { ThemeToggle } from './theme.tsx';
import { M3Simulation } from './M3Simulation.tsx';
import { MediaLibrary } from './MediaLibrary.tsx';

interface Organization { id: string; name: string; role: 'owner' | 'admin' | 'member' }
interface Draft {
  id: string; title: string; body: string; provider: 'instagram'; status: 'draft';
  version: number; created_at: string; updated_at: string;
}
interface Connection { id: string; provider: 'linkedin' | 'instagram'; status: 'mock' }
interface Member { user_id: string; role: Organization['role']; status: 'active' | 'removed' }
interface AuditEvent { id: string; actor_id: string; action: string; resource_id: string; created_at: string }

interface InstagramSetupStatus {
  provider: 'instagram';
  status: 'configured' | 'misconfigured' | 'not-configured';
  liveOAuthEnabled: boolean;
  syntheticConnectionsAvailable?: boolean;
  firstAction: string;
  scope: string;
}

interface InstagramConnectionRecord {
  id: string;
  kind: 'short' | 'long';
  expiresAt: number;
  expired: boolean;
  refreshableAt: number | null;
  refreshDue: boolean;
  refreshing: boolean;
}

interface InstagramProfileRecord {
  userId: string;
  username: string;
}

const apiBase = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8788';

function isRole(value: string): value is Organization['role'] {
  return value === 'owner' || value === 'admin' || value === 'member';
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

const providerNames: Record<Connection['provider'], string> = { linkedin: 'LinkedIn', instagram: 'Instagram' };

function ProviderIcon({ provider }: { provider: Connection['provider'] }) {
  if (provider === 'linkedin') return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="9.5" width="3" height="9" rx=".6" />
      <circle cx="6.5" cy="6" r="1.8" />
      <path d="M11 9.5h2.9v1.3c.5-.9 1.6-1.6 3.1-1.6 2.3 0 3.5 1.4 3.5 4.1v5.2h-3v-4.7c0-1.3-.5-2-1.6-2s-1.9.8-1.9 2.1v4.6h-3z" /></svg>
  );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" stroke="none" /></svg>
  );
}

function AuthScreen({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <main className="center-state">
      <ThemeToggle className="floating-toggle" />
      <section className="auth-card">
        <img className="auth-logo brand-logo" src="/aiwebc-logo.png" alt="AIWebC" />
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

function Workspace() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const { signOut } = useClerk();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [instagramSetup, setInstagramSetup] = useState<InstagramSetupStatus | null>(null);
  const [instagramConnections, setInstagramConnections] = useState<InstagramConnectionRecord[]>([]);
  const [instagramProfiles, setInstagramProfiles] = useState<Record<string, InstagramProfileRecord>>({});
  const [members, setMembers] = useState<Member[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [section, setSection] = useState<'workspace' | 'media' | 'members' | 'audit'>('workspace');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [editor, setEditor] = useState<EditorSpec | null>(null);
  const [showAIDrafting, setShowAIDrafting] = useState(false);
  const [showPublishingModal, setShowPublishingModal] = useState(false);
  const [publishingModalDraftId, setPublishingModalDraftId] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const activeOrg = useRef(organizationId);
  activeOrg.current = organizationId;

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 4);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  const api = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
    const token = await getToken({ template: 'webc-api' });
    if (!token) {
      setExpired(true);
      throw new Error('Your sign-in session has expired. Sign in again to continue.');
    }
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    const method = (init.method ?? 'GET').toUpperCase();
    // The Worker rejects any non-GET API request that is not application/json, even when the route reads no body.
    const body = init.body ?? (method === 'GET' || method === 'HEAD' ? undefined : '{}');
    if (body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
    const response = await fetch(`${apiBase}${path}`, { ...init, headers, ...(body === undefined ? {} : { body }) });
    if (response.status === 401) {
      setExpired(true);
      throw new Error('Your sign-in session has expired. Sign in again to continue.');
    }
    if(response.ok && headers.get('accept')==='image/jpeg')return await response.blob() as T;
    const data = await response.json() as T & { error?: string };
    if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
    return data;
  }, [getToken]);

  const refreshOrganizations = useCallback(async () => {
    const response = await api<{ organizations: Organization[] }>('/api/organizations');
    setOrganizations(response.organizations);
    setOrganizationId(current => response.organizations.some(org => org.id === current)
      ? current : response.organizations[0]?.id || '');
  }, [api]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let active = true;
    setLoading(true);
    setError('');
    api<{ organizations: Organization[] }>('/api/organizations')
      .then(result => {
        if (!active) return;
        setOrganizations(result.organizations);
        setOrganizationId(current => result.organizations.some(org => org.id === current)
          ? current : result.organizations[0]?.id || '');
      })
      .catch(reason => { if (active) setError(message(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, isLoaded, isSignedIn]);

  const selected = organizations.find(org => org.id === organizationId);
  const canManageDrafts = selected?.role === 'admin' || selected?.role === 'owner';
  const canManageMembers = selected?.role === 'owner';

  const loadWorkspace = useCallback(async (orgId: string) => {
    if (orgId !== activeOrg.current) return;
    if (!orgId) {
      setDrafts([]);
      setConnections([]);
      setInstagramSetup(null);
      setInstagramConnections([]);
      setInstagramProfiles({});
      return;
    }
    setDrafts([]);
    setConnections([]);
    setInstagramConnections([]);
    const prefix = `/api/organizations/${encodeURIComponent(orgId)}`;
    const [draftResult, connectionResult, igResult] = await Promise.all([
      api<{ drafts: Draft[] }>(`${prefix}/drafts`),
      api<{ connections: Connection[] }>(`${prefix}/connections`),
      api<InstagramSetupStatus>(`${prefix}/instagram`).catch(() => null)
    ]);
    if (activeOrg.current !== orgId) return;
    setDrafts(draftResult.drafts);
    setConnections(connectionResult.connections);
    setInstagramSetup(igResult);

    const currentOrg = organizations.find(o => o.id === orgId);
    if ((igResult?.liveOAuthEnabled || igResult?.syntheticConnectionsAvailable) && (currentOrg?.role === 'owner' || currentOrg?.role === 'admin')) {
      try {
        const conns = await api<{ connections: InstagramConnectionRecord[] }>(`${prefix}/instagram/connections`);
        if (activeOrg.current === orgId) {
          setInstagramConnections(conns.connections);
          for (const conn of conns.connections) {
            api<{ profile: InstagramProfileRecord }>(
              `${prefix}/instagram/connections/${encodeURIComponent(conn.id)}/profile`,
              { method: 'POST' }
            )
              .then(res => {
                if (activeOrg.current === orgId) {
                  setInstagramProfiles(prev => ({ ...prev, [conn.id]: res.profile }));
                }
              })
              .catch(() => {});
          }
        }
      } catch {
        if (activeOrg.current === orgId) setInstagramConnections([]);
      }
    } else {
      setInstagramConnections([]);
    }
  }, [api, organizations]);

  // OAuth return handler
  useEffect(() => {
    if (!isSignedIn || !organizationId) return;
    const params = new URLSearchParams(window.location.search);
    const instagramParam = params.get('instagram');
    if (!instagramParam) return;

    if (instagramParam === 'failed') {
      window.history.replaceState({}, '', window.location.pathname);
      setError('Instagram connection was cancelled or denied.');
      return;
    }

    if (instagramParam === 'return') {
      const state = sessionStorage.getItem('webc_instagram_pending_state') || params.get('state');
      const targetOrg = sessionStorage.getItem('webc_instagram_pending_org') || organizationId;
      sessionStorage.removeItem('webc_instagram_pending_state');
      sessionStorage.removeItem('webc_instagram_pending_org');
      window.history.replaceState({}, '', window.location.pathname);

      if (!state) {
        setError('Instagram callback is missing required state.');
        return;
      }

      if (targetOrg && targetOrg !== organizationId) {
        setOrganizationId(targetOrg);
      }

      setWorking(true);
      setError('');
      api<{ connection: { id: string; status: string } }>(
        `/api/organizations/${encodeURIComponent(targetOrg)}/instagram/callback`,
        { method: 'POST', body: JSON.stringify({ state }) }
      )
        .then(async () => {
          await loadWorkspace(targetOrg);
        })
        .catch(reason => {
          setError(message(reason));
        })
        .finally(() => {
          setWorking(false);
        });
    }
  }, [api, isSignedIn, loadWorkspace, organizationId]);

  useEffect(() => {
    if (!selected) {
      setDrafts([]);
      setConnections([]);
      setInstagramSetup(null);
      setInstagramConnections([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    loadWorkspace(selected.id)
      .catch(reason => { if (active) setError(message(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadWorkspace, selected]);

  const loadManagement = useCallback(async () => {
    if (!selected) return;
    const prefix = `/api/organizations/${encodeURIComponent(selected.id)}`;
    if (section === 'members') {
      const result = await api<{ members: Member[] }>(`${prefix}/members`);
      if (activeOrg.current === selected.id) setMembers(result.members);
    } else if (section === 'audit') {
      const result = await api<{ events: AuditEvent[] }>(`${prefix}/audits`);
      if (activeOrg.current === selected.id) setEvents(result.events);
    }
  }, [api, section, selected]);

  useEffect(() => {
    if (!selected || section === 'workspace' || section === 'media') return;
    let active = true;
    setLoading(true);
    setError('');
    if (section === 'members') setMembers([]);
    else setEvents([]);
    loadManagement()
      .catch(reason => { if (active) setError(message(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadManagement, section, selected]);

  async function connectInstagram() {
    if (!selected) return;
    const org = selected.id;
    setWorking(true);
    setError('');
    try {
      const res = await api<{ authorizationUrl: string }>(
        `/api/organizations/${encodeURIComponent(org)}/instagram/start`,
        { method: 'POST', body: JSON.stringify({ consent: 'profile-v1' }) }
      );
      const url = new URL(res.authorizationUrl);
      const state = url.searchParams.get('state');
      if (state) {
        sessionStorage.setItem('webc_instagram_pending_state', state);
        sessionStorage.setItem('webc_instagram_pending_org', org);
      }
      window.location.href = res.authorizationUrl;
    } catch (reason) {
      setError(message(reason));
      setWorking(false);
    }
  }

  async function refreshInstagram(connId: string) {
    if (!selected) return;
    const org = selected.id;
    setWorking(true);
    setError('');
    try {
      await api(
        `/api/organizations/${encodeURIComponent(org)}/instagram/connections/${encodeURIComponent(connId)}/refresh`,
        { method: 'POST' }
      );
      await loadWorkspace(org);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setWorking(false);
    }
  }

  function disconnectInstagram(conn: InstagramConnectionRecord) {
    if (!selected) return;
    const org = selected.id;
    const prof = instagramProfiles[conn.id];
    const label = prof?.username ? `@${prof.username}` : `Instagram connection (${conn.id.slice(0, 8)}…)`;
    setEditor({
      kind: 'delete',
      heading: 'Disconnect Instagram account?',
      title: label,
      confirmLabel: 'Disconnect',
      onSave: async () => {
        await api(
          `/api/organizations/${encodeURIComponent(org)}/instagram/connections/${encodeURIComponent(conn.id)}`,
          { method: 'DELETE' }
        );
        await loadWorkspace(org);
      }
    });
  }

  function createOrganization() {
    setEditor({ kind: 'organization', heading: 'Create a workspace', confirmLabel: 'Create workspace',
      onSave: async name => {
        const result = await api<{ organization: Organization }>('/api/organizations', {
          method: 'POST', body: JSON.stringify({ name })
        });
        await refreshOrganizations();
        setOrganizationId(result.organization.id);
        setSection('workspace');
      } });
  }

  function createDraft() {
    if (!selected) return;
    const org = selected.id;
    setEditor({ kind: 'draft', heading: 'A new idea starts here', onSave: async (title, body) => {
      await api('/api/organizations/' + encodeURIComponent(org) + '/drafts',
        { method: 'POST', body: JSON.stringify({ title, body }) });
      await loadWorkspace(org);
    } });
  }

  async function previewDraft(draft: Draft) {
    if (!selected) return;
    const org = selected.id;
    setWorking(true);
    setError('');
    try {
      await api('/api/organizations/' + encodeURIComponent(org) + '/preview',
        { method: 'POST', body: JSON.stringify({ provider: draft.provider, text: draft.body }) });
      if (activeOrg.current === org) setEditor({ kind: 'preview', heading: 'Caption preview', title: draft.title, body: draft.body });
    } catch (reason) { setError(message(reason)); }
    finally { setWorking(false); }
  }

  function openPublishingWorkflow(draft?: Draft) {
    setPublishingModalDraftId(draft?.id || (drafts[0]?.id ?? ''));
    setShowPublishingModal(true);
  }

  function editDraft(draft: Draft) {
    if (!selected) return;
    const org = selected.id;
    setEditor({ kind: 'draft', heading: 'Refine your draft', title: draft.title, body: draft.body,
      onSave: async (title, body) => {
        await api('/api/organizations/' + encodeURIComponent(org) + '/drafts/' + encodeURIComponent(draft.id),
          { method: 'PATCH', body: JSON.stringify({ title, body, version: draft.version }) });
        await loadWorkspace(org);
      } });
  }

  function deleteDraft(draft: Draft) {
    if (!selected) return;
    const org = selected.id;
    setEditor({ kind: 'delete', heading: 'Delete this draft?', title: draft.title, confirmLabel: 'Delete draft',
      onSave: async () => {
        await api('/api/organizations/' + encodeURIComponent(org) + '/drafts/' + encodeURIComponent(draft.id),
          { method: 'DELETE', body: JSON.stringify({ version: draft.version }) });
        await loadWorkspace(org);
      } });
  }

  function addMember() {
    if (!selected) return;
    const org = selected.id;
    setEditor({ kind: 'member', heading: 'Add a workspace member', confirmLabel: 'Add member', onSave: async userId => {
      await api('/api/organizations/' + encodeURIComponent(org) + '/members',
        { method: 'POST', body: JSON.stringify({ userId, role: 'member' }) });
      await loadManagement();
    } });
  }

  function removeMember(memberId: string) {
    if (!selected) return;
    const org = selected.id;
    setEditor({ kind: 'delete', heading: 'Remove this member?', title: memberId, confirmLabel: 'Remove member',
      onSave: async () => {
        await api('/api/organizations/' + encodeURIComponent(org) + '/members/' + encodeURIComponent(memberId), { method: 'DELETE' });
        if (memberId === userId) { setMembers([]); setSection('workspace'); await refreshOrganizations(); }
        else await loadManagement();
      } });
  }

  async function updateMemberRole(memberId: string, role: Organization['role']) {
    if (!selected) return;
    setWorking(true);
    setError('');
    try {
      await api(`/api/organizations/${encodeURIComponent(selected.id)}/members`, {
        method: 'POST', body: JSON.stringify({ userId: memberId, role })
      });
      await refreshOrganizations();
      if (memberId === userId && role !== 'owner') {
        setMembers([]);
        setSection('workspace');
      } else {
        await loadManagement();
      }
    } catch (reason) { setError(message(reason)); }
    finally { setWorking(false); }
  }

  if (!isLoaded) return <main className="center-state">Loading sign-in…</main>;
  if (!isSignedIn) {
    if (expired) return (
      <AuthScreen eyebrow="SESSION EXPIRED" title="Sign in again">
        <p>Your session has expired. Sign in again to continue securely.</p>
        <SignIn routing="hash" />
      </AuthScreen>
    );
    return (
      <AuthScreen eyebrow="AIWEBC TECHNOLOGIES" title="Make room for better work.">
        <p>Sign in to open your organization workspace.</p>
        <SignIn routing="hash" />
      </AuthScreen>
    );
  }

  return (
    <main className="shell">
      <a className="skip-link" href="#workspace-content">Skip to workspace</a>
      {editor && <EditorDialog spec={editor} onClose={() => setEditor(null)} />}
      {showAIDrafting && selected && (
        <AIDraftingDialog
          key={`${userId}:${selected.id}`}
          org={selected.id}
          api={api}
          onClose={() => setShowAIDrafting(false)}
          onDraftSaved={async () => {
            await loadWorkspace(selected.id);
          }}
        />
      )}
      {showPublishingModal && selected && (
        <PublishingModal
          key={`${userId}:${selected.id}`}
          actorId={userId ?? ''}
          org={selected.id}
          isOwner={selected.role === 'owner'}
          drafts={drafts}
          initialDraftId={publishingModalDraftId || undefined}
          connections={instagramConnections}
          profiles={instagramProfiles}
          api={api}
          onClose={() => {
            setShowPublishingModal(false);
            setPublishingModalDraftId(null);
          }}
          onJobCreated={async () => {
            await loadWorkspace(selected.id);
          }}
        />
      )}
      <header className={scrolled ? 'topbar scrolled' : 'topbar'}>
        <a className="wordmark" href="/" aria-label="WebC Agent home">
          <span className="logo-tile"><img className="brand-logo" src="/aiwebc-logo.png" alt="" /></span>
          <span className="brand-name">WebC<span>AGENT</span></span>
        </a>
        <div className="account">
          <span className="environment-label"><span className="status-dot" aria-hidden="true" />Local prototype</span>
          <ThemeToggle />
          <button className="quiet-button" onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          <p className="eyebrow">ORGANIZATION</p>
          <label className="sr-only" htmlFor="organization">Choose organization</label>
          <select id="organization" value={organizationId}
            onChange={event => { setOrganizationId(event.target.value); setSection('workspace'); }}>
            <option value="">Select an organization</option>
            {organizations.map(org => <option key={org.id} value={org.id}>{org.name} · {org.role}</option>)}
          </select>
          <button className="outline-button" disabled={working} onClick={() => void createOrganization()}>
            + New organization
          </button>
          {selected && (
            <nav aria-label="Workspace navigation" className="navigation">
              <button className={section === 'workspace' ? 'nav-item active' : 'nav-item'}
                onClick={() => setSection('workspace')}>Workspace</button>
              <button className={section === 'media' ? 'nav-item active' : 'nav-item'}
                onClick={() => setSection('media')}>Media</button>
              {canManageMembers &&
                <button className={section === 'members' ? 'nav-item active' : 'nav-item'}
                  onClick={() => setSection('members')}>Members</button>}
              <button className={section === 'audit' ? 'nav-item active' : 'nav-item'}
                onClick={() => setSection('audit')}>Audit history</button>
            </nav>
          )}
          <p className="sidebar-note">Only mock connections are available. Publishing is disabled.</p>
        </aside>

        <section className="content" id="workspace-content" tabIndex={-1}>
          {error && (
            <div className="notice error" role="alert">
              {error}
              {expired && <button onClick={() => void signOut()}>Sign in again</button>}
            </div>
          )}
          {loading ? <div className="empty-state">Loading your workspace…</div>
            : !selected ? (
              <div className="empty-state">
                <p className="eyebrow">YOUR WORKSPACE</p>
                <h1>No organization yet</h1>
                <p>Create a workspace to get started. Membership and access are checked by the server.</p>
                <button className="primary-button" disabled={working} onClick={() => void createOrganization()}>
                  Create organization
                </button>
              </div>
            ) : section === 'workspace' ? (
              <>
                <div className="page-heading">
                  <div><p className="eyebrow">OVERVIEW · {selected.role.toUpperCase()}</p>
                    <h1>{selected.name}</h1></div>
                  <span className="badge">{instagramConnections.length > 0 ? 'INSTAGRAM CONNECTED' : 'MOCK CONNECTIONS'}</span>
                </div>
                <section className="studio-intro" aria-label="Workspace overview">
                  <div><p className="eyebrow">YOUR CONTENT, CONSIDERED</p><h2>Good ideas deserve<br />a little room to grow.</h2>
                    <p>Collect your thoughts. Refine your message. Keep your team in the loop.</p></div>
                  <div className="studio-stat"><strong>{drafts.length}</strong><span>workspace drafts</span><small>Saved locally · Never auto-published</small></div>
                </section>

                {instagramConnections.length > 0 && (
                  <>
                    <div className="section-heading">
                      <div><h2>Connected Instagram Account</h2><p>Official Instagram Professional account linked with read-only basic access.</p></div>
                    </div>
                    <div className="connection-grid">
                      {instagramConnections.map(conn => {
                        const prof = instagramProfiles[conn.id];
                        const dateLabel = new Date(conn.expiresAt).toLocaleDateString();
                        return (
                          <article className="connection-card provider-instagram" key={conn.id}>
                            <div className="connection-header">
                              <span className="connection-mark instagram-mark"><ProviderIcon provider="instagram" /></span>
                              <div className="connection-copy">
                                <h3>{prof?.username ? `@${prof.username}` : 'Instagram Professional'}</h3>
                                <p>{conn.expired ? 'Token expired' : `Token active · Expires ${dateLabel}`}</p>
                              </div>
                              <span className="status-pill">{conn.expired ? 'Expired' : conn.refreshing ? 'Refreshing' : conn.refreshDue ? 'Refresh due' : 'Connected'}</span>
                            </div>
                            {canManageDrafts && (
                              <div className="connection-actions">
                                <button className="outline-button" disabled={working || conn.refreshing || conn.expired}
                                  onClick={() => void refreshInstagram(conn.id)}>Refresh</button>
                                <button className="quiet-button" disabled={working}
                                  onClick={() => void disconnectInstagram(conn)}>Disconnect</button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="section-heading">
                  <div><h2>Connections</h2><p>Sample data only; no social account is linked.</p></div>
                </div>
                {connections.length ? <div className="connection-grid">
                  {connections.map(connection => (
                    <article className={`connection-card provider-${connection.provider}`} key={connection.id}>
                      <div className="connection-header">
                        <span className="connection-mark"><ProviderIcon provider={connection.provider} /></span>
                        <div className="connection-copy"><h3>{providerNames[connection.provider]}</h3><p>Sample connection · not linked</p></div>
                        <span className="status-pill">Mock</span>
                      </div>
                    </article>
                  ))}
                </div> : <div className="empty-panel">No mock connections are available.</div>}

                {instagramConnections.length === 0 && (
                  <section className="provider-roadmap" aria-label="Instagram integration readiness">
                    <div className="provider-label"><span className="connection-mark instagram-mark"><ProviderIcon provider="instagram" /></span><div><h3>Instagram Professional</h3><p>{instagramSetup?.liveOAuthEnabled ? 'Official connection · Ready to connect' : 'Official connection · In development'}</p></div></div>
                    <p>The first connection will read your profile ID and username with your consent. {instagramSetup?.liveOAuthEnabled ? 'Authorized owner or admin access required.' : 'Live sign-in is not enabled yet.'}</p>
                    {instagramSetup?.liveOAuthEnabled && canManageDrafts ? (
                      <button className="primary-button" disabled={working} onClick={() => void connectInstagram()}>
                        {working ? 'Connecting…' : 'Connect Instagram'}
                      </button>
                    ) : (
                      <button className="outline-button" disabled>Connect Instagram — coming next</button>
                    )}
                    <details><summary>What access is planned?</summary><p>Profile only first. Published-post analysis, multilingual AI feedback and generation are later milestones, not available features. Analysis will require a separate opt-in, a data-use notice and permission checks.</p></details>
                  </section>
                )}

                <div className="section-heading draft-heading">
                  <div><h2>Content drafts</h2><p>Review or preview text. Preview never publishes.</p></div>
                  {canManageDrafts && (
                    <div className="draft-header-actions">
                      <button className="outline-button preview-schedule-header-btn" disabled={working || drafts.length === 0}
                        onClick={() => openPublishingWorkflow()}>Preview & Schedule</button>
                      <button className="outline-button ai-assistant-button" disabled={working}
                        onClick={() => setShowAIDrafting(true)}>✨ AI Assistant</button>
                      <button className="primary-button" disabled={working}
                        onClick={() => void createDraft()}>New draft</button>
                    </div>
                  )}
                </div>
                {drafts.length ? <div className="draft-list">
                  {drafts.map(draft => (
                    <article className="draft-card" key={draft.id}>
                      <div><div className="draft-meta"><span>{draft.provider}</span><span>Version {draft.version}</span></div>
                        <h3>{draft.title}</h3><p className="draft-body" dir="auto">{draft.body}</p></div>
                      <div className="draft-actions">
                        <button className="outline-button" disabled={working} onClick={() => void previewDraft(draft)}>
                          Preview
                        </button>
                        {canManageDrafts && <>
                          <button className="outline-button preview-schedule-button" disabled={working}
                            onClick={() => openPublishingWorkflow(draft)}>
                            Preview & Schedule
                          </button>
                          <button className="outline-button" disabled={working} onClick={() => void editDraft(draft)}>
                            Edit
                          </button>
                          <button className="quiet-button" disabled={working} onClick={() => void deleteDraft(draft)}>
                            Delete
                          </button>
                        </>}
                      </div>
                    </article>
                  ))}
                </div> : <div className="empty-panel">Your next idea belongs here. Create your first draft when inspiration arrives.</div>}
                {selected?.role === 'owner' && ['localhost','127.0.0.1'].includes(window.location.hostname) &&
                  <M3Simulation key={organizationId} org={organizationId} drafts={drafts} api={api} />}
              </>
            ) : section === 'media' ? (
              <MediaLibrary
                key={organizationId}
                org={organizationId}
                canManage={canManageDrafts}
                isOwner={selected.role === 'owner'}
                api={api}
              />
            ) : section === 'members' ? (
              <>
                <div className="page-heading"><div><p className="eyebrow">ACCESS CONTROL</p><h1>Members</h1></div>
                  <button className="primary-button" disabled={working} onClick={() => void addMember()}>Add member</button>
                </div>
                <p className="section-copy">Only organization owners can manage membership. Add an existing signed-in user by Clerk ID.</p>
                <div className="member-list">{members.map(member => (
                  <article className="member-row" key={member.user_id}>
                    <div><strong>{member.user_id}</strong><span>{member.role} · {member.status}</span></div>
                    {member.status === 'active' && <div className="member-actions">
                      <label className="sr-only" htmlFor={`role-${member.user_id}`}>Role for {member.user_id}</label>
                      <select id={`role-${member.user_id}`} value={member.role} disabled={working ||
                        (member.role === 'owner' && members.filter(item => item.status === 'active' && item.role === 'owner').length === 1)}
                        onChange={event => {
                          if (isRole(event.target.value))
                            void updateMemberRole(member.user_id, event.target.value);
                        }}>
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Owner</option>
                      </select>
                      <button className="quiet-button" disabled={working ||
                        (member.role === 'owner' && members.filter(item => item.status === 'active' && item.role === 'owner').length === 1)}
                        onClick={() => void removeMember(member.user_id)}>Remove</button>
                    </div>}
                  </article>
                ))}</div>
              </>
            ) : (
              <>
                <div className="page-heading"><div><p className="eyebrow">ORGANIZATION RECORD</p><h1>Audit history</h1></div></div>
                <p className="section-copy">Recent membership and draft changes for this organization.</p>
                <div className="member-list">{events.map(event => (
                  <article className="member-row" key={event.id}>
                    <div><strong>{event.action}</strong><span>{event.actor_id} · {event.resource_id}</span></div>
                    <time>{new Date(event.created_at).toLocaleString()}</time>
                  </article>
                ))}</div>
                {!events.length && <div className="empty-panel">No audit events yet.</div>}
              </>
            )}
          <footer>WebC Agent · Private local prototype · No production services connected</footer>
        </section>
      </div>
    </main>
  );
}

export default function App() {
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey) return (
    <AuthScreen eyebrow="CONFIGURATION REQUIRED" title="Set up development sign-in">
      <p>Add a Clerk development publishable key to the local environment to sign in. No credentials are included in this project.</p>
    </AuthScreen>
  );
  return <Workspace />;
}
