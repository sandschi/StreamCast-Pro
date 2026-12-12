'use client';
export const dynamic = 'force-dynamic';

import { useSearchParams, useRouter } from 'next/navigation';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { mapSettingsRowToFlat, buildSettingsUpdate } from '@/lib/settingsMapping';
import { computeExpiresAt } from '@/lib/activeMessage';

import { WP } from '@/components/dashboard-shell/treatments';
import { NAV, ROLE_TABS } from '@/components/dashboard-shell/nav';
import AppHeader from '@/components/dashboard-shell/AppHeader';
import AlertBar from '@/components/dashboard-shell/AlertBar';
import LoginWindow from '@/components/dashboard-shell/LoginWindow';
import ReviewWindow from '@/components/dashboard-shell/ReviewWindow';
import ChatPane from '@/components/dashboard-shell/ChatPane';
import HistoryPane from '@/components/dashboard-shell/HistoryPane';
import UsersPane from '@/components/dashboard-shell/UsersPane';
import KaraFunPane from '@/components/dashboard-shell/KaraFunPane';
import KaraokePane from '@/components/dashboard-shell/KaraokePane';
import SettingsPane from '@/components/dashboard-shell/SettingsPane';
import ApiPane from '@/components/dashboard-shell/ApiPane';
import BroadcastersPane from '@/components/dashboard-shell/BroadcastersPane';
import ChangelogModal from '@/components/dashboard/ChangelogModal';
import DeleteAccountModal from '@/components/dashboard-shell/DeleteAccountModal';
import { usePreviewAllowed, PREVIEW_ROLES } from '@/lib/previewAs';
import { useChatData } from '@/hooks/useChatData';
import { useKaraFunData } from '@/hooks/useKaraFunData';

const OVERLAY_WRITES = new Set(['Show Last Message', 'Show Permanently  ∞', 'Hide Overlay', 'Send Test Message', 'Approve All Suggestions']);
const PANES = { history: HistoryPane, users: UsersPane, karafun: KaraFunPane, karaoke: KaraokePane, settings: SettingsPane, api: ApiPane, broadcasters: BroadcastersPane };

function VerifyingBlock({ t }) {
    return (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', gap: 12, textAlign: 'center', padding: 24 }}>
            <div style={{ width: 40, height: 40, border: `3px solid ${t.hair}`, borderTopColor: t.accent, borderRadius: '50%', animation: 'sc-spin 0.8s linear infinite' }} />
            <div>
                <div style={{ fontFamily: 'var(--font-sans)', fontSize: 15, fontWeight: 700, color: t.text }}>Verifying Security…</div>
                <div style={{ marginTop: 4, fontFamily: 'var(--font-sans)', fontSize: 12.5, color: t.dim }}>Performing deep identity handshake with Twitch.</div>
            </div>
            <style>{`@keyframes sc-spin { to { transform: rotate(360deg); } }`}</style>
        </div>
    );
}

