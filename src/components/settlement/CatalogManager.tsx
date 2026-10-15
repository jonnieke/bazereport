import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Search } from 'lucide-react';
import type { CatalogTitle, SettlementProvider } from '../../types/settlement';
import { titleKey } from '../../services/settlementEngine';
import { Dialog, Empty, Panel } from './WorkspaceUI';

export function CatalogManager({
  titles,
  providers,
  onSaveTitle,
  onSaveProvider,
  onDeleteProvider,
  onRestoreProvider,
  readOnly = false,
}: {
  titles: CatalogTitle[];
  providers: SettlementProvider[];
  onSaveTitle: (title: CatalogTitle) => void;
  onSaveProvider: (provider: SettlementProvider) => void;
  onDeleteProvider: (id: string) => void;
  onRestoreProvider: (id: string) => void;
  readOnly?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [providerQuery, setProviderQuery] = useState('');
  const [title, setTitle] = useState<CatalogTitle | null>(null);
  const [provider, setProvider] = useState<SettlementProvider | null>(null);
  const [error, setError] = useState('');
  const [deletingProvider, setDeletingProvider] = useState<SettlementProvider | null>(null);
  const [aliasText, setAliasText] = useState('');

  const byName = (a: SettlementProvider, b: SettlementProvider) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true });

  const activeProviders = providers.filter((p) => !p.deletedAt).sort(byName);
  const deletedProviders = providers.filter((p) => p.deletedAt).sort(byName);
  const visibleProviders = activeProviders.filter((p) =>
    p.name.toLocaleLowerCase().includes(providerQuery.trim().toLocaleLowerCase())
  );

  useEffect(() => {
    setAliasText(title?.aliases.join('\n') ?? '');
  }, [title?.id]);

  const filteredTitles = titles.filter(
    (t) =>
      (!onlyUnassigned || !t.providerId) &&
      `${t.name} ${t.aliases.join(' ')}`.toLowerCase().includes(query.toLowerCase())
  );

  const handleTitleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title) return;

    const aliases = aliasText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const names = [title.name, ...aliases].map(titleKey);

    if (!titleKey(title.name)) {
      setError('Enter a title name.');
      return;
    }
    if (new Set(names).size !== names.length) {
      setError('Remove duplicate title aliases.');
      return;
    }
    if (
      titles.some(
        (t) =>
          t.id !== title.id &&
          [t.name, ...t.aliases].some((n) => names.includes(titleKey(n)))
      )
    ) {
      setError(
        'This title or alias already exists. Edit the existing catalog entry or match the name variant in Reconciliation.'
      );
      return;
    }

    onSaveTitle({ ...title, aliases, name: title.name.trim() });
    setTitle(null);
  };

  const handleProviderSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!provider) return;

    if (!titleKey(provider.name)) {
      setError('Enter a provider name.');
      return;
    }
    if (
      providers.some(
        (p) => p.id !== provider.id && titleKey(p.name) === titleKey(provider.name)
      )
    ) {
      setError(
        'A provider with this name already exists. If it was deleted, restore its account below.'
      );
      return;
    }

    onSaveProvider({ ...provider, name: provider.name.trim() });
    setProvider(null);
  };

  return (
    <div className="stack">
      <Panel
        title="Provider accounts"
        eyebrow="Ownership & agreements"
        action={
          !readOnly && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setError('');
                setProvider({
                  id: crypto.randomUUID(),
                  name: '',
                  sharePct: 60,
                  email: '',
                  paymentDetails: '',
                });
              }}
            >
              <Plus size={16} />
              Add provider
            </button>
          )
        }
      >
        <p className="panel-description">
          Share percentages come from the reference workbook. Edit an agreement here;
          individual titles can have their own override.
        </p>
        <div className="table-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input
              type="search"
              aria-label="Search providers"
              placeholder="Search providers…"
              value={providerQuery}
              onChange={(e) => setProviderQuery(e.target.value)}
            />
          </label>
          <span className="muted">
            {visibleProviders.length} of {activeProviders.length} providers · A–Z
          </span>
        </div>
        {visibleProviders.length ? (
          <div className="provider-grid">
            {visibleProviders.map((p) => (
              <button
                key={p.id}
                type="button"
                className="provider-tile"
                onClick={
                  readOnly
                    ? undefined
                    : () => {
                        setError('');
                        setProvider({ ...p });
                      }
                }
              >
                <span className="provider-avatar">
                  {p.name.slice(0, 2).toUpperCase()}
                </span>
                <span>
                  <strong>{p.name}</strong>
                  <small>
                    {titles.filter((t) => t.providerId === p.id).length} titles ·{' '}
                    {p.sharePct}% provider share
                  </small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <Empty>
            {activeProviders.length
              ? 'No providers match your search.'
              : 'No active providers. Add a provider to get started.'}
          </Empty>
        )}
      </Panel>

      {deletedProviders.length > 0 && (
        <Panel title="Deleted providers" eyebrow="Restore an account">
          <p className="panel-description">
            Deleted accounts stay here for recovery. Restoring re-links their former
            titles only when those titles are still unassigned and their share override has
            not been changed.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Deleted on</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {deletedProviders.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                    </td>
                    <td>{new Date(p.deletedAt!).toLocaleString('en-KE')}</td>
                    <td>
                      {!readOnly && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => onRestoreProvider(p.id)}
                        >
                          Restore {p.name}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel
        title="Title catalog"
        eyebrow={`${titles.length} registered & discovered titles`}
        action={
          !readOnly && (
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setError('');
                setTitle({
                  id: crypto.randomUUID(),
                  name: '',
                  providerId: null,
                  aliases: [],
                  sharePct: null,
                  source: 'Manually added',
                });
              }}
            >
              <Plus size={16} />
              Add title
            </button>
          )
        }
      >
        <div className="table-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input
              aria-label="Search catalog"
              placeholder="Search title or alias…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={onlyUnassigned}
              onChange={(e) => setOnlyUnassigned(e.target.checked)}
            />
            Unassigned only
          </label>
        </div>
        {filteredTitles.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Title / source</th>
                  <th>Assigned provider</th>
                  <th>Title share</th>
                  <th>Report aliases</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredTitles.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.name}</strong>
                      <small>{t.source}</small>
                    </td>
                    <td>
                      {activeProviders.find((p) => p.id === t.providerId)?.name || (
                        <span className="badge amber">Unassigned</span>
                      )}
                    </td>
                    <td>
                      {t.sharePct === null ? 'Provider default' : `${t.sharePct}%`}
                    </td>
                    <td>{t.aliases.join(', ') || '—'}</td>
                    <td>
                      {!readOnly && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            setError('');
                            setTitle({ ...t, aliases: [...t.aliases] });
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No catalog titles match your search.</Empty>
        )}
      </Panel>

      {title && (
        <Dialog
          title={titles.some((t) => t.id === title.id) ? 'Edit title & ownership' : 'Add a title'}
          onClose={() => setTitle(null)}
        >
          <form onSubmit={handleTitleSubmit} className="form-stack">
            <label>
              Title name
              <input
                required
                value={title.name}
                onChange={(e) => setTitle({ ...title, name: e.target.value })}
              />
            </label>
            <label>
              Content provider
              <select
                value={title.providerId ?? ''}
                onChange={(e) =>
                  setTitle({ ...title, providerId: e.target.value || null })
                }
              >
                <option value="">Unassigned</option>
                {activeProviders.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Title share override (%)
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                placeholder="Use provider agreement"
                value={title.sharePct ?? ''}
                onChange={(e) =>
                  setTitle({
                    ...title,
                    sharePct: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
              />
            </label>
            <label>
              Exact report aliases (one per line)
              <textarea
                rows={3}
                value={aliasText}
                onChange={(e) => setAliasText(e.target.value)}
              />
            </label>
            <p className="muted">
              Adding a title creates a catalog entry with zero views. Ownership changes
              apply to unsaved reports; saved statements retain their original inputs.
            </p>
            {error && (
              <p role="alert" className="error-text">
                {error}
              </p>
            )}
            <button className="button primary">Save title</button>
          </form>
        </Dialog>
      )}

      {provider && (
        <Dialog title="Provider account" onClose={() => setProvider(null)}>
          <form className="form-stack" onSubmit={handleProviderSubmit}>
            <label>
              Provider name
              <input
                required
                value={provider.name}
                onChange={(e) => setProvider({ ...provider, name: e.target.value })}
              />
            </label>
            <label>
              Provider share (%)
              <input
                required
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={provider.sharePct}
                onChange={(e) =>
                  setProvider({ ...provider, sharePct: Number(e.target.value) })
                }
              />
            </label>
            <label>
              Contact email
              <input
                type="email"
                value={provider.email}
                onChange={(e) => setProvider({ ...provider, email: e.target.value })}
              />
            </label>
            <label>
              Payment details / internal reference
              <textarea
                rows={3}
                value={provider.paymentDetails}
                onChange={(e) =>
                  setProvider({ ...provider, paymentDetails: e.target.value })
                }
              />
            </label>
            <p className="muted">
              Account details are saved in your workspace and included in workspace
              backups. They are excluded from provider CSV statements.
            </p>
            {error && (
              <p role="alert" className="error-text">
                {error}
              </p>
            )}
            <div className="row-actions">
              <button className="button primary">Save provider</button>
              {activeProviders.some((p) => p.id === provider.id) && (
                <button
                  type="button"
                  className="button danger"
                  onClick={() => {
                    setDeletingProvider(provider);
                    setProvider(null);
                  }}
                >
                  Delete provider
                </button>
              )}
            </div>
          </form>
        </Dialog>
      )}

      {deletingProvider && (
        <Dialog
          title={`Delete ${deletingProvider.name}?`}
          onClose={() => setDeletingProvider(null)}
        >
          <div className="form-stack">
            <p>
              This removes <strong>{deletingProvider.name}</strong> from active accounts.{' '}
              <strong>
                {titles.filter((t) => t.providerId === deletingProvider.id).length} titles
              </strong>{' '}
              will become unassigned and their title share overrides will be reset.
            </p>
            <p>
              Source reports, saved statements, payment records, and workbook history are
              retained. The account will appear under Deleted providers, where you can
              restore it.
            </p>
            {titles.some((t) => t.providerId === deletingProvider.id) && (
              <details>
                <summary>View affected titles</summary>
                <ul>
                  {titles
                    .filter((t) => t.providerId === deletingProvider.id)
                    .map((t) => (
                      <li key={t.id}>{t.name}</li>
                    ))}
                </ul>
              </details>
            )}
            <div className="row-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setDeletingProvider(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => {
                  onDeleteProvider(deletingProvider.id);
                  setDeletingProvider(null);
                }}
              >
                Delete provider
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
