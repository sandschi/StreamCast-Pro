'use client';

import { useState } from 'react';
import { Terminal, Key, Check, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useApiSettingsData, REMOTE_ACTIONS } from '@/hooks/useApiSettingsData';
import Pane from './Pane';
import Field from './Field';
import ResizableWidth from './ResizableWidth';
import { MONO } from './treatments';
import TextInput from '@/components/ui/TextInput';

export default function ApiPane({ t, d, targetUid, user, privateConfig, setPrivateConfig, isMasterAdmin, userRole }) {
    const { generatingToken, copyState, error, handleGenerateToken, copyApiCommand, copyTokenOnly } = useApiSettingsData({ targetUid, user, privateConfig, setPrivateConfig, isMasterAdmin, userRole });
    const [reveal, setReveal] = useState(false);
    const icon = <Terminal size={18} strokeWidth={1.8} aria-hidden="true" />;

    if (!privateConfig?.apiToken) {
        return (
            <Pane t={t} d={d} icon={icon} title="Remote Actions · Touch Portal">
                <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: t.dim, padding: 24 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                        <Terminal size={28} strokeWidth={1.8} aria-hidden="true" />
                        <p className="font-display" style={{ fontSize: 24, color: t.text, margin: 0 }}>No API token yet</p>
                        <p style={{ margin: 0, fontSize: 14, maxWidth: 420 }}>Generate one to unlock remote-control URLs for Stream Deck, Touch Portal, or custom scripts.</p>
                        <button type="button" className="wp-btn sp" onClick={handleGenerateToken} disabled={generatingToken}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Key size={16} aria-hidden="true" />{generatingToken ? 'Generating…' : 'Generate API token'}</span>
                        </button>
                        {error && <p role="alert" className="wp-msg wp-msg-error" style={{ margin: 0 }}>{error}</p>}
                    </div>
                </div>
            </Pane>
        );
    }

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: d.gutter }}>
            <Pane t={t} d={d} icon={icon} title="Remote Actions · Touch Portal" flush scroll>
                {REMOTE_ACTIONS.map(group => (
                    <div key={group.group} style={{ flex: 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', height: 32, borderBottom: '1px solid #2c2c2c', borderTop: '1px solid #2c2c2c' }}>
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: group.tone }} />
                            <span style={{ fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#6a6a6a' }}>{group.group}</span>
                        </div>
                        {group.items.map(item => {
                            const copied = copyState === `api-${item.action}`;
                            return (
                                <div key={item.action} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, padding: '6px 16px', borderBottom: '1px solid #232323', minWidth: 0 }}>
                                    <span style={{ color: copied ? t.accent : t.dim, display: 'inline-flex', flex: 'none' }}>{copied ? <Check size={16} strokeWidth={1.8} /> : <RefreshCw size={16} strokeWidth={1.8} />}</span>
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontSize: 15, fontWeight: 600, color: t.text }}>{item.label}</div>
                                        <div style={{ fontFamily: MONO, fontSize: 12, color: t.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>?action={item.action}</div>
                                    </div>
                                    <button type="button" className={`wp-mini${copied ? ' go' : ''}`} onClick={() => copyApiCommand(item.action)}><span>{copied ? 'Copied' : 'Copy'}</span></button>
                                </div>
                            );
                        })}
                    </div>
                ))}
            </Pane>
            <ResizableWidth t={t} storageKey="sc-inspector-w" defaultWidth={d.inspector} minWidth={260} maxWidth={480} style={{ display: 'flex', flexDirection: 'column', gap: d.gutter }}>
                <Pane t={t} d={d} icon={<Key size={18} strokeWidth={1.8} aria-hidden="true" />} title="API Token">
                    <Field t={t} label="Active token">
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <TextInput t={t} mono readOnly value={reveal ? privateConfig.apiToken : '•'.repeat(24)} />
                            </div>
                            <button type="button" className="wp-icon-btn" onClick={() => setReveal(r => !r)} aria-label={reveal ? 'Hide token' : 'Show token'} aria-pressed={reveal}>
                                {reveal ? <EyeOff size={18} strokeWidth={1.8} /> : <Eye size={18} strokeWidth={1.8} />}
                            </button>
                        </div>
                    </Field>
                    <div style={{ display: 'flex', gap: 12 }}>
                        <button type="button" className="wp-btn-ghost wp-btn-sm" onClick={handleGenerateToken} disabled={generatingToken}>{generatingToken ? 'Revoking…' : 'Regenerate'}</button>
                        <button type="button" className="wp-btn wp-btn-sm" onClick={copyTokenOnly}>Copy</button>
                    </div>
                    <span style={{ fontSize: 13, color: t.dim }}>Regenerating invalidates every existing remote URL.</span>
                    {error && <p role="alert" className="wp-msg wp-msg-error" style={{ margin: 0 }}>{error}</p>}
                </Pane>
            </ResizableWidth>
        </div>
    );
}
