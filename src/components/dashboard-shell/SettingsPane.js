'use client';

import { useAuth } from '@/context/AuthContext';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSettingsData, SOUNDS } from '@/hooks/useSettingsData';
import { Settings as SettingsIcon, Save, Send, XCircle, Sparkles, Move } from 'lucide-react';
import Pane from './Pane';
import Field from './Field';
import ToolBtn from './ToolBtn';
import SectionTabs from './SectionTabs';
import ResizableBox from './ResizableBox';
import ResizableWidth from './ResizableWidth';
import DeleteAccountModal from './DeleteAccountModal';
import { bevel, L } from './treatments';
import Select from '@/components/ui/Select';
import RangeSlider from '@/components/ui/RangeSlider';
import ToggleSwitch from '@/components/ui/ToggleSwitch';
import StyleTile from '@/components/ui/StyleTile';
import MessageBubble from '@/components/overlay/MessageBubble';

const FONTS = ['Inter', 'Roboto', 'Poppins', 'Montserrat', 'Oswald', 'Ubuntu', 'Raleway', 'Playfair Display', 'Bangers', 'Pacifico', 'Monoton', 'Press Start 2P'];
const STYLES = [['classic', 'Classic'], ['glass', 'Glass'], ['neon', 'Neon'], ['minimal', 'Minimal'], ['bold', 'Bold'], ['cyberpunk', 'Cyber'], ['comic', 'Comic'], ['retro', 'Retro'], ['future', 'Future']];

