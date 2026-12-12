import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon } from '../Icon';

type Tone = 'success' | 'error' | 'info';
/** A second chance after an action: "Annuler" right in the toast. */
export interface ToastAction {
  label: string;
  run: () => void;
}
interface Toast {
  id: number;
  message: string;
  tone: Tone;
  action?: ToastAction;
}

type Show = (message: string, tone?: Tone, action?: ToastAction) => void;
const ToastContext = createContext<Show>(() => {});

/** Confirms an action ("Compte 6061 créé") in a polite live region; errors stay until closed. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback(
    (id: number) => setToasts((all) => all.filter((t) => t.id !== id)),
    [],
  );
  const show = useCallback<Show>((message, tone = 'success', action) => {
    const id = nextId.current++;
    setToasts((all) => [...all.slice(-2), { id, message, tone, action }]);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  useEffect(() => {
    if (toast.tone === 'error') return;
    const timer = setTimeout(onDismiss, 4500);
    return () => clearTimeout(timer);
  }, [toast.tone, onDismiss]);
  return (
    <div className="toast" data-tone={toast.tone}>
      <Icon name={toast.tone === 'error' ? 'alert' : 'check'} size={18} />
      <span>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.action!.run();
            onDismiss();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="icon-button" onClick={onDismiss} aria-label="Fermer">
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

export const useToast = () => useContext(ToastContext);
