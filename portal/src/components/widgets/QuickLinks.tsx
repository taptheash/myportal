import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Globe, Check, Pencil, GripVertical, Folder, FolderOpen, ChevronDown, ChevronRight, FolderPlus, ChevronsDown, ChevronsUp, Star, MoreHorizontal, ExternalLink, Copy, FolderInput, Trash2, Link2, LayoutGrid, List as ListIcon, Grid3x3 } from 'lucide-react';
import { recordLinkClick, getFrequentLinks } from '../../lib/recentLinks';
import { normalizeUrl } from '../../lib/url';

interface QuickLinksProps {
  id: string;
  config: Record<string, any>;
  onUpdateConfig: (config: Record<string, any>) => void;
  isEditing: boolean;
  // Used only by the hidden links page (see App.tsx). When true: links open
  // through the openpriv:// handoff instead of directly, so the destination
  // launches in a private/incognito window (requires the local protocol
  // handler described in README-private-links.md — falls back to doing
  // nothing if that isn't installed, never falls back to a normal open,
  // since that would defeat the point). Clicks also skip recordLinkClick so
  // these links never show up in Home's Recent list.
  privateMode?: boolean;
  // 'grid' (desktop redesign): a card grid with an All / Frequent / Folders
  // sidebar. Falls back to the original list when config.view === 'list'.
  layout?: 'list' | 'grid';
}

interface LinkItem {
  type: 'link';
  id: string;
  label: string;
  url: string;
  favorite?: boolean;
}

interface FolderItem {
  type: 'folder';
  id: string;
  label: string;
  links: LinkItem[];
  expanded: boolean;
  color?: FolderColor; // undefined = amber, the original folder color
}

// Folder color choices. Every class is written out in full so Tailwind
// keeps it in the build.
type FolderColor = 'amber' | 'indigo' | 'emerald' | 'sky' | 'rose' | 'violet' | 'zinc';
const FOLDER_COLORS: Record<FolderColor, { chip: string; icon: string; swatch: string }> = {
  amber:   { chip: 'bg-amber-50 dark:bg-amber-950/40',     icon: 'text-amber-500 dark:text-amber-400',     swatch: 'bg-amber-400' },
  indigo:  { chip: 'bg-indigo-50 dark:bg-indigo-950/40',   icon: 'text-indigo-500 dark:text-indigo-400',   swatch: 'bg-indigo-500' },
  emerald: { chip: 'bg-emerald-50 dark:bg-emerald-950/40', icon: 'text-emerald-500 dark:text-emerald-400', swatch: 'bg-emerald-500' },
  sky:     { chip: 'bg-sky-50 dark:bg-sky-950/40',         icon: 'text-sky-500 dark:text-sky-400',         swatch: 'bg-sky-400' },
  rose:    { chip: 'bg-rose-50 dark:bg-rose-950/40',       icon: 'text-rose-500 dark:text-rose-400',       swatch: 'bg-rose-500' },
  violet:  { chip: 'bg-violet-50 dark:bg-violet-950/40',   icon: 'text-violet-500 dark:text-violet-400',   swatch: 'bg-violet-500' },
  zinc:    { chip: 'bg-zinc-100 dark:bg-zinc-800',         icon: 'text-zinc-500 dark:text-zinc-400',       swatch: 'bg-zinc-400' },
};
const folderColor = (f: FolderItem) => FOLDER_COLORS[f.color && f.color in FOLDER_COLORS ? f.color : 'amber'];

// What the ⋯ / right-click menu is open on, and where to draw it.
type MenuState =
  // x/y: where the menu's top-left wants to go. flipY: where its BOTTOM edge
  // goes instead if it has to open upward (top of the ⋮ button, or the
  // pointer for a right-click).
  | { kind: 'link'; x: number; y: number; flipY?: number; link: LinkItem; containerId: string }
  | { kind: 'folder'; x: number; y: number; flipY?: number; folder: FolderItem }
  | null;

type Entry = LinkItem | FolderItem;

const MENU_WIDTH = 224;

const DEFAULT_ENTRIES: Entry[] = [
  { type: 'link', id: '1', label: 'GitHub', url: 'https://github.com' },
  { type: 'link', id: '2', label: 'Gmail', url: 'https://mail.google.com' },
  { type: 'link', id: '3', label: 'Google Calendar', url: 'https://calendar.google.com' },
  { type: 'link', id: '4', label: 'YouTube', url: 'https://youtube.com' },
  { type: 'link', id: '5', label: 'Google', url: 'https://google.com' },
];

// Backward-compatible with links saved before folders existed — those
// entries have no `type` field at all, just {id, label, url}. Treat any
// entry without type: 'folder' as a plain link.
export function normalizeEntries(raw: any[] | undefined): Entry[] {
  if (!raw) return DEFAULT_ENTRIES;
  return raw.map((e): Entry => {
    if (e && e.type === 'folder') {
      return {
        type: 'folder',
        id: e.id,
        label: e.label,
        expanded: e.expanded !== false,
        color: e.color,
        links: (e.links || []).map((l: any) => ({ type: 'link', id: l.id, label: l.label, url: l.url, favorite: !!l.favorite })),
      };
    }
    return { type: 'link', id: e.id, label: e.label, url: e.url, favorite: !!e.favorite };
  });
}

// Flattens both root-level links and links tucked inside folders into one
// list, tagged with which favorites are currently starred. Exported so Home
// (and eventually the Command Palette) can read favorites/all-links without
// duplicating QuickLinks' storage format or its folder-traversal logic.
export function flattenLinks(entries: Entry[]): LinkItem[] {
  const out: LinkItem[] = [];
  for (const e of entries) {
    if (e.type === 'link') out.push(e);
    else out.push(...e.links);
  }
  return out;
}

export function getFavoriteLinks(config: Record<string, any>): LinkItem[] {
  const entries = normalizeEntries(config?.links);
  return flattenLinks(entries).filter((l) => l.favorite);
}

