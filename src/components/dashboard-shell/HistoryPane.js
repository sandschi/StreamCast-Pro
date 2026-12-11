'use client';

import Image from 'next/image';
import { History as HistoryIcon, Trash2 } from 'lucide-react';
import { useHistoryData } from '@/hooks/useHistoryData';
import Pane from './Pane';
import { MONO } from './treatments';
import Avatar from '@/components/ui/Avatar';
import { formatTimestamp } from '@/lib/utils';

const HEAD = { display: 'flex', alignItems: 'center', gap: 12, height: 32, padding: '0 16px', fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#6a6a6a', borderBottom: '1px solid #2c2c2c' };

export default function HistoryPane({ t, d, targetUid, userRole, preview = false }) {
    const real = useHistoryData({ targetUid, userRole });
    // While the master admin previews another role (lib/previewAs.js), nothing here may touch the overlay or the history.
    const { history, activeMessage, hideOverlay, resendToScreen, clearHistory } = preview ? { ...real, hideOverlay: () => { }, resendToScreen: () => { }, clearHistory: () => { } } : real;
    const canModerate = userRole === 'broadcaster' || userRole === 'mod';
    const icon = <HistoryIcon size={18} strokeWidth={1.8} aria-hidden="true" />;

    if (history.length === 0) {
        return (
            <Pane t={t} d={d} icon={icon} title="Message History · Last 50">
                <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: t.dim, padding: 24 }}>
                    <div>
                        <HistoryIcon size={28} strokeWidth={1.8} aria-hidden="true" />
                        <p className="font-display" style={{ fontSize: 24, color: t.text, margin: '10px 0 4px' }}>Nothing sent yet</p>
                        <p style={{ margin: 0, fontSize: 14 }}>Messages you push to your stream are kept here.</p>
                    </div>
                </div>
            </Pane>
        );
    }

    return (
        <Pane t={t} d={d} icon={icon} title="Message History · Last 50" flush
            actions={<>
                <span style={{ fontSize: 12, color: t.faint }}>{history.length} record{history.length === 1 ? '' : 's'}</span>
                {activeMessage && canModerate && <button type="button" className="wp-mini warn" onClick={hideOverlay}><span>Hide</span></button>}
                {canModerate && <button type="button" className="wp-mini warn" onClick={clearHistory}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Trash2 size={14} aria-hidden="true" />Clear</span></button>}
            </>}>
            {/* One wrapper so this is Pane's only flush child — Pane's own content gap would otherwise land between every row. */}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={HEAD}>
                    <span style={{ width: 34 }} /><span style={{ width: 80 }}>Time</span><span style={{ width: 140 }}>User</span><span style={{ flex: 1 }}>Message</span><span>Action</span>
                </div>
                {history.map((msg) => (
                    <div key={msg.id} className="wp-msg-row" style={{ alignItems: 'center', minHeight: 52, padding: '6px 16px', minWidth: 0 }}>
                        <Avatar photoURL={msg.avatarUrl} username={msg.username} size={34} />
                        <span style={{ width: 80, flex: 'none', fontFamily: MONO, fontSize: 12, color: t.faint, fontVariantNumeric: 'tabular-nums' }}>{formatTimestamp(msg.timestamp)}</span>
                        <span style={{ width: 140, flex: 'none', fontSize: 15, fontWeight: 700, color: msg.color || t.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{msg.username}</span>
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, fontSize: 15, color: t.text, overflow: 'hidden' }}>
                            {msg.fragments?.map((frag, i) => (
                                frag.type === 'text' ? <span key={i}>{frag.content}</span> :
                                    <span key={i} style={{ height: '1.2em', width: '1.2em', position: 'relative', display: 'inline-block', verticalAlign: 'middle' }}>
                                        <Image src={frag.url} alt={frag.name} fill unoptimized />
                                    </span>
                            ))}
                        </span>
                        <div style={{ display: 'flex', gap: 6, flex: 'none' }}>
                            {canModerate && <button type="button" className="wp-mini" onClick={() => resendToScreen(msg, true)} title="Show permanently (∞)"><span>Send ∞</span></button>}
                            <button type="button" className="wp-mini go" onClick={() => resendToScreen(msg)}><span>{userRole === 'viewer' ? 'Suggest' : 'Re-send'}</span></button>
                        </div>
                    </div>
                ))}
            </div>
        </Pane>
    );
}
