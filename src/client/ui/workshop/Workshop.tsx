import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EncounterDef, FoeDef, HeroDef, LootDef } from '../../../content/schema';
import { BUILTIN_ENCOUNTERS, BUILTIN_FOES, BUILTIN_HEROES, BUILTIN_IDS, BUILTIN_LOOT } from '../../../content';
import { normalizeHero, validate, type ContentKind } from '../../../content/validate';
import { contentHash } from '../../../engine/rng';
import { useStore } from '../../store';
import { go } from '../../App';
import { Icon } from '../icons';
import { Emblem } from '../bits';
import {
  bumpVersion,
  deleteItem,
  downloadContent,
  duplicate,
  fetchItems,
  defName,
  newDef,
  KIND_NAMES,
  parseContentFile,
  restoreArt,
  saveItem,
  uniqueId,
  type Def,
  type WorkshopItem,
} from '../../workshop';
import { HeroForm, HeroPreview } from './HeroForm';
import { parseTemplate } from '../../templateParse';
import { ICON_NAMES, LUCIDE_NAMES } from '../icons';
import { FoeForm, FoePreview } from './FoeForm';
import { EncounterForm, EncounterPreview, LootForm, LootPreview } from './EncounterForm';
import { Problems } from './fields';

const BUILTINS: Record<ContentKind, readonly Def[]> = { hero: BUILTIN_HEROES, foe: BUILTIN_FOES, encounter: BUILTIN_ENCOUNTERS, loot: BUILTIN_LOOT };

function ItemIcon({ kind, data }: { kind: ContentKind; data: Def }) {
  if (kind === 'hero') return <Emblem hero={data as HeroDef} size={26} />;
  if (kind === 'foe') return <Emblem foe={data as FoeDef} size={26} />;
  return (
    <span className="ws-kind-icon">
      <Icon name={kind === 'encounter' ? 'flag' : (data as LootDef).rare ? 'crown' : 'lantern'} size={16} />
    </span>
  );
}

/** A copy waiting to be opened in the editor as a new item (set by "Duplicate"). */
let pendingTemplate: { kind: ContentKind; data: Def } | null = null;
/** Bumped when a template is opened, so an editor already showing "new" starts again. */
let templateSeq = 0;

