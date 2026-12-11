// The single WidgetPunk look of the dashboard. The old four selectable skins (Carbon, Graphite, Slate, Phosphor)
// are gone; `t` is still passed to the panes so they can read the same colour roles, but there is only one value.
// Values come from the WidgetPunk design tokens (src/app/widgetpunk.css), written as literals here because some
// panes render inside portals, outside the `.wp-app` wrapper where the CSS variables are defined.
export const WP = {
    app: '#0c0c0c',
    chrome: '#151515',
    pane: '#151515',
    inset: '#1e1e1e',
    hair: '#2c2c2c',
    edge: '#6a6a6a',
    text: '#f4f4f2',
    dim: '#b0b0aa',
    faint: '#8a8a84',
    accent: '#07fc03',
    spark: '#ff2e93',
    danger: '#ff6b6b',
    warning: '#f5c542',
    bevel: 0,
    glow: 0,
    scan: 0,
    round: 6,
    modern: 1,
};

// Compatibility only: SettingsPane still lists the old looks until it is converted (next block); every id maps to the one look.
export const TREATMENTS = { carbon: WP, graphite: WP, slate: WP, phosphor: WP };

export const MONO = 'var(--font-mono)';

// Kept for the panes that still spread these helpers; with one look they reduce to plain radius / sans labels.
export const bevel = (t) => ({ borderRadius: t.round || 0 });
export const scan = () => ({});
export const lbl = () => ({ fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase' });
export const tiny = () => ({ fontFamily: 'var(--font-sans)', fontSize: 11, fontWeight: 600, letterSpacing: '.06em' });
export const L = (t, str) => str;

export function Dot({ tone, pulse }) {
    return <span style={{ width: 8, height: 8, flex: 'none', borderRadius: '50%', background: tone, boxShadow: `0 0 8px ${tone}`, animation: pulse ? 'sc-blink 1.1s steps(2,end) infinite' : 'none' }} />;
}

export const CONN = {
    connected: { tone: WP.accent, status: 'Twitch connected', short: 'Connected' },
    reconnecting: { tone: WP.warning, status: 'Reconnecting…', short: 'Reconnecting' },
    disconnected: { tone: WP.danger, status: 'Twitch disconnected', short: 'Disconnected' },
};
