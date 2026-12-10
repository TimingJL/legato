// A short message at the bottom of the page, sometimes with one button.
import { useEffect } from 'react';
import { dismissToast, useUi } from '../app/uiStore';

export function Toast() {
  const message = useUi((s) => s.message);
  const action = useUi((s) => s.action);
  useEffect(() => {
    if (!message) return;
    const least = action?.for === message ? 7000 : 2500;
    const t = window.setTimeout(() => dismissToast(), Math.max(least, message.length * 120));
    return () => window.clearTimeout(t);
  }, [message, action]);
  if (!message) return null;
  const button = action?.for === message ? action : null;
  return (
    <div className={button ? 'toast with-action' : 'toast'} role="status">
      <span>{message}</span>
      {button && (
        <button
          onClick={() => {
            button.run();
            dismissToast();
          }}
        >
          {button.label}
        </button>
      )}
    </div>
  );
}
