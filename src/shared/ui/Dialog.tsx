import React, { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

type DialogProps = {
  className?: string;
  label: string;
  onDismiss: () => void;
  children: ReactNode;
};

/** Used by the arena, chessboard, and challenges to keep focus inside their dialogs. */
export function Dialog({ className = '', label, onDismiss, children }: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} className={`dialog ${className}`} aria-label={label}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}>
      <div className="dialog-content">{children}</div>
    </dialog>
  );
}