function getHostname(url: string): string {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function getFaviconUrl(url: string): string {
  try {
    const domain = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
  } catch {
    return '';
  }
}

function SiteIcon({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const faviconUrl = getFaviconUrl(url);
  if (!faviconUrl || failed) {
    return <Globe size={18} className="text-indigo-500 dark:text-indigo-400 flex-shrink-0" />;
  }
  return (
    <img
      src={faviconUrl}
      alt={label}
      width={18}
      height={18}
      className="flex-shrink-0 rounded-[3px]"
      onError={() => setFailed(true)}
    />
  );
}

// Removes one entry from its source container (root, or a folder's links)
// and inserts it at a destination — either a specific position in a
// container, or appended into a folder. `dest.index` follows the same
// pre-removal gap-position convention as the drag-over handlers compute,
// so from===0,to===2 means "the gap that was between index 1 and 2."
function commitMove(
  entries: Entry[],
  source: { containerId: string; index: number },
  dest: { containerId: string; index: number } | { intoFolderId: string }
): Entry[] {
  let next: Entry[] = entries.map((e) => (e.type === 'folder' ? { ...e, links: [...e.links] } : { ...e }));

  let removed: Entry | null = null;
  if (source.containerId === 'root') {
    removed = next[source.index] ?? null;
    if (removed) next = next.filter((_, i) => i !== source.index);
  } else {
    const folder = next.find((e): e is FolderItem => e.type === 'folder' && e.id === source.containerId);
    if (folder) {
      removed = folder.links[source.index] ?? null;
      if (removed) folder.links = folder.links.filter((_, i) => i !== source.index);
    }
  }
  if (!removed) return entries;

  if ('intoFolderId' in dest) {
    if (removed.type !== 'link') return entries; // folders can't nest inside folders
    const folder = next.find((e): e is FolderItem => e.type === 'folder' && e.id === dest.intoFolderId);
    if (folder) folder.links = [...folder.links, removed];
    return next;
  }

  if (dest.containerId === 'root') {
    let insertAt = dest.index;
    if (source.containerId === 'root' && source.index < dest.index) insertAt -= 1;
    next = [...next.slice(0, insertAt), removed, ...next.slice(insertAt)];
  } else if (removed.type === 'link') {
    const folder = next.find((e): e is FolderItem => e.type === 'folder' && e.id === dest.containerId);
    if (folder) {
      let insertAt = dest.index;
      if (source.containerId === dest.containerId && source.index < dest.index) insertAt -= 1;
      folder.links = [...folder.links.slice(0, insertAt), removed, ...folder.links.slice(insertAt)];
    }
  }

  return next;
}

export default function QuickLinks({ config, onUpdateConfig, privateMode, layout = 'list' }: QuickLinksProps) {
  const [entries, setEntries] = useState<Entry[]>(() => normalizeEntries(config.links));
  const [showInlineAdd, setShowInlineAdd] = useState(config.showAdd || false);
  const [showAddFolder, setShowAddFolder] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Drag state. `source`/`insertTarget` carry a containerId ('root' or a
  // folder's id) alongside an index, so the same logic covers reordering
  // at the top level, reordering within a folder, and moving between them.
  // `dropFolderId` is separate: it's the "drop ONTO this folder to file
  // into it" signal, distinct from "insert as a sibling near this folder."
  const [dragSource, setDragSource] = useState<{ containerId: string; index: number } | null>(null);
  const [insertTarget, setInsertTarget] = useState<{ containerId: string; index: number } | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);

  // Grid view only: which folder is open (null = all links), and a counter
  // bumped on every link open so the Frequent list re-reads its counts.
  const [folderView, setFolderView] = useState<string | null>(null);
  const [, setClickTick] = useState(0);

  useEffect(() => {
    if (config.showAdd) setShowInlineAdd(true);
  }, [config.showAdd]);

  const [menu, setMenu] = useState<MenuState>(null);
  const [toast, setToast] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const showGrid = layout === 'grid' && !privateMode && config.view !== 'list';
  const setView = (view: 'grid' | 'list') => onUpdateConfig({ ...config, links: entries, view });

  // Close the menu on outside click, Escape, scroll or resize.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    const close = () => setMenu(null);
    // Scrolling the page closes the menu (it would drift away from its
    // card), but scrolling INSIDE the menu — it scrolls when the screen is
    // too short for it — must not.
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 1600);
  };

  // Opens at the pointer for a right-click, or right under the ⋮ button with
  // its right edge lined up with the button's (so it hangs below the card
  // you clicked, not off to the side of it).
  const openMenuAt = (e: React.MouseEvent, next: NonNullable<MenuState>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const fromButton = e.type === 'click';
    setMenu({
      ...next,
      x: fromButton ? rect.right - MENU_WIDTH : e.clientX,
      y: fromButton ? rect.bottom + 4 : e.clientY,
      flipY: fromButton ? rect.top - 4 : e.clientY,
    } as MenuState);
  };

  const save = (updated: Entry[]) => {
    setEntries(updated);
    onUpdateConfig({ ...config, links: updated });
  };

  const handleAddLink = () => {
    if (!newLabel.trim() || !newUrl.trim()) {
      setError('Both fields are required');
      return;
    }
    const link: LinkItem = {
      type: 'link',
      id: Date.now().toString(),
      label: newLabel.trim(),
      url: normalizeUrl(newUrl),
    };
    // In the grid, a link added while a folder is open goes into that folder.
    const intoFolder = showGrid && folderView && entries.some((e) => e.type === 'folder' && e.id === folderView) ? folderView : null;
    const updated: Entry[] = intoFolder
      ? entries.map((e) => (e.type === 'folder' && e.id === intoFolder ? { ...e, links: [...e.links, link] } : e))
      : [...entries, link];
    setEntries(updated);
    setNewLabel('');
    setNewUrl('');
    setShowInlineAdd(false);
    setError(null);
    onUpdateConfig({ ...config, links: updated, showAdd: false });
  };

  const handleAddFolder = () => {
    if (!newFolderName.trim()) return;
    const folder: FolderItem = {
      type: 'folder',
      id: `f${Date.now()}`,
      label: newFolderName.trim(),
      links: [],
      expanded: true,
    };
    save([...entries, folder]);
    setNewFolderName('');
    setShowAddFolder(false);
  };

  const toggleFolder = (folderId: string) => {
    save(entries.map((e) => (e.type === 'folder' && e.id === folderId ? { ...e, expanded: !e.expanded } : e)));
  };

  // One bulk toggle instead of two separate buttons — the per-folder
  // chevron still opens/closes one at a time, this is for setting every
  // folder to the same state in a single click. "Any expanded" decides
  // which direction the button goes next: if at least one folder is open,
  // the button reads/acts as Collapse All; only once they're ALL closed
  // does it flip to Expand All.
  const folders = entries.filter((e): e is FolderItem => e.type === 'folder');
  const anyExpanded = folders.some((f) => f.expanded);

  const toggleAllFolders = () => {
    save(entries.map((e) => (e.type === 'folder' ? { ...e, expanded: !anyExpanded } : e)));
  };

  // Deleting a folder un-files its links back to the root list rather than
  // deleting them — losing saved links just because the organizing folder
  // went away isn't a reasonable default.
  const deleteFolder = (folderId: string) => {
    const folder = entries.find((e): e is FolderItem => e.type === 'folder' && e.id === folderId);
    const rest = entries.filter((e) => !(e.type === 'folder' && e.id === folderId));
    save(folder ? [...rest, ...folder.links] : rest);
  };

  const startRenameFolder = (folder: FolderItem) => {
    setRenamingFolderId(folder.id);
    setRenameValue(folder.label);
  };

  const saveFolderRename = () => {
    if (!renameValue.trim() || !renamingFolderId) return;
    save(entries.map((e) => (e.type === 'folder' && e.id === renamingFolderId ? { ...e, label: renameValue.trim() } : e)));
    setRenamingFolderId(null);
    setRenameValue('');
  };

  const toggleFavorite = (containerId: string, id: string) => {
    if (containerId === 'root') {
      save(entries.map((e) => (e.type === 'link' && e.id === id ? { ...e, favorite: !e.favorite } : e)));
    } else {
      save(entries.map((e) =>
        e.type === 'folder' && e.id === containerId
          ? { ...e, links: e.links.map((l) => (l.id === id ? { ...l, favorite: !l.favorite } : l)) }
          : e
      ));
    }
  };

  const removeLink = (containerId: string, id: string) => {
    if (containerId === 'root') {
      save(entries.filter((e) => !(e.type === 'link' && e.id === id)));
    } else {
      save(entries.map((e) =>
        e.type === 'folder' && e.id === containerId ? { ...e, links: e.links.filter((l) => l.id !== id) } : e
      ));
    }
  };

  const openLink = (link: LinkItem) => {
    if (privateMode) {
      window.location.href = `openpriv://${encodeURIComponent(link.url)}`;
      return;
    }
    recordLinkClick({ id: link.id, label: link.label, url: link.url });
    window.open(link.url, '_blank', 'noopener,noreferrer');
  };

  // Inserts a copy right below the original, in the same folder.
  const duplicateLink = (containerId: string, link: LinkItem) => {
    const copy: LinkItem = { ...link, id: `${Date.now()}`, label: `${link.label} (copy)`, favorite: false };
    const insertAfter = (list: LinkItem[]) => {
      const i = list.findIndex((l) => l.id === link.id);
      return [...list.slice(0, i + 1), copy, ...list.slice(i + 1)];
    };
    if (containerId === 'root') {
      const i = entries.findIndex((e) => e.id === link.id);
      save([...entries.slice(0, i + 1), copy, ...entries.slice(i + 1)]);
    } else {
      save(entries.map((e) => (e.type === 'folder' && e.id === containerId ? { ...e, links: insertAfter(e.links) } : e)));
    }
  };

  // Moves a link into a folder (appended at the end) or out to the top level.
  const moveLinkTo = (containerId: string, link: LinkItem, target: string) => {
    const index = containerId === 'root'
      ? entries.findIndex((e) => e.id === link.id)
      : (entries.find((e): e is FolderItem => e.type === 'folder' && e.id === containerId)?.links.findIndex((l) => l.id === link.id) ?? -1);
    if (index < 0) return;
    const source = { containerId, index };
    save(target === 'root'
      ? commitMove(entries, source, { containerId: 'root', index: entries.length })
      : commitMove(entries, source, { intoFolderId: target }));
    const name = target === 'root' ? 'top level' : folders.find((f) => f.id === target)?.label;
    flash(`Moved to ${name}`);
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      flash('URL copied');
    } catch {
      flash("Couldn't copy — the browser blocked clipboard access");
    }
  };

  const setFolderColor = (folderId: string, color: FolderColor) => {
    save(entries.map((e) => (e.type === 'folder' && e.id === folderId ? { ...e, color: color === 'amber' ? undefined : color } : e)));
  };

  const startEdit = (link: LinkItem) => {
    setEditingId(link.id);
    setEditLabel(link.label);
    setEditUrl(link.url);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditLabel('');
    setEditUrl('');
  };

  const saveEdit = (containerId: string) => {
    if (!editLabel.trim() || !editUrl.trim() || !editingId) return;
    const applyEdit = (l: LinkItem): LinkItem =>
      l.id === editingId
        ? { ...l, label: editLabel.trim(), url: normalizeUrl(editUrl) }
        : l;
    if (containerId === 'root') {
      save(entries.map((e) => (e.type === 'link' ? applyEdit(e) : e)));
    } else {
      save(entries.map((e) => (e.type === 'folder' && e.id === containerId ? { ...e, links: e.links.map(applyEdit) } : e)));
    }
    cancelEdit();
  };

  const commit = () => {
    if (dragSource && dropFolderId) {
      save(commitMove(entries, dragSource, { intoFolderId: dropFolderId }));
    } else if (dragSource && insertTarget) {
      save(commitMove(entries, dragSource, insertTarget));
    }
    setDragSource(null);
    setInsertTarget(null);
    setDropFolderId(null);
  };

  const handleDragStart = (containerId: string, index: number) => (e: React.DragEvent) => {
    setDragSource({ containerId, index });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'drag');
  };

  const handleDragEnd = () => {
    setDragSource(null);
    setInsertTarget(null);
    setDropFolderId(null);
  };

  // Plain links only get top/bottom halves — insert before or after.
  const handleLinkDragOver = (containerId: string, index: number) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragSource) return;
    setDropFolderId(null);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const overTop = e.clientY < rect.top + rect.height / 2;
    const target = overTop ? index : index + 1;
    const isNoOp = dragSource.containerId === containerId && (target === dragSource.index || target === dragSource.index + 1);
    setInsertTarget(isNoOp ? null : { containerId, index: target });
  };

  // Folders get three zones: top edge / bottom edge insert as a sibling,
  // middle band highlights the folder itself as a "drop into" target.
  const handleFolderDragOver = (folderId: string, rootIndex: number) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragSource) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const band = relY / rect.height;

    if (band < 0.25) {
      setDropFolderId(null);
      const isNoOp = dragSource.containerId === 'root' && (rootIndex === dragSource.index || rootIndex === dragSource.index + 1);
      setInsertTarget(isNoOp ? null : { containerId: 'root', index: rootIndex });
    } else if (band > 0.75) {
      setDropFolderId(null);
      const target = rootIndex + 1;
      const isNoOp = dragSource.containerId === 'root' && (target === dragSource.index || target === dragSource.index + 1);
      setInsertTarget(isNoOp ? null : { containerId: 'root', index: target });
    } else {
      setInsertTarget(null);
      // Can't drop a folder into a folder, and dropping into its own folder is a no-op.
      const draggedEntry = dragSource.containerId === 'root' ? entries[dragSource.index] : null;
      if (draggedEntry?.type === 'folder' || dragSource.containerId === folderId) {
        setDropFolderId(null);
      } else {
        setDropFolderId(folderId);
      }
    }
  };

  const handleKeyDown = (containerId: string, index: number, length: number) => (e: React.KeyboardEvent) => {
    if (!e.altKey) return;
    if (e.key === 'ArrowUp' && index > 0) {
      e.preventDefault();
      save(commitMove(entries, { containerId, index }, { containerId, index: index - 1 }));
    } else if (e.key === 'ArrowDown' && index < length - 1) {
      e.preventDefault();
      save(commitMove(entries, { containerId, index }, { containerId, index: index + 2 }));
    }
  };

  // The reusable Link Card — this is the ONLY place a link's visual design
  // is defined. Every link renders through this function regardless of
  // whether it existed before the redesign, was just created via "+ Add
  // link", or was just dragged into/out of a folder — there is no separate
  // "new link" style. Kept as a single stacked row (not a multi-column
  // grid) so the existing top/bottom-half drag-over math in
  // handleLinkDragOver — which reads the row's own rect — keeps working
  // exactly as before; the card look comes from spacing/typography/elevation
  // on that one row, not from a layout change.
  const renderLinkRow = (link: LinkItem, containerId: string, index: number, listLength: number) => (
    <div
      key={link.id}
      onDragOver={handleLinkDragOver(containerId, index)}
      className={`flex items-center gap-0.5 group/link ${dragSource?.containerId === containerId && dragSource.index === index ? 'opacity-40' : ''}`}
    >
      <button
        draggable
        onDragStart={handleDragStart(containerId, index)}
        onDragEnd={handleDragEnd}
        onKeyDown={handleKeyDown(containerId, index, listLength)}
        title="Drag to reorder or move into a folder, or focus and use Alt+Up/Down"
        className="p-1 flex-shrink-0 self-stretch flex items-center text-zinc-300 dark:text-zinc-700 opacity-0 group-hover/link:opacity-100 focus-visible:opacity-100 hover:text-zinc-500 dark:hover:text-zinc-400 cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded transition-opacity duration-150"
      >
        <GripVertical size={14} />
      </button>
      <a
        href={privateMode ? `openpriv://${encodeURIComponent(link.url)}` : link.url}
        target={privateMode ? undefined : '_blank'}
        rel={privateMode ? undefined : 'noopener noreferrer'}
        draggable={false}
        onClick={() => { if (!privateMode) recordLinkClick({ id: link.id, label: link.label, url: link.url }); }}
        onContextMenu={(e) => openMenuAt(e, { kind: 'link', x: 0, y: 0, link, containerId })}
        className="surface-card flex-1 flex items-center gap-2.5 px-3 py-2 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl min-w-0"
      >
        <span className="flex-shrink-0 w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center transition-transform duration-150 group-hover/link:scale-105">
          <SiteIcon url={link.url} label={link.label} />
        </span>
        <span className="flex flex-col min-w-0 leading-tight">
          <span className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100 truncate">{link.label}</span>
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">{getHostname(link.url)}</span>
        </span>
      </a>
      <button
        onClick={() => toggleFavorite(containerId, link.id)}
        className={`p-1.5 flex-shrink-0 rounded-lg transition-all duration-150 ${
          link.favorite
            ? 'text-amber-500 hover:text-amber-600'
            : 'text-zinc-300 dark:text-zinc-700 opacity-0 group-hover/link:opacity-100 focus-visible:opacity-100 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
        }`}
        title={link.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
      >
        <Star size={13} fill={link.favorite ? 'currentColor' : 'none'} />
      </button>
      <div className="flex items-center gap-0.5 flex-shrink-0 opacity-0 group-hover/link:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
        <button onClick={() => startEdit(link)} className="p-1.5 text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="Edit link">
          <Pencil size={13} />
        </button>
        <button onClick={() => removeLink(containerId, link.id)} className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="Delete link">
          <X size={13} />
        </button>
        <button onClick={(e) => openMenuAt(e, { kind: 'link', x: 0, y: 0, link, containerId })} className="p-1.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="More actions (or right-click the link)">
          <MoreHorizontal size={13} />
        </button>
      </div>
    </div>
  );

  const menuItem = (icon: React.ReactNode, label: string, onClick: () => void, danger = false) => (
    <button
      key={label}
      role="menuitem"
      onClick={() => { setMenu(null); onClick(); }}
      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-left text-[13px] transition-colors duration-150 ${
        danger
          ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
          : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  const renderMenu = (m: NonNullable<MenuState>) => {
    // Keep the menu on screen: open downward when there's room, otherwise
    // upward from the button (whichever side has more space), and cap its
    // height to that space with a scrollbar, so every item — Delete
    // included — can always be reached however low on the screen you click.
    const width = MENU_WIDTH;
    const margin = 8;
    const left = Math.max(margin, Math.min(m.x, window.innerWidth - width - margin));
    const spaceBelow = window.innerHeight - m.y - margin;
    const flipY = m.flipY ?? m.y;
    const spaceAbove = flipY - margin;
    const openUp = spaceBelow < 360 && spaceAbove > spaceBelow;
    const placement: React.CSSProperties = openUp
      ? { bottom: window.innerHeight - flipY, maxHeight: spaceAbove }
      : { top: Math.max(margin, m.y), maxHeight: spaceBelow };
    const divider = <div className="my-1 h-px bg-zinc-100 dark:bg-zinc-800" />;
    return (
      <div
        ref={menuRef}
        role="menu"
        style={{ left, width, ...placement }}
        className="fixed z-[100] p-1 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-lg overflow-y-auto overscroll-contain"
      >
        {m.kind === 'link' ? (
          <>
            {menuItem(<ExternalLink size={13} />, privateMode ? 'Open privately' : 'Open in new tab', () => openLink(m.link))}
            {menuItem(<Copy size={13} />, 'Copy URL', () => copyUrl(m.link.url))}
            {menuItem(<Link2 size={13} />, 'Duplicate', () => duplicateLink(m.containerId, m.link))}
            {menuItem(<Pencil size={13} />, 'Edit', () => startEdit(m.link))}
            {(folders.length > 0) && (
              <>
                {divider}
                <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500 flex items-center gap-1.5">
                  <FolderInput size={12} /> Move to
                </div>
                <div className="max-h-40 overflow-y-auto">
                  {m.containerId !== 'root' && menuItem(<span className="w-[13px]" />, 'Top level', () => moveLinkTo(m.containerId, m.link, 'root'))}
                  {folders.filter((f) => f.id !== m.containerId).map((f) =>
                    menuItem(<Folder size={13} className={folderColor(f).icon} />, f.label, () => moveLinkTo(m.containerId, m.link, f.id))
                  )}
                </div>
              </>
            )}
            {divider}
            {menuItem(<Trash2 size={13} />, 'Delete', () => removeLink(m.containerId, m.link.id), true)}
          </>
        ) : (
          <>
            <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Color</div>
            <div className="flex flex-wrap gap-1.5 px-2.5 pb-2">
              {(Object.keys(FOLDER_COLORS) as FolderColor[]).map((c) => {
                const active = (m.folder.color || 'amber') === c;
                return (
                  <button
                    key={c}
                    title={c}
                    aria-label={`Folder color ${c}`}
                    aria-pressed={active}
                    onClick={() => { setFolderColor(m.folder.id, c); setMenu(null); }}
                    className={`w-5 h-5 rounded-full ${FOLDER_COLORS[c].swatch} transition-transform duration-150 hover:scale-110 ${
                      active ? 'ring-2 ring-offset-2 ring-zinc-400 dark:ring-offset-zinc-900' : ''
                    }`}
                  />
                );
              })}
            </div>
            {divider}
            {menuItem(<Pencil size={13} />, 'Rename', () => startRenameFolder(m.folder))}
            {menuItem(<Trash2 size={13} />, 'Delete folder (keeps links)', () => deleteFolder(m.folder.id), true)}
          </>
        )}
      </div>
    );
  };

  const renderEditForm = (containerId: string) => (
    <div className="flex flex-col gap-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
      <input type="text" value={editLabel} onChange={(e) => setEditLabel(e.target.value)} placeholder="Label" autoFocus
        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
      <input type="text" value={editUrl} onChange={(e) => setEditUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveEdit(containerId)} placeholder="URL"
        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
      <div className="flex gap-2">
        <button onClick={() => saveEdit(containerId)} className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><Check size={14} /> Save</button>
        <button onClick={cancelEdit} className="flex-1 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><X size={14} /> Cancel</button>
      </div>
    </div>
  );

  const addForms = (
    <>
      {showInlineAdd && (
        <div className="flex flex-col gap-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
          {error && <p className="text-xs text-red-500">{error}</p>}
          <input type="text" placeholder="Label (e.g. GitHub)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} autoFocus
            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
          <input type="text" placeholder="URL (e.g. github.com)" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleAddLink()}
            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
          <div className="flex gap-2">
            <button onClick={handleAddLink} className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><Check size={14} /> Add</button>
            <button onClick={() => { setShowInlineAdd(false); setNewLabel(''); setNewUrl(''); setError(null); onUpdateConfig({ ...config, showAdd: false }); }}
              className="flex-1 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><X size={14} /> Cancel</button>
          </div>
        </div>
      )}

      {showAddFolder && (
        <div className="flex flex-col gap-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
          <input type="text" placeholder="Folder name" value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleAddFolder()} autoFocus
            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
          <div className="flex gap-2">
            <button onClick={handleAddFolder} className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><Check size={14} /> Create</button>
            <button onClick={() => { setShowAddFolder(false); setNewFolderName(''); }}
              className="flex-1 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><X size={14} /> Cancel</button>
          </div>
        </div>
      )}

    </>
  );

  const renderRenameForm = () => (
              <div className="flex flex-col gap-1.5 p-2.5 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
                <input type="text" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveFolderRename()} autoFocus
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400" />
                <div className="flex gap-2">
                  <button onClick={saveFolderRename} className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><Check size={14} /> Save</button>
                  <button onClick={() => setRenamingFolderId(null)} className="flex-1 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150 flex items-center justify-center gap-1"><X size={14} /> Cancel</button>
                </div>
              </div>
  );

  // ---- Grid view (desktop redesign) ---------------------------------------
  // Same data, same handlers and same ⋯ menu as the list; only the layout
  // differs: a sidebar (All links / Frequent / Folders) beside a card grid.
  const renderGrid = () => {
    const allLinks = flattenLinks(entries);
    const byId = new Map(allLinks.map((l) => [l.id, l]));
    const frequent = getFrequentLinks(40)
      .filter((r) => byId.has(r.id))
      .slice(0, 5)
      .map((r) => ({ link: byId.get(r.id)!, count: r.count || 1 }));
    const openFolder = folderView ? folders.find((f) => f.id === folderView) ?? null : null;
    const containerId = openFolder ? openFolder.id : 'root';
    const items: Entry[] = openFolder ? openFolder.links : entries;
    const dragged: Entry | null = dragSource
      ? dragSource.containerId === 'root'
        ? entries[dragSource.index] ?? null
        : folders.find((f) => f.id === dragSource.containerId)?.links[dragSource.index] ?? null
      : null;

    const noteOpen = (link: LinkItem) => {
      recordLinkClick({ id: link.id, label: link.label, url: link.url });
      setClickTick((n) => n + 1);
    };

    // Cards sit side by side, so "before / after" is the left / right half.
    // A folder card's middle half means "drop into this folder".
    const onCardDragOver = (index: number, entry: Entry) => (e: React.DragEvent) => {
      e.preventDefault();
      if (!dragSource) return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const rel = (e.clientX - rect.left) / rect.width;
      if (entry.type === 'folder' && rel > 0.25 && rel < 0.75) {
        setInsertTarget(null);
        setDropFolderId(dragged?.type === 'link' && dragSource.containerId !== entry.id ? entry.id : null);
        return;
      }
      setDropFolderId(null);
      const target = rel < 0.5 ? index : index + 1;
      const isNoOp = dragSource.containerId === containerId && (target === dragSource.index || target === dragSource.index + 1);
      setInsertTarget(isNoOp ? null : { containerId, index: target });
    };

    const insertBefore = (i: number) => insertTarget?.containerId === containerId && insertTarget.index === i;
    const insertAfterLast = (i: number) => i === items.length - 1 && insertBefore(items.length);

    const sideRow = (opts: {
      key: string; active?: boolean; icon: React.ReactNode; label: string; count?: number;
      onClick: () => void; onDragOver?: (e: React.DragEvent) => void; dropping?: boolean; onContextMenu?: (e: React.MouseEvent) => void;
    }) => (
      <button
        key={opts.key}
        onClick={opts.onClick}
        onDragOver={opts.onDragOver}
        onContextMenu={opts.onContextMenu}
        className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[13px] transition-colors duration-150 ${
          opts.dropping ? 'ring-2 ring-indigo-400 bg-indigo-50 dark:bg-indigo-950/40'
            : opts.active ? 'bg-white/90 dark:bg-zinc-800 shadow-sm text-zinc-900 dark:text-white font-medium'
            : 'text-zinc-700 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-800/60'
        }`}
      >
        <span className="w-4 flex items-center justify-center flex-shrink-0">{opts.icon}</span>
        <span className="flex-1 truncate">{opts.label}</span>
        {opts.count !== undefined && <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">{opts.count}</span>}
      </button>
    );

    const heading = (left: string, right?: string) => (
      <div className="flex items-center justify-between px-2.5 mb-1">
        <span className="text-[14px] font-semibold text-zinc-800 dark:text-zinc-100">{left}</span>
        {right && <span className="text-[11px] text-zinc-400 dark:text-zinc-500">{right}</span>}
      </div>
    );

    const linkCard = (link: LinkItem, index: number) => editingId === link.id ? (
      <div key={link.id} className="col-span-full">{renderEditForm(containerId)}</div>
    ) : (
      <div
        key={link.id}
        draggable
        onDragStart={handleDragStart(containerId, index)}
        onDragEnd={handleDragEnd}
        onDragOver={onCardDragOver(index, link)}
        onContextMenu={(e) => openMenuAt(e, { kind: 'link', x: 0, y: 0, link, containerId })}
        className={`group/card surface-card relative flex items-center gap-2 pl-3 pr-1.5 py-2.5 rounded-xl bg-white/90 dark:bg-zinc-900/80 cursor-grab active:cursor-grabbing ${
          dragSource?.containerId === containerId && dragSource.index === index ? 'opacity-40' : ''
        } ${insertBefore(index) ? 'border-l-4 !border-l-indigo-500' : ''} ${insertAfterLast(index) ? 'border-r-4 !border-r-indigo-500' : ''}`}
      >
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          onClick={() => noteOpen(link)}
          className="flex-1 min-w-0 flex items-center gap-3"
        >
          <span className="flex-shrink-0 w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center">
            <SiteIcon url={link.url} label={link.label} />
          </span>
          <span className="flex flex-col min-w-0 leading-tight">
            <span className="text-[14px] font-medium text-zinc-800 dark:text-zinc-100 truncate">{link.label}</span>
            <span className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">{getHostname(link.url)}</span>
          </span>
        </a>
        <button
          onClick={() => toggleFavorite(containerId, link.id)}
          title={link.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
          className={`p-1.5 rounded-lg flex-shrink-0 ${link.favorite ? 'text-amber-500' : 'text-zinc-300 dark:text-zinc-600 opacity-0 group-hover/card:opacity-100 hover:text-amber-500'}`}
        >
          <Star size={14} fill={link.favorite ? 'currentColor' : 'none'} />
        </button>
        <button
          onClick={(e) => openMenuAt(e, { kind: 'link', x: 0, y: 0, link, containerId })}
          title="Edit, move, copy or delete"
          className="p-1.5 rounded-lg flex-shrink-0 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <MoreHorizontal size={15} className="rotate-90" />
        </button>
      </div>
    );

    const folderCard = (f: FolderItem, index: number) => (
      <div
        key={f.id}
        draggable
        onDragStart={handleDragStart('root', index)}
        onDragEnd={handleDragEnd}
        onDragOver={onCardDragOver(index, f)}
        onContextMenu={(e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: f })}
        className={`group/card surface-card relative flex items-center gap-2 pl-3 pr-1.5 py-2.5 rounded-xl bg-white/90 dark:bg-zinc-900/80 cursor-pointer ${
          dropFolderId === f.id ? 'ring-2 ring-indigo-400' : ''
        } ${dragSource?.containerId === 'root' && dragSource.index === index ? 'opacity-40' : ''} ${
          insertBefore(index) ? 'border-l-4 !border-l-indigo-500' : ''} ${insertAfterLast(index) ? 'border-r-4 !border-r-indigo-500' : ''}`}
        onClick={() => setFolderView(f.id)}
        title={`Open ${f.label}`}
      >
        <span className={`flex-shrink-0 w-9 h-9 rounded-lg ${folderColor(f).chip} flex items-center justify-center`}>
          <Folder size={18} className={folderColor(f).icon} />
        </span>
        <span className="flex-1 min-w-0 flex flex-col leading-tight ml-1">
          <span className="text-[14px] font-medium text-zinc-800 dark:text-zinc-100 truncate">{f.label}</span>
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">{f.links.length} {f.links.length === 1 ? 'link' : 'links'}</span>
        </span>
        <button
          onClick={(e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: f })}
          title="Folder color, rename, delete"
          className="p-1.5 rounded-lg flex-shrink-0 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
        >
          <MoreHorizontal size={15} className="rotate-90" />
        </button>
      </div>
    );

    return (
      <div className="flex gap-6" onDrop={(e) => { e.preventDefault(); commit(); }} onDragOver={(e) => e.preventDefault()}>
        <aside className="w-52 flex-shrink-0 flex flex-col gap-5">
          <div>
            {heading('Quick Links', 'Links')}
            {sideRow({
              key: 'all', active: !openFolder, icon: <Grid3x3 size={14} className="text-zinc-400" />, label: 'All links', count: allLinks.length,
              onClick: () => setFolderView(null),
              // Dropping here moves a link out of its folder to the top level.
              onDragOver: (e) => { e.preventDefault(); if (dragSource && dragSource.containerId !== 'root') { setDropFolderId(null); setInsertTarget({ containerId: 'root', index: entries.length }); } },
              dropping: !!dragSource && dragSource.containerId !== 'root' && insertTarget?.containerId === 'root' && insertTarget.index === entries.length,
            })}
          </div>

          {frequent.length > 0 && (
            <div>
              {heading('Frequent', 'Opens')}
              {frequent.map(({ link, count }) => (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => noteOpen(link)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-zinc-700 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-800/60"
                >
                  <span className="w-4 flex items-center justify-center flex-shrink-0 [&_img]:w-4 [&_img]:h-4 [&_svg]:w-4 [&_svg]:h-4">
                    <SiteIcon url={link.url} label={link.label} />
                  </span>
                  <span className="flex-1 truncate">{link.label}</span>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">{count}</span>
                </a>
              ))}
            </div>
          )}

          <div>
            {heading('Folders', folders.length ? 'Links' : undefined)}
            {folders.map((f) => sideRow({
              key: f.id,
              active: openFolder?.id === f.id,
              icon: <Folder size={14} className={folderColor(f).icon} />,
              label: f.label,
              count: f.links.length,
              onClick: () => setFolderView(f.id),
              onContextMenu: (e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: f }),
              onDragOver: (e) => {
                e.preventDefault();
                if (!dragSource) return;
                setInsertTarget(null);
                setDropFolderId(dragged?.type === 'link' && dragSource.containerId !== f.id ? f.id : null);
              },
              dropping: dropFolderId === f.id,
            }))}
            <button
              onClick={() => setShowAddFolder(true)}
              className="mt-1 w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400"
            >
              <FolderPlus size={14} /> New folder
            </button>
          </div>

          <div className="flex items-center gap-1 px-2.5 text-[11px] text-zinc-400 dark:text-zinc-500">
            View:
            <button onClick={() => setView('grid')} className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"><LayoutGrid size={11} /> Grid</button>
            <button onClick={() => setView('list')} className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:text-zinc-700 dark:hover:text-zinc-200"><ListIcon size={11} /> List</button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <div className="flex items-center gap-2 min-h-[28px]">
            <button
              onClick={() => setFolderView(null)}
              className={`text-[15px] font-semibold ${openFolder ? 'text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200' : 'text-zinc-800 dark:text-zinc-100'}`}
            >
              All links
            </button>
            {openFolder && (
              <>
                <ChevronRight size={14} className="text-zinc-400" />
                <span className="flex items-center gap-1.5 text-[15px] font-semibold text-zinc-800 dark:text-zinc-100">
                  <Folder size={15} className={folderColor(openFolder).icon} /> {openFolder.label}
                </span>
                <button
                  onClick={(e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: openFolder })}
                  title="Folder color, rename, delete"
                  className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-white/70 dark:hover:bg-zinc-800"
                >
                  <MoreHorizontal size={15} />
                </button>
              </>
            )}
          </div>

          {addForms}
          {renamingFolderId && renderRenameForm()}

          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-400 dark:text-zinc-500">
              {openFolder ? 'This folder is empty. Drag links onto it in the sidebar, or add one with + Add link.' : 'No links yet. Add one with + Add link.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
              {items.map((e, i) => (e.type === 'folder' ? folderCard(e, i) : linkCard(e, i)))}
            </div>
          )}
        </div>

        {menu && createPortal(renderMenu(menu), document.body)}
        {toast && createPortal(
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs shadow-lg">
            {toast}
          </div>,
          document.body
        )}
      </div>
    );
  };

  if (showGrid) return renderGrid();

  return (
    <div className="flex flex-col gap-2" onDrop={(e) => { e.preventDefault(); commit(); }} onDragOver={(e) => e.preventDefault()}>

      {addForms}

      <div className="flex items-center gap-4">
        <button
          onClick={() => setShowAddFolder(true)}
          className="self-start flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 px-1 py-0.5 transition-colors duration-150"
        >
          <FolderPlus size={13} /> New folder
        </button>

        {layout === 'grid' && !privateMode && (
          <button
            onClick={() => setView('grid')}
            className="self-start flex items-center gap-1.5 text-xs font-medium text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200 px-1 py-0.5 transition-colors duration-150"
          >
            <LayoutGrid size={13} /> Grid view
          </button>
        )}

        {folders.length > 0 && (
          <button
            onClick={toggleAllFolders}
            className="self-start flex items-center gap-1.5 text-xs font-medium text-zinc-400 dark:text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-200 px-1 py-0.5 transition-colors duration-150"
            title={anyExpanded ? 'Collapse all folders' : 'Expand all folders'}
          >
            {anyExpanded ? <ChevronsUp size={13} /> : <ChevronsDown size={13} />}
            {anyExpanded ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        {entries.map((entry, index) => (
          <React.Fragment key={entry.id}>
            {insertTarget?.containerId === 'root' && insertTarget.index === index && (
              <div className="h-0.5 mx-1 bg-indigo-500 rounded-full" aria-hidden="true" />
            )}

            {entry.type === 'link' ? (
              editingId === entry.id ? renderEditForm('root') : renderLinkRow(entry, 'root', index, entries.length)
            ) : renamingFolderId === entry.id ? (
              renderRenameForm()
            ) : (
              <div
                className={`flex flex-col gap-1 group/folder ${dragSource?.containerId === 'root' && dragSource.index === index ? 'opacity-40' : ''}`}
              >
                <div
                  onDragOver={handleFolderDragOver(entry.id, index)}
                  className="flex items-center gap-0.5"
                >
                  <button
                    draggable
                    onDragStart={handleDragStart('root', index)}
                    onDragEnd={handleDragEnd}
                    title="Drag to reorder"
                    className="p-1 flex-shrink-0 self-stretch flex items-center text-zinc-300 dark:text-zinc-700 opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100 hover:text-zinc-500 dark:hover:text-zinc-400 cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded transition-opacity duration-150"
                  >
                    <GripVertical size={14} />
                  </button>
                  <div
                    className={`surface-card flex-1 flex items-center gap-0.5 rounded-xl bg-white dark:bg-zinc-900 min-w-0 ${
                      dropFolderId === entry.id ? 'ring-2 ring-amber-400 border-amber-300 dark:border-amber-700' : ''
                    }`}
                  >
                    <button
                      onClick={() => toggleFolder(entry.id)}
                      onContextMenu={(e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: entry })}
                      className="flex-1 flex items-center gap-2 px-3 py-2 min-w-0 text-left group/foldertoggle"
                    >
                      <span className={`flex-shrink-0 w-8 h-8 rounded-lg ${folderColor(entry).chip} flex items-center justify-center transition-transform duration-150 group-hover/foldertoggle:scale-105`}>
                        {entry.expanded ? <FolderOpen size={16} className={folderColor(entry).icon} /> : <Folder size={16} className={folderColor(entry).icon} />}
                      </span>
                      <span className="text-[13px] font-medium text-zinc-800 dark:text-zinc-100 truncate">{entry.label}</span>
                      <span className="text-[11px] text-zinc-400 dark:text-zinc-500 flex-shrink-0">{entry.links.length}</span>
                      {entry.expanded ? <ChevronDown size={14} className="flex-shrink-0 text-zinc-300 dark:text-zinc-600 ml-auto" /> : <ChevronRight size={14} className="flex-shrink-0 text-zinc-300 dark:text-zinc-600 ml-auto" />}
                    </button>
                    <div className="flex items-center gap-0.5 flex-shrink-0 opacity-0 group-hover/folder:opacity-100 transition-opacity duration-150">
                      <button onClick={() => startRenameFolder(entry)} className="p-1.5 text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="Rename folder">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => deleteFolder(entry.id)} className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="Delete folder (keeps its links)">
                        <X size={13} />
                      </button>
                      <button onClick={(e) => openMenuAt(e, { kind: 'folder', x: 0, y: 0, folder: entry })} className="p-1.5 mr-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-colors duration-150" title="Folder color and more (or right-click the folder)">
                        <MoreHorizontal size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                {entry.expanded && (
                  <div className="folder-content-enter flex flex-col gap-1.5 pl-4 border-l-2 border-zinc-100 dark:border-zinc-800 ml-4">
                    {entry.links.length === 0 ? (
                      <div className="text-xs text-zinc-400 dark:text-zinc-500 italic py-1.5 px-2">Drag links here</div>
                    ) : (
                      entry.links.map((link, linkIndex) => (
                        <React.Fragment key={link.id}>
                          {insertTarget?.containerId === entry.id && insertTarget.index === linkIndex && (
                            <div className="h-0.5 mx-1 bg-indigo-500 rounded-full" aria-hidden="true" />
                          )}
                          {editingId === link.id ? renderEditForm(entry.id) : renderLinkRow(link, entry.id, linkIndex, entry.links.length)}
                        </React.Fragment>
                      ))
                    )}
                    {insertTarget?.containerId === entry.id && insertTarget.index === entry.links.length && (
                      <div className="h-0.5 mx-1 bg-indigo-500 rounded-full" aria-hidden="true" />
                    )}
                  </div>
                )}
              </div>
            )}
          </React.Fragment>
        ))}
        {insertTarget?.containerId === 'root' && insertTarget.index === entries.length && (
          <div className="h-0.5 mx-1 bg-indigo-500 rounded-full" aria-hidden="true" />
        )}
      </div>

      {menu && createPortal(renderMenu(menu), document.body)}

      {toast && createPortal(
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs shadow-lg">
          {toast}
        </div>,
        document.body
      )}
    </div>
  );
}
