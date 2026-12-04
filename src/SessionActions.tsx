import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

export default function SessionActions({
  title,
  actions,
}: {
  title: string;
  actions: { label: string; name: string; icon: ReactNode; danger?: boolean; run: () => void }[];
}) {
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  function close(focus = false) {
    menu.current?.hidePopover();
    setOpen(false);
    if (focus) trigger.current?.focus({ preventScroll: true });
  }
  function position() {
    const node = menu.current,
      button = trigger.current;
    if (!node || !button) return;
    const anchor = button.getBoundingClientRect(),
      box = node.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.right - box.width, window.innerWidth - box.width - 8));
    const below = anchor.bottom + 5;
    const top =
      below + box.height <= window.innerHeight - 8
        ? below
        : Math.max(8, anchor.top - box.height - 5);
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  }
  function focusItem(item?: HTMLButtonElement) {
    const node = menu.current;
    if (!node || !item) return;
    item.focus({ preventScroll: true });
    const box = node.getBoundingClientRect(),
      selected = item.getBoundingClientRect();
    if (selected.top < box.top) node.scrollTop -= box.top - selected.top;
    else if (selected.bottom > box.bottom) node.scrollTop += selected.bottom - box.bottom;
  }
  function show(last = false) {
    const node = menu.current;
    if (!node) return;
    node.showPopover();
    setOpen(true);
    position();
    const items = node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    focusItem(items[last ? items.length - 1 : 0]);
  }
  useEffect(() => {
    if (!open) return;
    const resize = () => position();
    const scroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) position();
    };
    window.addEventListener('resize', resize);
    document.addEventListener('scroll', scroll, true);
    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('scroll', scroll, true);
    };
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="icon-button chat-actions-trigger"
        aria-label={`Chat actions for ${title}`}
        title="Conversation actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show(event.key === 'ArrowUp');
          }
        }}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={`Actions for ${title}`}
        className="chat-actions-menu"
        onToggle={(event) => setOpen((event.nativeEvent as ToggleEvent).newState === 'open')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close(true);
            return;
          }
          if (event.key === 'Tab') {
            close(false);
            return;
          }
          const items = Array.from(
            menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
          );
          const current = items.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : event.key === 'ArrowDown'
                  ? (current + 1) % items.length
                  : event.key === 'ArrowUp'
                    ? (current - 1 + items.length) % items.length
                    : undefined;
          if (next !== undefined) {
            event.preventDefault();
            focusItem(items[next]);
          }
        }}
      >
        {actions.map((action) => (
          <button
            key={action.name}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-label={action.name}
            className={action.danger ? 'danger' : undefined}
            onClick={() => {
              close(true);
              action.run();
            }}
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
