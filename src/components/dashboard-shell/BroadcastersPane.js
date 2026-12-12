'use client';

import { Shield, Send, CheckCircle, XCircle, Clock, AlertTriangle } from 'lucide-react';
import { useBroadcastersData } from '@/hooks/useBroadcastersData';
import Pane from './Pane';
import ResizableWidth from './ResizableWidth';
import { MONO } from './treatments';
import Avatar from '@/components/ui/Avatar';

const TONE = { approved: '#07fc03', waiting: '#f5c542', denied: '#ff6b6b' };
const PILL = { approved: 'g', waiting: 'y', denied: 'r' };
const LABEL = { approved: 'Approved', waiting: 'Waiting', denied: 'Denied' };
const STATUSES = [
    { id: 'approved', label: 'Approve', icon: CheckCircle },
    { id: 'denied', label: 'Deny', icon: XCircle },
    { id: 'waiting', label: 'Waiting', icon: Clock },
];
const HEAD = { display: 'flex', alignItems: 'center', gap: 12, height: 32, padding: '0 16px', fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#6a6a6a', borderBottom: '1px solid #2c2c2c' };

function Empty({ icon: Icon, title, hint }) {
    return (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: '#b0b0aa', padding: 24 }}>
            <div>
                <Icon size={28} strokeWidth={1.8} aria-hidden="true" />
                <p className="font-display" style={{ fontSize: 24, color: '#f4f4f2', margin: '10px 0 4px' }}>{title}</p>
                <p style={{ margin: 0, fontSize: 14 }}>{hint}</p>
            </div>
        </div>
    );
}

export default function BroadcastersPane({ t, d }) {
    const { broadcasters, error, testingWebhook, setStatus, testWebhook } = useBroadcastersData();
    const icon = <Shield size={18} strokeWidth={1.8} aria-hidden="true" />;

    if (error) {
        return (
            <Pane t={t} d={d} icon={icon} title="Broadcaster Access · Master Admin">
                <Empty icon={AlertTriangle} title="Couldn't load" hint={error} />
            </Pane>
        );
    }

    if (broadcasters.length === 0) {
        return (
            <Pane t={t} d={d} icon={icon} title="Broadcaster Access · Master Admin">
                <Empty icon={Shield} title="No broadcasters yet" hint="Anyone who signs in with Twitch appears here awaiting your review." />
            </Pane>
        );
    }

    const approved = broadcasters.filter(b => b.status === 'approved').length;
    const waiting = broadcasters.filter(b => b.status !== 'approved' && b.status !== 'denied').length;

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: d.gutter }}>
            <Pane t={t} d={d} icon={icon} title="Broadcaster Access · Master Admin" flush
                actions={<button type="button" className="wp-mini" onClick={testWebhook} disabled={testingWebhook}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Send size={14} aria-hidden="true" />{testingWebhook ? 'Sending…' : 'Test webhook'}</span></button>}>
                {/* One wrapper so this is Pane's only flush child — Pane's own content gap would otherwise land between every row. */}
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <div style={HEAD}>
                        <span style={{ width: 34 }} /><span style={{ flex: 1 }}>Broadcaster</span><span style={{ width: 110 }}>Status</span><span style={{ width: 260 }}>Decision</span>
                    </div>
                    {broadcasters.map(b => {
                        const status = b.status || 'waiting';
                        return (
                            <div key={b.id} className="wp-msg-row" style={{ alignItems: 'center', minHeight: 52, padding: '6px 16px', boxShadow: `inset 3px 0 0 ${TONE[status] || TONE.waiting}` }}>
                                <Avatar photoURL={b.photoURL} username={b.twitchUsername || b.displayName} size={34} />
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 15, fontWeight: 700, color: t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.displayName}</div>
                                    {b.twitchUsername && <div style={{ fontFamily: MONO, fontSize: 12, color: t.faint }}>@{b.twitchUsername}</div>}
                                </div>
                                <span style={{ width: 110, flex: 'none' }}><span className={`wp-badge ${PILL[status] || 'y'}`}>{LABEL[status] || 'Waiting'}</span></span>
                                <div style={{ width: 260, flex: 'none', display: 'flex', gap: 6 }}>
                                    {/* Per the board: the active Approve is green, the active Deny red, Waiting stays plain. */}
                                    {STATUSES.map(s => (
                                        <button key={s.id} type="button" className={`wp-mini${status === s.id && s.id === 'approved' ? ' go' : ''}${status === s.id && s.id === 'denied' ? ' warn' : ''}`}
                                            onClick={() => setStatus(b.id, s.id, status)} aria-pressed={status === s.id}><span>{s.label}</span></button>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </Pane>
            <ResizableWidth t={t} storageKey="sc-stats-w" defaultWidth={300} minWidth={220} maxWidth={400} style={{ display: 'flex', flexDirection: 'column', gap: d.gutter }}>
                {[[broadcasters.length, 'Registered'], [approved, 'Approved'], [waiting, 'Awaiting review']].map(([n, l]) => (
                    <section key={l} className="wp-pane" style={{ padding: 16 }}>
                        <div className="font-display" style={{ fontSize: 40, lineHeight: '44px', color: t.accent }}>{n}</div>
                        <div style={{ color: t.dim, fontSize: 14 }}>{l}</div>
                    </section>
                ))}
            </ResizableWidth>
        </div>
    );
}
