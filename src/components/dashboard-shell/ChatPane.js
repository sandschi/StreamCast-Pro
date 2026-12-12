'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, Clock, Check, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { mapSettingsRowToFlat } from '@/lib/settingsMapping';
import { useAuth } from '@/context/AuthContext';
import ResizableWidth from './ResizableWidth';
import { MONO } from './treatments';
import ChatMessageRow from './ChatMessageRow';
import MessageBubble from '@/components/overlay/MessageBubble';

const DEFAULT_SETTINGS = {
    posX: 5, posY: 85, bubbleStyle: 'classic', showAvatar: true, avatarSize: 28,
    fontSize: 15, nameSize: 11, textColor: '#ffffff', strokeColor: '#000000', borderRadius: 16, animationStyle: 'slide',
};

function PaneHeader({ icon, title, tone, children }) {
    return (
        <div className="wp-pane-h">
            {icon}
            <h3 style={tone ? { color: tone } : undefined}>{title}</h3>
            <span style={{ flex: 1 }} />
            {children}
        </div>
    );
}

// Accepts the return value of useChatData as `chat`: lifted to the dashboard
// shell so the connection it opens survives tab switches (this pane is kept
// mounted, just hidden) and so the header can show the same real connection state.
export default function ChatPane({ t, d, userRole, chat, hidden = false, muted = false }) {
    const { user, userData } = useAuth();
    const {
        effectiveUid,
        displayMessages,
        connectionStatus,
        channelName,
        suggestions,
        activeMessage,
        queuedMessages,
        hideOverlay,
        sendToScreen,
        queueMessage,
        removeFromQueue,
        approveSuggestion,
        denySuggestion,
        reconnect,
    } = chat;

    const [overlaySettings, setOverlaySettings] = useState(DEFAULT_SETTINGS);
    useEffect(() => {
        if (!effectiveUid || !supabase) return;
        supabase.from('settings').select('*').eq('user_id', effectiveUid).maybeSingle()
            .then(({ data }) => { if (data) setOverlaySettings({ ...DEFAULT_SETTINGS, ...mapSettingsRowToFlat(data) }); });
        const channel = supabase
            .channel(`chat-pane-settings-${effectiveUid}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'settings', filter: `user_id=eq.${effectiveUid}` }, (payload) => {
                if (payload.eventType !== 'DELETE') setOverlaySettings({ ...DEFAULT_SETTINGS, ...mapSettingsRowToFlat(payload.new) });
            })
            .subscribe();
        return () => supabase.removeChannel(channel);
    }, [effectiveUid]);

    const conn = connectionStatus === 'connected' ? 'connected' : connectionStatus === 'connecting' ? 'reconnecting' : 'disconnected';
    // The whole inspector column (queue, on-stream preview, Hide/quick actions)
    // is moderator/broadcaster-only - excluded 'viewer' but not 'denied', so a
    // denied user's own dashboard rendered these controls too.
    const showInspector = userRole === 'broadcaster' || userRole === 'mod';

    const copy = (text) => { if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => { }); };
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    const sendTestMessage = () => sendToScreen({
        username: userData?.display_name || user?.user_metadata?.name || 'Test User', login: 'test', color: '#07fc03', avatarUrl: userData?.photo_url || user?.user_metadata?.avatar_url || null,
        fragments: [{ type: 'text', content: 'This is a test message from the dashboard.' }],
    });

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: hidden ? 'none' : 'flex', gap: d.gutter }}>
            <section className="wp-pane" style={{ flex: 1 }}>
                <PaneHeader icon={<MessageSquare size={18} strokeWidth={1.8} color="#b0b0aa" />} title={`Twitch Chat · #${channelName || '…'}`}>
                    <span style={{ fontSize: 12, color: t.faint }}>{userRole === 'viewer' ? 'Suggestion mode' : `${displayMessages.length} msg`}</span>
                    {userRole !== 'viewer' && <button type="button" className="wp-mini" onClick={reconnect}><span>Reconnect</span></button>}
                </PaneHeader>
                {userRole === 'viewer' && (
                    <div role="status" style={{ flex: 'none', padding: '10px 16px', borderBottom: `1px solid ${t.hair}`, background: 'rgba(255,46,147,.07)', fontSize: 14, color: t.spark }}>
                        You are here as a viewer. &quot;Suggest&quot; sends the message to the broadcaster, who can approve it.
                    </div>
                )}
                {conn !== 'connected' && (
                    <div role={conn === 'disconnected' ? 'alert' : 'status'} style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: `1px solid ${conn === 'disconnected' ? t.danger : t.warning}`, background: conn === 'disconnected' ? 'rgba(255,107,107,.08)' : 'rgba(245,197,66,.08)', fontSize: 14 }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: conn === 'disconnected' ? t.danger : t.warning, flex: 'none' }} />
                        <b style={{ color: conn === 'disconnected' ? t.danger : t.warning }}>
                            {conn === 'reconnecting' ? 'Reconnecting to Twitch chat…' : 'Not connected to Twitch chat.'}
                        </b>
                        <span style={{ color: t.dim }}>
                            {conn === 'reconnecting' ? 'Messages sent now may not reach the overlay.' : 'The log below is the last state before the connection dropped.'}
                        </span>
                        <span style={{ flex: 1 }} />
                        {conn === 'disconnected' && <button type="button" className="wp-mini go" onClick={reconnect}><span>Reconnect</span></button>}
                    </div>
                )}
                {userRole !== 'viewer' && !muted && suggestions.length > 0 && (
                    <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', borderBottom: `1px solid ${t.hair}`, background: 'rgba(255,46,147,.07)', overflowX: 'auto', overflowY: 'hidden' }}>
                        <span className="wp-badge m">Suggestions</span>
                        {suggestions.map((sug) => (
                            <span key={sug.id} className="wp-pill" style={{ height: 32, borderColor: t.spark, color: t.text }}>
                                <span style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{sug.username}: {sug.fragments?.[0]?.content}</span>
                                <button type="button" className="wp-mini go" style={{ height: 22, padding: '0 6px' }} aria-label="Approve" onClick={() => approveSuggestion(sug)}><span><Check size={14} strokeWidth={2} /></span></button>
                                <button type="button" className="wp-mini warn" style={{ height: 22, padding: '0 6px' }} aria-label="Deny" onClick={() => denySuggestion(sug.id)}><span><X size={14} strokeWidth={2} /></span></button>
                            </span>
                        ))}
                    </div>
                )}
                <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    {displayMessages.length === 0 && (
                        <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: t.dim, padding: 24 }}>
                            <div>
                                <MessageSquare size={28} strokeWidth={1.8} aria-hidden="true" />
                                <p className="font-display" style={{ fontSize: 24, color: t.text, margin: '10px 0 4px' }}>No messages yet</p>
                                <p style={{ margin: 0, fontSize: 14 }}>Once someone types in your Twitch chat it appears here.</p>
                            </div>
                        </div>
                    )}
                    {displayMessages.map((msg) => (
                        <ChatMessageRow key={msg.id} t={t} msg={msg} userRole={userRole} onShow={() => sendToScreen(msg)} onShowPermanent={() => sendToScreen(msg, true)} onQueue={() => queueMessage(msg)} />
                    ))}
                </div>
            </section>

            {showInspector && (
                <ResizableWidth t={t} storageKey="sc-inspector-w" defaultWidth={340} minWidth={260} maxWidth={480} style={{ display: 'flex', flexDirection: 'column', gap: d.gutter, minHeight: 0 }}>
                    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: d.gutter }}>
                    <section className="wp-pane" style={{ flex: 'none' }}>
                        <PaneHeader icon={<span style={{ width: 8, height: 8, borderRadius: '50%', background: activeMessage ? t.accent : t.faint, boxShadow: activeMessage ? `0 0 8px ${t.accent}` : 'none' }} />}
                            title={activeMessage ? 'On stream' : 'Overlay idle'} tone={activeMessage ? t.accent : t.dim}>
                            {activeMessage && <button type="button" className="wp-mini warn" onClick={hideOverlay}><span>Hide</span></button>}
                        </PaneHeader>
                        <div className="wp-pane-b">
                            <div className="wp-stage">
                                {activeMessage
                                    ? <MessageBubble message={activeMessage} settings={overlaySettings} />
                                    : <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: t.faint, fontSize: 13, textAlign: 'center' }}>
                                        <span>Nothing on stream.<br />Send a message to preview it.</span>
                                    </div>}
                            </div>
                        </div>
                    </section>
                    <section className="wp-pane" style={{ flex: 'none' }}>
                        <PaneHeader icon={<Clock size={18} strokeWidth={1.8} color="#b0b0aa" />} title={`Queue · ${queuedMessages.length}`} />
                        <div className="wp-pane-b" style={{ gap: 8, padding: '10px 16px' }}>
                            {queuedMessages.length === 0 && <span style={{ color: t.faint, fontSize: 14 }}>Empty</span>}
                            {queuedMessages.map((qm, i) => (
                                <div key={qm.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                                    <span style={{ width: 16, textAlign: 'center', color: t.faint, fontSize: 13, flex: 'none', fontFamily: MONO }}>{i + 1}</span>
                                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        <b style={{ color: qm.color || t.text }}>{qm.username}</b> · {qm.fragments?.find((f) => f.type === 'text')?.content || ''}
                                    </span>
                                    <button type="button" onClick={() => removeFromQueue(qm.id)} title="Remove from queue" aria-label="Remove from queue" style={{ display: 'grid', placeItems: 'center', width: 24, height: 24, flex: 'none', border: 0, background: 'transparent', color: t.faint, cursor: 'pointer' }}>
                                        <X size={16} strokeWidth={1.8} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </section>
                    {userRole === 'broadcaster' && (
                    <section className="wp-pane" style={{ flex: 'none' }}>
                        <PaneHeader title="Quick actions" />
                        <div className="wp-pane-b" style={{ gap: 10 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={sendTestMessage}>Send test message</button>
                                {activeMessage && activeMessage.duration !== -1 && (
                                    <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={() => sendToScreen(activeMessage, true)}>Show permanently ∞</button>
                                )}
                                <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={hideOverlay}>Hide overlay</button>
                                <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={() => copy(`${origin}/overlay/${effectiveUid}`)}>Copy overlay URL</button>
                                <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={() => copy(`${origin}/dashboard?host=${effectiveUid}`)}>Copy dashboard link</button>
                            </div>
                        </div>
                    </section>
                    )}
                    </div>
                </ResizableWidth>
            )}
        </div>
    );
}