// MessageBubble is position:absolute (built for the full-screen overlay) so it
// never contributes to a parent's layout size on its own, and measuring the
// visible (already-scaled) copy back out proved unreliable in practice. So this
// renders a second, invisible copy at true scale purely to measure — position:fixed
// takes it out of any clipped/overflow ancestor, and it's never transformed itself,
// so offsetWidth/offsetHeight always reflect its real, natural footprint.
function ScaledBubblePreview({ message, settings, boxWidth, boxHeight }) {
    const measureRef = useRef(null);
    const [natural, setNatural] = useState({ width: 0, height: 0 });

    useEffect(() => {
        // MessageBubble is itself position:absolute, so this wrapper never sizes
        // to it — observe the bubble's own root node (the wrapper's only child)
        // instead. A real ResizeObserver subscription (rather than measuring and
        // setState-ing straight in an effect body) also re-fires on its own
        // whenever that node's size changes for any reason.
        const el = measureRef.current?.firstElementChild;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(() => {
            setNatural({ width: el.offsetWidth, height: el.offsetHeight });
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [message, settings]);

    // Purely derived from state already being tracked — no effect needed.
    const scale = useMemo(() => {
        if (!natural.width || !natural.height || !boxWidth || !boxHeight) return 1;
        return Math.min(1, boxWidth / natural.width, boxHeight / natural.height);
    }, [natural, boxWidth, boxHeight]);

    const bubbleSettings = { ...settings, posX: 0, posY: 0 };
    return (
        <>
            {/* MessageBubble's inner divs use Tailwind's transition-all duration-500,
                so a settings change (e.g. font size) animates smoothly instead of
                snapping — this hidden copy exists purely to measure, so it needs the
                FINAL size immediately; the override below forces it to skip that
                transition, or every measurement would read a mid-animation size. */}
            <div className="sc-measure-instant" style={{ position: 'fixed', left: -9999, top: -9999, visibility: 'hidden', pointerEvents: 'none' }}>
                <div ref={measureRef} style={{ position: 'relative' }}>
                    <MessageBubble message={message} settings={bubbleSettings} />
                </div>
            </div>
            <style>{`.sc-measure-instant, .sc-measure-instant * { transition: none !important; animation: none !important; }`}</style>
            <div style={{ position: 'absolute', left: 0, top: 0, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                <MessageBubble message={message} settings={bubbleSettings} />
            </div>
        </>
    );
}

function DangerZone({ t, onDelete }) {
    return (
        <div style={{ border: '1px solid rgba(255,107,107,.5)', borderRadius: 12, background: 'rgba(255,107,107,.08)', padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
                <b style={{ color: t.danger, fontSize: 16 }}>Danger Zone</b>
                <div style={{ fontSize: 14, color: t.dim }}>Permanently delete your account and all associated data.</div>
            </div>
            <button type="button" className="wp-btn wp-btn-danger wp-btn-sm" onClick={onDelete}>Delete My Account</button>
        </div>
    );
}

export default function SettingsPane({ t, d, targetUid, isModeratorMode, isMasterAdmin, userRole, preview = false, activeSection = 'overlay', onSection }) {
    const { user, userData } = useAuth();
    const {
        effectiveUid, settings, updateSetting, updateAppearanceSetting,
        saving, activeMessage,
        handleSave, sendTestOverlay, hideOverlay,
    } = useSettingsData({ targetUid, isModeratorMode });
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    const previewMessage = { id: 'preview', username: userData?.display_name || user?.user_metadata?.name || 'PreviewUser', color: 'var(--primary-500)', avatarUrl: userData?.photo_url || user?.user_metadata?.avatar_url, fragments: [{ type: 'text', content: 'Settings looks good!' }] };
    const canHide = activeMessage && (user?.id === effectiveUid || isModeratorMode);

    const previewBoxRef = useRef(null);
    const [previewBoxSize, setPreviewBoxSize] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const el = previewBoxRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        // The absolutely-positioned bubble's containing block is this element's
        // padding box, not its content box — offsetWidth/offsetHeight (border
        // box; there's no border here) cover that, unlike entry.contentRect,
        // which excludes padding. They also stay in logical CSS pixels
        // regardless of the page's zoom level, unlike getBoundingClientRect
        // (which reports the zoomed/rendered size) — that mismatch against the
        // natural-size measurement above, which also uses offsetWidth/Height,
        // was letting the bubble overflow this box whenever the page was zoomed.
        const ro = new ResizeObserver(() => {
            setPreviewBoxSize({ width: el.offsetWidth, height: el.offsetHeight });
        });
        ro.observe(el);
        return () => ro.disconnect();
        // The preview box only exists in the broadcaster view's Overlay section; re-run when the view or section
        // switches (e.g. leaving a role preview) so the box is measured and observed once it is there.
    }, [userRole, activeSection]);

    // Every signed-in role gets Settings > Account (so anyone can delete their own account); only a broadcaster (or
    // the master admin) has the overlay and sound sections, because those are the channel owner's settings.
    // The master admin can't delete their account, except in a "Preview as" (preview), where the dialog is inert.
    if (userRole && userRole !== 'broadcaster') {
        return (
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: d.gutter }}>
                <Pane t={t} d={d} icon={<SettingsIcon size={18} strokeWidth={1.8} />} title="Settings · Account">
                    <DangerZone t={t} onDelete={() => setShowDeleteModal(true)} />
                    <p className="wp-hint" style={{ margin: 0 }}>This deletes your own WidgetPunk account, not the channel you are visiting.</p>
                </Pane>
                <DeleteAccountModal t={t} open={showDeleteModal} preview={preview} onClose={() => setShowDeleteModal(false)} />
            </div>
        );
    }

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: d.gutter }}>
            <Pane t={t} d={d} icon={<SettingsIcon size={13} />} title="Overlay Customization"
                actions={<>
                    {activeSection === 'overlay' && canHide && <ToolBtn t={t} icon={<XCircle size={12} />} onClick={hideOverlay}>Hide</ToolBtn>}
                    {activeSection === 'overlay' && <ToolBtn t={t} icon={<Send size={12} />} onClick={() => sendTestOverlay(false)}>Test</ToolBtn>}
                    {activeSection === 'overlay' && <ToolBtn t={t} icon={<Send size={12} />} onClick={() => sendTestOverlay(true)}>Send ∞</ToolBtn>}
                    {activeSection !== 'account' && <ToolBtn t={t} icon={<Save size={12} />} primary onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</ToolBtn>}
                </>}>
                <SectionTabs active={activeSection} onChange={onSection || (() => { })} />

                {activeSection === 'account' && <>
                {/* Not for the master admin (see DeleteAccountModal/route - that account can't self-delete without stranding the app). */}
                {!isMasterAdmin ? (
                    <DangerZone t={t} onDelete={() => setShowDeleteModal(true)} />
                ) : (
                    <p className="wp-hint" style={{ margin: 0 }}>The master admin account cannot be deleted.</p>
                )}
                </>}

                {activeSection === 'overlay' && <>
                <Field t={t} label="Bubble style">
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 6 }}>
                        {STYLES.map(([id, label]) => <StyleTile key={id} t={t} id={id} label={label} selected={settings.bubbleStyle === id} onClick={() => updateSetting('bubbleStyle', id)} />)}
                    </div>
                </Field>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: d.gap }}>
                    <Field t={t} label="Font family"><Select t={t} value={settings.fontFamily} options={FONTS} onChange={v => updateSetting('fontFamily', v)} /></Field>
                    <Field t={t} label="Text colour">
                        <div style={{ display: 'flex', gap: 6 }}>
                            <input type="color" value={settings.textColor} onChange={e => updateSetting('textColor', e.target.value)} style={{ width: 32, height: 32, border: `1px solid ${t.hair}`, background: t.inset, cursor: 'pointer', padding: 0 }} />
                            <div style={{ flex: 1, display: 'flex', alignItems: 'center', padding: '0 10px', fontFamily: 'var(--font-mono)', fontSize: 11.5, textTransform: 'uppercase', color: t.dim, background: t.inset, border: `1px solid ${t.hair}` }}>{settings.textColor}</div>
                        </div>
                    </Field>
                    <ToggleSwitch t={t} checked={settings.showAvatar} onChange={v => updateSetting('showAvatar', v)} label="Enable Profile Pictures" description="Show the sender's avatar" />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: d.gap }}>
                    <RangeSlider t={t} label="Display Duration" value={settings.displayDuration} min={3} max={60} unit="s" onChange={v => updateSetting('displayDuration', v)} hint="How long the message stays on screen (in seconds)." />
                    <RangeSlider t={t} label="Message Text Size" value={settings.fontSize} min={12} max={80} unit="px" onChange={v => updateSetting('fontSize', v)} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: d.gap }}>
                    <RangeSlider t={t} label="Username Size" value={settings.nameSize} min={8} max={40} unit="px" onChange={v => updateSetting('nameSize', v)} />
                    {settings.showAvatar && <RangeSlider t={t} label="Avatar Diameter" value={settings.avatarSize} min={20} max={120} unit="px" onChange={v => updateSetting('avatarSize', v)} hint="Tip: Setting this close to text size creates a modern inline look." />}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: d.gap }}>
                    <RangeSlider t={t} label="Horizontal (X)" value={settings.posX} unit="%" valueTone="accent" onChange={v => updateSetting('posX', v)} />
                    <RangeSlider t={t} label="Vertical (Y)" value={settings.posY} unit="%" valueTone="accent" onChange={v => updateSetting('posY', v)} />
                </div>
                </>}

                {activeSection === 'sound' && <>
                <ToggleSwitch t={t} checked={settings.soundEnabled} onChange={v => updateSetting('soundEnabled', v)} label="Enable Sound" description="Play a sound when a message appears." />
                {settings.soundEnabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: d.gap }}>
                        <Field t={t} label="Sound Type">
                            <Select t={t} value={settings.soundType || 'pop'} options={Object.keys(SOUNDS)} onChange={(v) => {
                                updateSetting('soundType', v);
                                const audio = new Audio(SOUNDS[v]);
                                audio.volume = settings.soundVolume ?? 0.5;
                                audio.play().catch(() => { });
                            }} />
                        </Field>
                        <RangeSlider t={t} label="Volume" value={settings.soundVolume ?? 0.5} min={0} max={1} step={0.05} displayValue={Math.round((settings.soundVolume ?? 0.5) * 100)} unit="%" onChange={v => updateSetting('soundVolume', v)}
                            onMouseUp={() => { const audio = new Audio(SOUNDS[settings.soundType || 'pop']); audio.volume = settings.soundVolume ?? 0.5; audio.play().catch(() => { }); }} />
                    </div>
                )}
                <ToggleSwitch t={t} checked={!!settings.karaokeEnabled} onChange={v => updateAppearanceSetting('karaokeEnabled', v)} label="Karaoke mode" description="Shows the Karaoke and KaraFun tabs. While this is off, nothing connects to KaraFun. The KaraFun connection itself is switched on in the KaraFun tab." />
                </>}
            </Pane>

            <ResizableWidth t={t} storageKey="sc-inspector-w" defaultWidth={d.inspector + 40} minWidth={210} maxWidth={520} style={{ display: 'flex', flexDirection: 'column', gap: d.gutter, minHeight: 0, overflowY: 'auto' }}>
                <ResizableBox t={t} storageKey="sc-settings-live-preview-h" defaultHeight={220} minHeight={140} maxHeight={560}
                    style={{ background: t.pane, border: `1px solid ${t.edge}`, ...bevel(t) }}>
                    <div style={{ height: d.toolbar, flex: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px', borderBottom: `1px solid ${t.hair}`, background: t.inset }}>
                        <span style={{ color: t.accent, display: 'inline-flex' }}><Sparkles size={13} /></span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, letterSpacing: '.15em', color: t.accent }}>{L(t, 'Live preview')}</span>
                        <span style={{ flex: 1 }} />
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, color: t.faint }}>{L(t, 'Drag bottom edge to resize')}</span>
                    </div>
                    <div ref={previewBoxRef} style={{ position: 'relative', flex: 1, minHeight: 0, padding: 16, backgroundColor: t.app, backgroundImage: 'radial-gradient(rgba(255,255,255,.10) 1px,transparent 1px)', backgroundSize: '16px 16px', overflow: 'hidden' }}>
                        <ScaledBubblePreview message={previewMessage} settings={settings} boxWidth={previewBoxSize.width} boxHeight={previewBoxSize.height} />
                    </div>
                </ResizableBox>
                <Pane t={t} d={d} icon={<Move size={13} />} title="Precision Positioning">
                    <div style={{ position: 'relative', aspectRatio: '16/9', backgroundColor: t.app, border: `1px solid ${t.hair}`, backgroundImage: `linear-gradient(${t.hair} 1px,transparent 1px),linear-gradient(90deg,${t.hair} 1px,transparent 1px)`, backgroundSize: '12.5% 16.6%' }}>
                        <div style={{ position: 'absolute', left: settings.posX + '%', top: settings.posY + '%', width: 10, height: 10, marginLeft: -5, marginTop: -5, background: t.accent, boxShadow: t.glow ? '0 0 12px rgba(7,252,3,.8)' : 'none' }} />
                    </div>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: t.faint }}>Drag the sliders under Overlay appearance to move this — they were moved off this panel since they were easy to miss below the preview.</span>
                </Pane>
            </ResizableWidth>

            <DeleteAccountModal t={t} open={showDeleteModal} onClose={() => setShowDeleteModal(false)} />
        </div>
    );
}
