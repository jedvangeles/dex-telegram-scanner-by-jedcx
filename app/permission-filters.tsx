import { permissionOptions } from '@/lib/permissions';

export type PermissionFilter = { badges: string[]; match: 'all' | 'any' };
export const defaultPermissionFilter: PermissionFilter = { badges: [], match: 'all' };

// use badge keys for filtering so the display text can change
export function PermissionFilters({ filter, onChange }: { filter: PermissionFilter; onChange: (filter: PermissionFilter) => void }) {
  return <details className="permission-filters">
    <summary>Permission filters {filter.badges.length > 0 && <span>({filter.badges.length})</span>}</summary>
    <div className="permission-filter-controls">
      <label>Match
        <select value={filter.match} onChange={event => onChange({ ...filter, match: event.currentTarget.value === 'any' ? 'any' : 'all' })}>
          <option value="all">All selected badges</option>
          <option value="any">Any selected badge</option>
        </select>
      </label>
      <button type="button" className="quiet-button" disabled={!filter.badges.length && filter.match === 'all'}
        onClick={() => onChange(defaultPermissionFilter)}>Clear filters</button>
    </div>
    <div className="permission-options">
      {permissionOptions.map(({ label, choices }) => <fieldset key={label}>
        <legend>{label}</legend>
        {choices.map(choice => <label key={choice.key}>
          <input type="checkbox" checked={filter.badges.includes(choice.key)} onChange={event => onChange({ ...filter,
            badges: event.currentTarget.checked ? [...filter.badges, choice.key] : filter.badges.filter(key => key !== choice.key),
          })} />{choice.label}
        </label>)}
      </fieldset>)}
    </div>
  </details>;
}


