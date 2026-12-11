'use client';

import Image from 'next/image';
import { Send } from 'lucide-react';
import Avatar from '@/components/ui/Avatar';
import { MONO } from './treatments';
import { formatTimestamp } from '@/lib/utils';

export default function ChatMessageRow({ t, msg, userRole, onShow, onShowPermanent, onQueue }) {
    const canModerate = userRole === 'broadcaster' || userRole === 'mod';
    return (
        <div className="wp-msg-row">
            <Avatar photoURL={msg.avatarUrl} username={msg.username} size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 700, color: msg.color || t.text }}>{msg.username}</span>
                    {msg.isMod && <span className="wp-badge g">Mod</span>}
                    <span style={{ fontFamily: MONO, fontSize: 12, color: t.faint, fontVariantNumeric: 'tabular-nums' }}>{formatTimestamp(msg.timestamp)}</span>
                </div>
                <div style={{ marginTop: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, fontSize: 15, color: t.text, lineHeight: 1.5 }}>
                    {msg.fragments.map((frag, i) => (
                        frag.type === 'text' ? <span key={i}>{frag.content}</span> :
                            <span key={i} style={{ height: '1.3em', width: '1.3em', position: 'relative', display: 'inline-block', verticalAlign: 'middle' }}>
                                <Image src={frag.url} alt={frag.name} fill unoptimized />
                            </span>
                    ))}
                </div>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, flex: 'none', alignItems: 'flex-start' }}>
                {canModerate && (
                    <button type="button" className="wp-mini" onClick={onQueue} title="Show next, once the current message clears"><span>Queue</span></button>
                )}
                {canModerate && (
                    <button type="button" className="wp-mini" onClick={onShowPermanent} title="Show permanently (∞)"><span>∞</span></button>
                )}
                <button type="button" className="wp-mini go" onClick={onShow}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        {userRole === 'viewer' && <Send size={14} strokeWidth={1.8} aria-hidden="true" />}
                        {userRole === 'viewer' ? 'Suggest' : 'Show'}
                    </span>
                </button>
            </div>
        </div>
    );
}
