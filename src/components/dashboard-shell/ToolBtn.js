export default function ToolBtn({ t, icon, children, primary, onClick, disabled = false }) {
    return (
        <button type="button" className={`wp-mini${primary ? ' go' : ''}`} onClick={onClick} disabled={disabled}>
            <span>{icon}{children}</span>
        </button>
    );
}