function DashboardContent() {
    const { user, userData, loginWithTwitch, logout, isMasterAdmin, loading, slow } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();

    const activeTab = searchParams.get('tab') || 'chat';
    const hostParam = searchParams.get('host');

    const setActiveTab = (tab) => {
        const params = new URLSearchParams(searchParams);
        params.set('tab', tab);
        router.push(`?${params.toString()}`);
    };

    const [copyState, setCopyState] = useState(null);
    const [isModAuthorized, setIsModAuthorized] = useState(false);
    const [userRole, setUserRole] = useState(null);
    const [broadcasterStatus, setBroadcasterStatus] = useState('waiting');
    const [verifyingMod, setVerifyingMod] = useState(true);
    const [userSettings, setUserSettings] = useState({ karafunEnabled: false, karaokeEnabled: false });
    const [privateConfig, setPrivateConfig] = useState({ apiToken: null });
    const [showChangelog, setShowChangelog] = useState(false);
    // Delete-account dialog opened from the account menu (only offered to people without a Settings tab).
    const [showOwnDelete, setShowOwnDelete] = useState(false);
    const [suggestionsMuted, setSuggestionsMuted] = useState(false);
    const [settingsSection, setSettingsSection] = useState('overlay');

    // Last-fetched raw settings row, kept alongside the flattened
    // `userSettings` state purely so updateAppearance below can merge a
    // single field into the `appearance` jsonb column without clobbering the
    // rest of it - PostgREST has no partial-jsonb-merge, so the whole column
    // has to be sent on every update.
    const settingsRowRef = useRef(null);

    // The old UI-scale zoom is gone; clear any zoom a previous version left on <html> so it can't stick around.
    useEffect(() => {
        document.documentElement.style.zoom = '';
        try { window.localStorage.removeItem('sc-ui-scale'); } catch (e) { /* storage unavailable */ }
    }, []);

    const targetUid = hostParam || user?.id;
    const isModeratorMode = hostParam && hostParam !== user?.id;

    const hasVerifiedAccess = isMasterAdmin ||
        (userRole === 'broadcaster' && broadcasterStatus === 'approved') ||
        (userRole === 'mod' && isModAuthorized) ||
        (userRole === 'viewer') ||
        (userRole === 'singer');

    // Verifying Moderator Permissions
    useEffect(() => {
        if (!user || !supabase) return;
        let cleanup = () => { };

        if (isMasterAdmin) {
            console.log('Permission Check: Master Admin detected. Full Access Granted.');
            setTimeout(() => {
                setIsModAuthorized(true);
                setUserRole('broadcaster');
                setVerifyingMod(false);
                setBroadcasterStatus('approved');
            }, 0);
            return;
        }

        if (!isModeratorMode || !hostParam || hostParam === user.id) {
            console.log('Permission Check: Broadcaster/Local detected. Access Granted.');
            setTimeout(() => {
                setIsModAuthorized(true);
                setUserRole('broadcaster');
                setVerifyingMod(false);
            }, 0);

            // No username-based override here: the master admin is handled
            // by the claim-based isMasterAdmin branch above, and a
            // twitch_username match alone must never unlock the dashboard.
            const applyStatus = (data) => {
                setBroadcasterStatus(data?.status || 'waiting');
            };

            supabase.from('users').select('status').eq('id', user.id).maybeSingle()
                .then(({ data }) => applyStatus(data));

            const channel = supabase
                .channel(`dashboard-user-status-${user.id}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'users', filter: `id=eq.${user.id}` }, (payload) => {
                    applyStatus(payload.eventType === 'DELETE' ? null : payload.new);
                })
                .subscribe();
            cleanup = () => supabase.removeChannel(channel);
        } else {
            setTimeout(() => setVerifyingMod(true), 0);

            const applyRole = (data) => {
                const role = data?.role || 'viewer';
                setUserRole(role);
                setIsModAuthorized(role === 'mod' || role === 'broadcaster');
                setVerifyingMod(false);
                console.log('Current User Role:', role);
            };

            supabase.from('permissions').select('role').eq('user_id', hostParam).eq('viewer_id', user.id).maybeSingle()
                .then(({ data }) => applyRole(data));

            const channel = supabase
                .channel(`dashboard-user-role-${hostParam}-${user.id}`)
                .on('postgres_changes', { event: '*', schema: 'public', table: 'permissions', filter: `user_id=eq.${hostParam}` }, (payload) => {
                    const isDelete = payload.eventType === 'DELETE';
                    const viewerId = isDelete ? payload.old?.viewer_id : payload.new?.viewer_id;
                    if (viewerId !== user.id) return;
                    applyRole(isDelete ? null : payload.new);
                })
                .subscribe();
            cleanup = () => supabase.removeChannel(channel);
        }

        return () => cleanup();
    }, [user, hostParam, isModeratorMode, isMasterAdmin, targetUid]);

    // Presence heartbeat - deliberately its own effect, not folded into the
    // permission-verification one above: that effect returns early for the
    // isMasterAdmin branch, which used to skip this heartbeat entirely for a
    // master admin viewing their own dashboard (silently made them impossible
    // to mark online/participating for karaoke rotation - see #27). Also was
    // gated on hostParam alone before, so a broadcaster viewing their own
    // dashboard (no ?host=) never wrote their own presence doc either;
    // targetUid covers both cases (self or hosted) the same way.
    useEffect(() => {
        if (!user || !targetUid || !supabase) return;
        const updatePresence = async () => {
            const { data: myData } = await supabase.from('users').select('display_name, photo_url, twitch_username').eq('id', user.id).maybeSingle();
            await supabase.from('online').upsert({
                user_id: targetUid,
                viewer_id: user.id,
                last_seen: new Date().toISOString(),
                display_name: myData?.display_name || user.user_metadata?.name,
                photo_url: myData?.photo_url || user.user_metadata?.avatar_url,
                twitch_username: myData?.twitch_username || user.user_metadata?.name?.toLowerCase(),
            }, { onConflict: 'user_id,viewer_id' });
        };
        updatePresence();
        const heartbeatInterval = setInterval(updatePresence, 30000);
        return () => clearInterval(heartbeatInterval);
    }, [user, targetUid]);

    // Stable Settings Listener
    useEffect(() => {
        if (!targetUid || !supabase) return;

        const applySettingsRow = (row) => {
            settingsRowRef.current = row;
            setUserSettings(row ? mapSettingsRowToFlat(row) : { karafunEnabled: false, karaokeEnabled: false });
        };

        supabase.from('settings').select('*').eq('user_id', targetUid).maybeSingle()
            .then(({ data }) => applySettingsRow(data));

        const settingsChannel = supabase
            .channel(`dashboard-settings-${targetUid}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'settings', filter: `user_id=eq.${targetUid}` }, (payload) => {
                applySettingsRow(payload.eventType === 'DELETE' ? null : payload.new);
            })
            .subscribe();

        // One-time fetch, not live: unlike settings above, private_config has
        // no independent write source while this tab is open besides this
        // dashboard's own token-regenerate flow, which already updates
        // `privateConfig` locally on success (see useApiSettingsData.js) - a
        // realtime channel here would only ever echo back what this same tab
        // just wrote.
        if (user && (isMasterAdmin || userRole === 'broadcaster')) {
            supabase.from('private_config').select('api_token').eq('user_id', targetUid).maybeSingle()
                .then(({ data, error }) => {
                    if (error) {
                        console.error('Error loading private config:', error);
                        setPrivateConfig({ apiToken: null });
                        return;
                    }
                    setPrivateConfig(data ? { apiToken: data.api_token } : { apiToken: null });
                });
        } else {
            setPrivateConfig({ apiToken: null });
        }

        return () => { supabase.removeChannel(settingsChannel); };
    }, [targetUid, user, isMasterAdmin, userRole]);

    useEffect(() => {
        if (copyState) {
            const timer = setTimeout(() => setCopyState(null), 2000);
            return () => clearTimeout(timer);
        }
    }, [copyState]);

    const copyToClipboard = async (type) => {
        if (!user) return;
        const baseUrl = window.location.origin;
        const url = type === 'overlay'
            ? `${baseUrl}/overlay/${user.id}`
            : `${baseUrl}/dashboard?host=${user.id}`;

        try {
            await navigator.clipboard.writeText(url);
            setCopyState(type);
        } catch (err) {
            console.error('Failed to copy!', err);
        }
    };

    // Chat is lifted to this level (instead of living inside ChatPane) so the
    // tmi.js connection survives tab switches, exactly like the classic
    // Chat.js stayed mounted (hidden via CSS) regardless of active tab — and
    // so the title/status bar chrome can show its real connection state.
    const chatEnabled = hasVerifiedAccess && !verifyingMod;
    const chat = useChatData({ targetUid: chatEnabled ? targetUid : null, userRole, enabled: chatEnabled });

    // Same reasoning as chat above: lifted here (rather than each of
    // KaraokePane/KaraFunPane calling useKaraFunData independently) so there's
    // one real socket instead of two components separately reconnecting on
    // every tab switch, and so the status bar can show the party's actual
    // live connection state instead of just "is it configured".
    const karaFun = useKaraFunData({ targetUid: chatEnabled ? targetUid : null, userSettings });

    // "Preview as" (master admin, Beta only, see lib/previewAs.js): redraws the UI as another role. effRole /
    // effAdmin drive only what is shown; the real role, rights and data hooks are untouched.
    const previewAllowed = usePreviewAllowed();
    const [previewAs, setPreviewAs] = useState(null);
    const [previewDelete, setPreviewDelete] = useState(false);
    const previewOn = !!(previewAllowed && isMasterAdmin && previewAs);
    const effRole = previewOn ? PREVIEW_ROLES[previewAs].role : userRole;
    const effAdmin = isMasterAdmin && !previewOn;
    const onPreview = (id) => {
        if (id === 'delete') { setPreviewDelete(true); return; }
        setPreviewAs(id === 'exit' ? null : id);
        if (id !== 'exit') setActiveTab('chat');
    };

    const allowed = useMemo(() => {
        // userRole is set to 'broadcaster' optimistically the moment someone reaches
        // their own dashboard, before broadcasterStatus (waiting/approved/denied) is
        // known — without this check, a pending or denied broadcaster would see the
        // full tab strip even though the body correctly shows the gate screen.
        if (!hasVerifiedAccess) return [];
        const base = ROLE_TABS[effRole] || [];
        const extra = [];
        // 'karafun' ("KaraFun Mod") also now hosts karaoke request oversight,
        // the staging queue, rotation order, and playback controls (gated
        // separately on karaokeEnabled inside the pane) - open to mod here
        // too, not just broadcaster, since those are real mod actions.
        // Karaoke mode (Settings) is the master switch: off = no Karaoke or KaraFun tab at all. The KaraFun connection
        // itself (karafunEnabled) is switched on inside the KaraFun tab, so the tab has to exist without it.
        if ((effRole === 'broadcaster' || effRole === 'mod' || effAdmin) && userSettings?.karaokeEnabled) extra.push('karafun');
        // Open to every role (unlike 'karafun', which is broadcaster/mod-only
        // settings) - viewers and singers are exactly who this tab is for.
        if (userSettings?.karaokeEnabled) extra.push('karaoke');
        if (effAdmin) extra.push('broadcasters');
        return NAV.map(n => n.id).filter(id => base.includes(id) || extra.includes(id));
    }, [hasVerifiedAccess, effRole, effAdmin, userSettings?.karaokeEnabled]);

    // While previewing a lesser role, anything that would write to the overlay is switched off, so a preview click
    // can never show a message on stream.
    const noop = () => { };
    const chatUi = previewOn && effRole !== 'broadcaster'
        ? { ...chat, sendToScreen: noop, queueMessage: noop, hideOverlay: noop, approveSuggestion: noop, denySuggestion: noop, removeFromQueue: noop }
        : chat;

    // Cmd/Ctrl+1-9 tab switching
    useEffect(() => {
        const h = (e) => {
            if (!(e.metaKey || e.ctrlKey)) return;
            const n = parseInt(e.key, 10);
            if (n >= 1 && n <= allowed.length) { e.preventDefault(); setActiveTab(allowed[n - 1]); }
        };
        window.addEventListener('keydown', h);
        return () => window.removeEventListener('keydown', h);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allowed]);

    // One look (WidgetPunk): the four selectable dashboard looks, density, menu bar and status bar are gone.
    const t = WP;
    const d = { compact: false, toolbar: 44, row: 34, pad: 16, gap: 14, gutter: 16, inspector: 340 };

    const conn = chat.connectionStatus === 'connected' ? 'connected' : chat.connectionStatus === 'connecting' ? 'reconnecting' : 'disconnected';

    const updateAppearance = async (key, value) => {
        if (!targetUid || !supabase) return;
        try {
            // upsert, not update: a brand-new broadcaster has no settings row
            // yet (no DB trigger creates one on signup) - update() would
            // silently affect 0 rows in that case.
            const update = buildSettingsUpdate(key, value, settingsRowRef.current?.appearance);
            await supabase.from('settings').upsert({ user_id: targetUid, ...update }, { onConflict: 'user_id' });
        } catch (e) { console.error(`Error saving ${key}:`, e); }
    };

    const exportHistory = async () => {
        if (!targetUid || !supabase) return;
        try {
            // Page through the whole table instead of capping at one batch —
            // a broadcaster's history can run well past a single query's
            // worth, and a silently truncated export is worse than a few
            // extra round trips.
            const PAGE_SIZE = 500;
            const rows = [];
            let from = 0;
            for (; ;) {
                const { data, error } = await supabase.from('history').select('*').eq('user_id', targetUid)
                    .order('timestamp', { ascending: false }).range(from, from + PAGE_SIZE - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                rows.push(...data);
                if (data.length < PAGE_SIZE) break;
                from += PAGE_SIZE;
            }
            const exportPayload = { exportedAt: new Date().toISOString(), messageCount: rows.length, messages: rows };
            const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `streamcast-history-${Date.now()}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (e) { console.error('Error exporting history:', e); }
    };

    const showLastMessage = async () => {
        if (!targetUid || !supabase) return;
        try {
            const { data: last, error } = await supabase.from('history').select('payload').eq('user_id', targetUid)
                .order('timestamp', { ascending: false }).limit(1).maybeSingle();
            if (error || !last) return;
            await supabase.from('active_message').upsert({
                user_id: targetUid,
                payload: { ...last.payload, activeId: crypto.randomUUID() },
                expires_at: computeExpiresAt(userSettings?.displayDuration),
            }, { onConflict: 'user_id' });
        } catch (e) { console.error('Error showing last message:', e); }
    };

    const handleMenuSelect = (menu, item) => {
        // Same rule as chatUi above: no menu entry may put anything on the overlay while previewing a lesser role.
        if (previewOn && effRole !== 'broadcaster' && OVERLAY_WRITES.has(item)) return;
        switch (item) {
            case 'Copy Overlay URL': return copyToClipboard('overlay');
            case 'Copy Moderator Link': return copyToClipboard('mod');
            case 'Export Message History…': return exportHistory();
            case 'Sign Out': return logout();
            case 'Show Last Message': return showLastMessage();
            case 'Show Permanently  ∞': return chat.activeMessage && chat.sendToScreen(chat.activeMessage, true);
            case 'Hide Overlay': return chat.hideOverlay();
            case 'Send Test Message': return chat.sendToScreen({
                username: userData?.display_name || user?.user_metadata?.name || 'Test User', login: 'test', color: '#07fc03', avatarUrl: userData?.photo_url || user?.user_metadata?.avatar_url || null,
                fragments: [{ type: 'text', content: 'This is a test message from the dashboard.' }],
            });
            case 'Save Settings': return setActiveTab('settings');
            case 'Reconnect to Twitch': return chat.reconnect();
            case 'Clear Log': return chat.clearMessages();
            case 'Approve All Suggestions': return chat.suggestions.forEach(s => chat.approveSuggestion(s));
            case 'Mute Suggestions': return setSuggestionsMuted(m => !m);
            case 'Full Screen': return document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
            case 'Changelog': return setShowChangelog(true);
            case 'Delete Account…': return setShowOwnDelete(true);
            case 'Remote API Reference': return setActiveTab('api');
            // Opened in a new tab rather than navigated to in-place: this
            // dashboard holds a live Twitch chat connection (and any unsaved
            // settings) that navigating away would drop.
            case 'Terms': return window.open('/terms', '_blank', 'noopener,noreferrer');
            case 'Privacy': return window.open('/privacy', '_blank', 'noopener,noreferrer');
            case 'About StreamCast Pro': return window.open('/', '_blank', 'noopener,noreferrer');
            default: return;
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center gap-4">
                <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
                {/* Slow server answer: stay calm and keep waiting - the session is kept, nobody is signed out. */}
                {slow && <p role="status" className="text-sm text-zinc-400">Reconnecting…</p>}
            </div>
        );
    }

    if (!user) {
        return <LoginWindow onLogin={loginWithTwitch} />;
    }

    const current = allowed.includes(activeTab) ? activeTab : (allowed[0] || activeTab);
    const Body = PANES[current];
    const isVerifying = verifyingMod && isModeratorMode && !isMasterAdmin;
    const showChrome = hasVerifiedAccess && !verifyingMod;

    const navUser = { photoURL: userData?.photo_url || user?.user_metadata?.avatar_url, username: userData?.twitch_username || userData?.display_name || user?.user_metadata?.name };

    let gate = null;
    if (!hasVerifiedAccess && !isVerifying) {
        if (userRole === 'broadcaster' && !isModeratorMode && broadcasterStatus === 'waiting') {
            gate = { tone: 'waiting', title: 'Access pending', status: 'Waiting for approval', body: 'Your application is under review. You get access as soon as it is approved.' };
        } else if (userRole === 'broadcaster' && !isModeratorMode && broadcasterStatus === 'denied') {
            gate = { tone: 'denied', title: 'Access denied', status: 'Denied', body: 'Your account has no access to the dashboard.' };
        } else if (userRole === 'denied') {
            gate = { tone: 'denied', title: 'Access denied', status: 'Denied', body: 'Your access to this dashboard has been restricted by the broadcaster.' };
        }
    }

    return (
        <div className="wp-app" style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <AppHeader channel={chat.channelName || navUser.username} conn={conn} user={navUser}
                role={showChrome ? (previewOn ? `Preview: ${PREVIEW_ROLES[previewAs].label}` : isMasterAdmin ? 'Master admin' : (userRole || '')) : ''} isMasterAdmin={isMasterAdmin}
                tab={current} allowed={allowed} onTab={setActiveTab} restricted={!hasVerifiedAccess}
                effRole={effRole}
                previewEnabled={previewAllowed && isMasterAdmin} previewActive={previewOn} onPreview={onPreview}
                onAir={chat.activeMessage} karafunEnabled={!!(userSettings?.karaokeEnabled && userSettings?.karafunEnabled)} partyId={karaFun.partyId} karaFunConnected={karaFun.connected}
                karaFunLinkState={karaFun.linkState} karaFunReconnecting={karaFun.reconnecting} onKaraFunReconnect={previewOn ? undefined : karaFun.requestReconnect}
                onAction={(item) => handleMenuSelect('', item === 'About WidgetPunk' ? 'About StreamCast Pro' : item)} suggestionsMuted={suggestionsMuted} />
            <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
                <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                    <AlertBar t={t} d={d} alert="none" />
                    {previewOn && (
                        <div className="wp-msg wp-msg-note" role="status" style={{ margin: `${d.gutter}px ${d.gutter}px 0`, display: 'flex', alignItems: 'center', gap: 12 }}>
                            <span style={{ flex: 1 }}>
                                <strong>Preview</strong>: you are looking at the dashboard as a {PREVIEW_ROLES[previewAs].label.toLowerCase()} (a role someone can have on a channel). Your real role is unchanged{effRole === 'singer' ? ', and the requests shown are examples.' : '.'} Sending to the overlay and changing roles are switched off while you preview.
                            </span>
                            <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={() => setPreviewAs(null)}>Exit preview</button>
                        </div>
                    )}
                    <div style={{ flex: 1, minHeight: 0, display: 'flex', padding: d.gutter }}>
                        {isVerifying ? (
                            <VerifyingBlock t={t} />
                        ) : gate ? (
                            <ReviewWindow t={t} d={d} {...gate} />
                        ) : (
                            <>
                                <ChatPane t={t} d={d} userRole={effRole} chat={chatUi} hidden={current !== 'chat'} muted={suggestionsMuted} />
                                {current !== 'chat' && Body && (
                                    <Body
                                        t={t} d={d} targetUid={targetUid} userRole={effRole} user={user}
                                        userSettings={userSettings} privateConfig={privateConfig} setPrivateConfig={setPrivateConfig}
                                        isMasterAdmin={effAdmin} isModeratorMode={isModeratorMode || (previewOn && effRole === 'mod')}
                                        activeSection={settingsSection} onSection={setSettingsSection} karaFun={karaFun} chat={chatUi}
                                        preview={previewOn}
                                    />
                                )}
                            </>
                        )}
                    </div>
                </div>
            </div>
            <ChangelogModal open={showChangelog} onClose={() => setShowChangelog(false)} />
            {!isMasterAdmin && <DeleteAccountModal t={t} open={showOwnDelete} onClose={() => setShowOwnDelete(false)} />}
            {previewAllowed && isMasterAdmin && <DeleteAccountModal t={t} open={previewDelete} preview onClose={() => setPreviewDelete(false)} />}
        </div>
    );
}

export default function DashboardPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
                <div className="w-12 h-12 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            </div>
        }>
            <DashboardContent />
        </Suspense>
    );
}
