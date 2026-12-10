// The message at the bottom of the screen; it reads the interface store and
// hides itself after a while.
import { useEffect } from 'react';
import { toastDuration, useUi } from '../stores/ui';

export function Toast() {
  const current = useUi((s) => s.toast);
  const clear = useUi((s) => s.clearToast);

  useEffect(() => {
    if (!current) return;
    const t = window.setTimeout(clear, toastDuration(current));
    return () => window.clearTimeout(t);
  }, [current, clear]);

  if (!current) return null;
  const { message, action } = current;
  return (
    <div className={action ? 'toast with-action' : 'toast'} role="status">
      <span>{message}</span>
      {action && (
        <button
          onClick={() => {
            action.run();
            clear();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