export function Workshop() {
  const route = useStore((s) => s.route);
  const kind = route.page === 'workshop' ? route.kind : undefined;
  const id = route.page === 'workshop' ? route.id : undefined;
  const [items, setItems] = useState<WorkshopItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState<ImportRow[] | null>(null);
  const [pasting, setPasting] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const reload = useCallback(() => {
    fetchItems()
      .then((x) => {
        setItems(x);
        setError(null);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);
  useEffect(reload, [reload]);

  const taken = useCallback((k: ContentKind, x: string) => BUILTIN_IDS.has(x) || !!items?.some((i) => i.kind === k && i.id === x), [items]);

  const onImportFile = async (f: File) => {
    try {
      const rows = parseContentFile(await f.text());
      if (!rows.length) throw new Error('That file has nothing to import.');
      setImporting(
        rows.map((r) => {
          const builtin = BUILTIN_IDS.has(r.data.id);
          const exists = builtin || !!items?.some((i) => i.kind === r.kind && i.id === r.data.id);
          return { ...r, exists, builtin, action: exists ? 'copy' : 'add' };
        }),
      );
    } catch (e) {
      useStore.getState().toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="ws">
      <header className="ledger-head">
        <button className="btn ghost" onClick={() => go('#/')}>
          <Icon name="back" /> Home
        </button>
        <div className="ledger-title">
          <h1>Workshop</h1>
          <span className="muted">Make and edit your own heroes, foes, encounter cards and loot. Saved on the table server, so everyone who plays here can use them.</span>
        </div>
        <button className="btn ghost small" onClick={() => setPasting(true)}>
          <Icon name="log" size={15} /> Paste from template
        </button>
        <button className="btn ghost small" onClick={() => file.current?.click()}>
          <Icon name="upload" size={15} /> Import
        </button>
        <button
          className="btn ghost small"
          disabled={!items?.length}
          onClick={() => downloadContent(items!.map((i) => ({ kind: i.kind, data: i.data })), `toomanytabs-workshop-${new Date().toISOString().slice(0, 10)}`)}
        >
          <Icon name="download" size={15} /> Export all
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImportFile(f);
          }}
        />
      </header>
      {error && <p className="hint">Couldn’t reach the server: {error}. The Workshop needs the table server.</p>}
      <div className="ws-body">
        <Sidebar items={items} kind={kind} id={id} />
        <main className="ws-main">
          {!items ? (
            !error && <p className="muted">Loading…</p>
          ) : kind ? (
            <Editor
              key={`${kind}/${id ?? 'new'}/${templateSeq}`}
              kind={kind}
              id={id}
              items={items}
              taken={taken}
              onSaved={(it) => {
                setItems((prev) => [...(prev ?? []).filter((x) => !(x.kind === it.kind && x.id === it.id)), it]);
              }}
              onDeleted={() => {
                reload();
                go('#/workshop');
              }}
            />
          ) : (
            <Overview items={items} />
          )}
        </main>
      </div>
      {pasting && <PasteDialog taken={taken} onClose={() => setPasting(false)} />}
      {importing && (
        <ImportDialog
          rows={importing}
          taken={taken}
          onClose={(changed) => {
            setImporting(null);
            if (changed) reload();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function StatusChip({ status }: { status: 'ready' | 'draft' | 'builtin' }) {
  const text = { ready: 'Ready', draft: 'Draft', builtin: 'Built-in' }[status];
  return <span className={`chip tiny ws-status ${status}`}>{text}</span>;
}

function Sidebar({ items, kind, id }: { items: WorkshopItem[] | null; kind?: ContentKind; id?: string }) {
  const list = (k: ContentKind) => {
    const builtins = BUILTINS[k];
    const custom = (items ?? []).filter((i) => i.kind === k).sort((a, b) => defName(a.data).localeCompare(defName(b.data)));
    return (
      <div className="ws-list">
        <div className="ws-list-head">
          <b>{KIND_NAMES[k].many}</b>
          <button
            className="btn small"
            onClick={() => {
              pendingTemplate = null;
              go(`#/workshop/${k}/new`);
            }}
          >
            <Icon name="plus" size={14} /> New
          </button>
        </div>
        {custom.map((i) => (
          <a key={i.id} href={`#/workshop/${k}/${i.id}`} className={`ws-item ${kind === k && id === i.id ? 'on' : ''}`}>
            <ItemIcon kind={k} data={i.data} />
            <span className="name">{defName(i.data)}</span>
            <StatusChip status={i.status} />
          </a>
        ))}
        {!custom.length && <p className="muted small" style={{ margin: '4px 8px' }}>None yet.</p>}
        {builtins.map((d) => (
          <a key={d.id} href={`#/workshop/${k}/${d.id}`} className={`ws-item builtin ${kind === k && id === d.id ? 'on' : ''}`}>
            <ItemIcon kind={k} data={d} />
            <span className="name">{defName(d)}</span>
            <StatusChip status="builtin" />
          </a>
        ))}
      </div>
    );
  };
  return (
    <aside className="ws-side panel">
      <a href="#/workshop" className={`ws-item ${!kind ? 'on' : ''}`}>
        <Icon name="wrench" size={18} />
        <span className="name">Overview and needs coding</span>
      </a>
      {list('hero')}
      {list('foe')}
      {list('encounter')}
      {list('loot')}
    </aside>
  );
}

function Overview({ items }: { items: WorkshopItem[] }) {
  const todo = items.filter((i) => i.report.needsCode.length);
  return (
    <div className="ws-overview">
      <section className="panel ws-card">
        <h2>How it works</h2>
        <ul className="ws-how">
          <li>
            <b>Ready</b> heroes and foes join hero pick and the foe stacks as soon as you save them, and Ready encounter cards and loot join the decks of new adventures. Games already running keep the version they started with.
          </li>
          <li>
            <b>Drafts</b> use something the engine can’t run yet: an effect described in words, or a placement other than I (or A for wards). They save normally but stay out of games until the
            ability is coded. Once it is, it becomes a named option in the effect list.
          </li>
          <li>
            <b>Built-in</b> placeholders can’t be edited, but you can duplicate one as a starting point.
          </li>
          <li>Export downloads JSON you can keep as a backup or import on another server.</li>
        </ul>
      </section>
      <section className="panel ws-card">
        <h2>Needs coding</h2>
        {!todo.length ? (
          <p className="muted">Nothing. Everything saved can be played.</p>
        ) : (
          <>
            <p className="muted small">Abilities the engine can’t run yet. Send these over and they’ll be coded with a test.</p>
            {todo.map((i) => (
              <div key={`${i.kind}/${i.id}`} className="ws-todo">
                <a href={`#/workshop/${i.kind}/${i.id}`}>
                  <b>{defName(i.data)}</b> <span className="muted">({KIND_NAMES[i.kind].one})</span>
                </a>
                <Problems issues={i.report.needsCode} kind="code" />
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Editor({
  kind,
  id,
  items,
  taken,
  onSaved,
  onDeleted,
}: {
  kind: ContentKind;
  id?: string;
  items: WorkshopItem[];
  taken: (k: ContentKind, id: string) => boolean;
  onSaved: (it: WorkshopItem) => void;
  onDeleted: () => void;
}) {
  const profile = useStore((s) => s.profile);
  const toast = useStore((s) => s.toast);
  const isNew = id === 'new';
  const item = items.find((i) => i.kind === kind && i.id === id);
  const builtin: Def | undefined = !isNew && id ? BUILTINS[kind].find((d) => d.id === id) : undefined;

  const initial = useMemo<Def | null>(() => {
    if (isNew) {
      const t = pendingTemplate?.kind === kind ? pendingTemplate.data : null;
      pendingTemplate = null;
      return t ?? newDef(kind);
    }
    return item ? structuredClone(item.data) : builtin ? structuredClone(builtin) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [draft, setDraft] = useState<Def | null>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<Def | null>(initial && !isNew ? initial : null);
  const [modal, setModal] = useState<ReactNode>(null);

  const report = useMemo(() => (draft ? validate(kind, draft) : null), [kind, draft]);
  if (!draft || !report) return <p className="muted">There’s no {KIND_NAMES[kind].one} called “{id}”.</p>;
  const name = defName(draft);

  const readOnly = !!builtin;
  const dirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(saved);
  const idClash = isNew && draft.id && taken(kind, draft.id);
  const canSave = !readOnly && !saving && !report.errors.length && !idClash && (dirty || isNew);

  const doSave = async (data: Def) => {
    setSaving(true);
    try {
      const it = await saveItem(kind, data, profile.name || 'someone', isNew);
      onSaved(it);
      setSaved(structuredClone(it.data));
      setDraft(structuredClone(it.data));
      toast(it.status === 'ready' ? `${defName(it.data)} saved. Ready to play.` : `${defName(it.data)} saved as a Draft.`);
      if (isNew) go(`#/workshop/${kind}/${it.id}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    const hash = contentHash(kind === 'hero' ? normalizeHero(draft as HeroDef) : draft);
    const clash = item?.played.find((p) => p.version === draft.version && p.hash !== hash);
    if (!clash) return doSave(draft);
    const next = bumpVersion(draft.version);
    setModal(
      <Modal title="Bump the version?" onClose={() => setModal(null)}>
        <p>
          {name} {draft.version} already has {clash.games} game{clash.games === 1 ? '' : 's'} in the Ledger. Saving changes under the same version would mix old and new results in its stats.
        </p>
        <div className="ws-modal-actions">
          <button
            className="btn primary"
            onClick={() => {
              setModal(null);
              const d = { ...draft, version: next };
              setDraft(d);
              doSave(d);
            }}
          >
            Save as {next}
          </button>
          <button
            className="btn"
            onClick={() => {
              setModal(null);
              doSave(draft);
            }}
          >
            Keep {draft.version}
          </button>
          <button className="btn ghost" onClick={() => setModal(null)}>
            Cancel
          </button>
        </div>
      </Modal>,
    );
  };

  const remove = () =>
    setModal(
      <Modal title={`Delete ${name}?`} onClose={() => setModal(null)}>
        <p>
          It disappears from the Workshop and from new games. Games already played keep their record in the Ledger, under its name. Export it first if you might want it back.
        </p>
        <div className="ws-modal-actions">
          <button
            className="btn danger"
            onClick={async () => {
              setModal(null);
              try {
                await deleteItem(kind, draft.id);
                toast(`${name} deleted.`);
                onDeleted();
              } catch (e) {
                toast((e as Error).message, 'error');
              }
            }}
          >
            Delete
          </button>
          <button className="btn ghost" onClick={() => setModal(null)}>
            Cancel
          </button>
        </div>
      </Modal>,
    );

  const status = readOnly ? 'builtin' : report.status;

  return (
    <div className="ws-editor">
      <div className="ws-editor-head">
        <h2>{name || (isNew ? `New ${KIND_NAMES[kind].one}` : 'Unnamed')}</h2>
        {(readOnly || !report.errors.length) && <StatusChip status={status} />}
        {dirty && <span className="chip tiny">Unsaved changes</span>}
        <span style={{ flex: 1 }} />
        {!isNew && (
          <button
            className="btn ghost small"
            onClick={() => {
              pendingTemplate = { kind, data: duplicate(draft, (x) => taken(kind, x)) };
              go(`#/workshop/${kind}/new`);
            }}
          >
            <Icon name="copy" size={14} /> Duplicate
          </button>
        )}
        {!isNew && (
          <button className="btn ghost small" onClick={() => downloadContent([{ kind, data: draft }], `toomanytabs-${kind}-${draft.id}-${draft.version}`)}>
            <Icon name="download" size={14} /> Export
          </button>
        )}
        {item && (
          <button className="btn ghost small danger-text" onClick={remove}>
            <Icon name="x" size={14} /> Delete
          </button>
        )}
        {!readOnly && (
          <button className="btn primary" disabled={!canSave} onClick={save}>
            <Icon name="check" size={15} /> {saving ? 'Saving…' : 'Save'}
          </button>
        )}
      </div>
      {readOnly && <p className="ws-banner">This is a built-in placeholder, so it’s read-only. Duplicate it to make an editable copy.</p>}
      {item && !dirty && (
        <p className="muted small" style={{ margin: '0 0 10px' }}>
          Last saved by {item.updatedBy} on {new Date(item.updatedAt).toLocaleString()}.
          {item.played.length > 0 && ` Played in ${item.played.reduce((a, p) => a + p.games, 0)} game(s).`}
        </p>
      )}
      <div className="ws-editor-body">
        <div className="ws-editor-form">
          {kind === 'hero' ? (
            <HeroForm hero={draft as HeroDef} onChange={setDraft} report={report} readOnly={readOnly} isNew={isNew} />
          ) : kind === 'foe' ? (
            <FoeForm foe={draft as FoeDef} onChange={setDraft} report={report} readOnly={readOnly} isNew={isNew} />
          ) : kind === 'encounter' ? (
            <EncounterForm card={draft as EncounterDef} onChange={setDraft} report={report} readOnly={readOnly} isNew={isNew} />
          ) : (
            <LootForm loot={draft as LootDef} onChange={setDraft} report={report} readOnly={readOnly} isNew={isNew} />
          )}
        </div>
        <aside className="ws-editor-side">
          <div className="ws-sticky">
            <div className="ws-label">Preview</div>
            {kind === 'hero' ? (
              <HeroPreview hero={draft as HeroDef} />
            ) : kind === 'foe' ? (
              <FoePreview foe={draft as FoeDef} />
            ) : kind === 'encounter' ? (
              <EncounterPreview card={draft as EncounterDef} />
            ) : (
              <LootPreview loot={draft as LootDef} />
            )}
            {!readOnly && (
              <div className="panel ws-check-panel">
                {idClash && <Problems issues={[{ path: 'id', message: `The id “${draft.id}” is already used. Change the name or id.` }]} />}
                {report.errors.length > 0 ? (
                  <>
                    <b className="bad-text">
                      {report.errors.length} thing{report.errors.length === 1 ? '' : 's'} to fix before saving
                    </b>
                    <Problems issues={report.errors} />
                  </>
                ) : (
                  !idClash && <b className="ok-text">No problems.</b>
                )}
                {report.needsCode.length > 0 && (
                  <>
                    <b className="code-text">Saves as a Draft. Needs coding:</b>
                    <Problems issues={report.needsCode} kind="code" />
                  </>
                )}
                {report.notes.length > 0 && (
                  <ul className="ws-problems note">
                    {report.notes.map((n, i) => (
                      <li key={i}>{n.message}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
      {modal}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ws-modal-bg" onClick={onClose}>
      <div className="ws-modal panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PasteDialog({ taken, onClose }: { taken: (k: ContentKind, id: string) => boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseTemplate(text) : null), [text]);
  const open = () => {
    if (!parsed) return;
    const data = structuredClone(parsed.data) as HeroDef | FoeDef;
    const notes = [...parsed.notes];
    const word = data.emblem;
    data.emblem = ICON_NAMES.includes(word) ? word : LUCIDE_NAMES.includes(`lucide:${word}`) ? `lucide:${word}` : 'star';
    if (data.emblem === 'star' && word !== 'star') notes.push(`No icon called "${word}", so the emblem is a star for now.`);
    if (data.id && taken(parsed.kind, data.id)) data.id = uniqueId(data.id, (x) => taken(parsed.kind, x));
    pendingTemplate = { kind: parsed.kind, data };
    templateSeq++;
    if (notes.length) useStore.getState().toast(`Opened with ${notes.length} note${notes.length === 1 ? '' : 's'} to check.`);
    onClose();
    go(`#/workshop/${parsed.kind}/new`);
  };
  return (
    <Modal title="Paste from template" onClose={onClose}>
      <p className="muted small" style={{ margin: '0 0 8px' }}>
        Paste a hero or foe written with the content guide’s template. It opens in the editor as a new, unsaved {parsed?.kind ?? 'hero or foe'} for you to finish. Faces it doesn’t recognise are kept as “described in words”.
      </p>
      <textarea
        className="ws-input ws-paste"
        autoFocus
        rows={14}
        value={text}
        placeholder={'Name: Wren          Title: Tidecaller     Colour: #4fb3d9   Emblem: shell\nForm: ranged\nStats: Health 4, Dexterity 3, Attack 1, Defense 1\n…'}
        onChange={(e) => setText(e.target.value)}
      />
      {parsed && (
        <div className="ws-paste-result">
          <b>
            Reads as a {parsed.kind}: {parsed.data.name || 'no name yet'}
            {parsed.kind === 'hero' ? ` · ${(parsed.data as HeroDef).skills.length} skills` : ` · ${(parsed.data as FoeDef).skills.length} skills`}
          </b>
          {parsed.notes.length > 0 && (
            <ul className="ws-problems note">
              {parsed.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="ws-modal-actions">
        <button className="btn primary" disabled={!parsed} onClick={open}>
          Open in the editor
        </button>
        <button className="btn ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

interface ImportRow {
  kind: ContentKind;
  data: Def;
  art?: string;
  exists: boolean;
  builtin: boolean;
  action: 'add' | 'overwrite' | 'copy' | 'skip';
  result?: string;
  ok?: boolean;
}

function ImportDialog({ rows: initial, taken, onClose }: { rows: ImportRow[]; taken: (k: ContentKind, id: string) => boolean; onClose: (changed: boolean) => void }) {
  const profile = useStore((s) => s.profile);
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const run = async () => {
    setBusy(true);
    const out: ImportRow[] = [];
    const usedNow = new Set<string>();
    for (const r of rows) {
      if (r.action === 'skip') {
        out.push({ ...r, result: 'Skipped.' });
        continue;
      }
      let data = r.data;
      try {
        data = await restoreArt(data, r.art);
      } catch {
        data = { ...data, art: undefined };
      }
      if (r.action === 'copy') data = duplicate(data, (x) => taken(r.kind, x) || usedNow.has(`${r.kind}:${x}`));
      usedNow.add(`${r.kind}:${data.id}`);
      try {
        const it = await saveItem(r.kind, data, profile.name || 'someone', r.action !== 'overwrite');
        out.push({ ...r, ok: true, result: `Saved as ${defName(it.data)} (${it.status === 'ready' ? 'Ready' : 'Draft'}).` });
      } catch (e) {
        out.push({ ...r, ok: false, result: (e as Error).message });
      }
    }
    setRows(out);
    setBusy(false);
    setDone(true);
  };

  return (
    <Modal title="Import Workshop content" onClose={() => !busy && onClose(done)}>
      <table className="ws-import">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <b>{defName(r.data) || r.data.id}</b> <span className="muted">({KIND_NAMES[r.kind].one})</span>
              </td>
              <td>
                {done ? (
                  <span className={r.ok ? 'ok-text' : r.action === 'skip' ? 'muted' : 'bad-text'}>{r.result}</span>
                ) : (
                  <select
                    className="ws-input"
                    value={r.action}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, action: e.target.value as ImportRow['action'] } : x)))}
                  >
                    {!r.exists && <option value="add">Add</option>}
                    {r.exists && !r.builtin && <option value="overwrite">Overwrite the one here</option>}
                    {r.exists && <option value="copy">Keep both (import as a copy)</option>}
                    <option value="skip">Skip</option>
                  </select>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ws-modal-actions">
        {done ? (
          <button className="btn primary" onClick={() => onClose(true)}>
            Done
          </button>
        ) : (
          <>
            <button className="btn primary" disabled={busy} onClick={run}>
              {busy ? 'Importing…' : 'Import'}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => onClose(false)}>
              Cancel
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
