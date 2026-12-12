'use client';

// The on/off switch of WidgetPunk: two entries ("On", "Off") in a slanted frame with one highlight under the active
// one, the same element as OnOffSwitch in the widgetpunk app (components/on-off-switch.tsx + .wp-seg). Styles: .wp-onoff in widgetpunk.css.
// Optional `t` (treatment object) puts the label/description in the dashboard row layout.
export default function ToggleSwitch({ checked = false, onChange, label, description, ariaLabel, className = '', t }) {
    const set = (next) => { if (next !== checked && onChange) onChange(next); };
    const sw = (
        <div role="group" aria-label={ariaLabel || label} className={`wp-onoff ${className}`} data-on={checked ? 'true' : 'false'}>
            <span aria-hidden="true" className="wp-onoff-mark" />
            <button type="button" aria-pressed={checked} onClick={() => set(true)}><span>On</span></button>
            <button type="button" aria-pressed={!checked} onClick={() => set(false)}><span>Off</span></button>
        </div>
    );

    if (!label) return sw;

    return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '10px 0', borderBottom: '1px solid #232323' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 600, color: t ? t.text : '#f4f4f2' }}>{label}</span>
                {description && <span style={{ fontSize: 13, color: t ? t.dim : '#b0b0aa' }}>{description}</span>}
            </div>
            {sw}
        </div>
    );
}
