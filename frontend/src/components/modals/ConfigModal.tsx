import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { qk, usePosProfiles, useSettings } from '../../hooks/data';
import { api, type ConnectionTest, type Settings, type SettingsUpdate } from '../../lib/api';
import type { Currency } from '../../lib/money';
import { usePos } from '../../store/pos';
import { Modal, ModalHeader } from '../ui/Modal';
import { showToast } from '../ui/toast';

export function ConfigModal() {
  const { data: settings } = useSettings();
  if (!settings) return null;
  return <ConfigForm s={settings} />;
}

function ConfigForm({ s }: { s: Settings }) {
  const qc = useQueryClient();
  const close = usePos((st) => st.closeModal);
  const { data: profiles = [] } = usePosProfiles();
  const [f, setF] = useState({
    mode: s.mode,
    site_url: s.site_url,
    api_key: '',
    api_secret: '',
    company: s.company,
    warehouse: s.warehouse,
    currency: s.currency,
    pos_profile: s.pos_profile,
  });
  const up = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));

  const save = useMutation({
    mutationFn: () => {
      const body: SettingsUpdate = {
        mode: f.mode,
        site_url: f.site_url.trim(),
        company: f.company.trim() || s.company,
        currency: f.currency,
        pos_profile: f.pos_profile,
        // Picking a profile pre-fills its warehouse below; the cashier may still override it.
        warehouse: f.warehouse.trim() || s.warehouse,
      };
      // Blank key/secret fields mean "keep what is stored".
      if (f.api_key.trim()) body.api_key = f.api_key.trim();
      if (f.api_secret.trim()) body.api_secret = f.api_secret.trim();
      return api.updateSettings(body);
    },
    onSuccess: (next) => {
      qc.setQueryData(qk.settings, next);
      close();
      showToast('ERPNext settings saved.', 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const [testResult, setTestResult] = useState<ConnectionTest | null>(null);
  const test = useMutation({
    // Tests what is typed; blank key/secret fall back to the stored ones on the server.
    mutationFn: () =>
      api.testConnection({
        site_url: f.site_url.trim(),
        api_key: f.api_key.trim() || undefined,
        api_secret: f.api_secret.trim() || undefined,
      }),
    onSuccess: (r) => {
      setTestResult(r);
      showToast(r.ok ? `Connected to ERPNext as ${r.user}.` : 'ERPNext connection check failed.', r.ok ? 'success' : 'error');
    },
    onError: (e: Error) => {
      setTestResult(null);
      showToast(e.message, 'error');
    },
  });

  const input = 'w-full surface-2 border border-crisp rounded px-3 py-2 ink-primary';
  return (
    <Modal size="xl" label="ERPNext API & Terminal Config">
      <ModalHeader title="ERPNext API & Terminal Config" sub="Frappe v14/v15 Token Authentication" />
      <form
        id="configForm"
        className="p-5 overflow-y-auto space-y-4 text-xs"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <fieldset className="grid grid-cols-2 gap-2.5">
          <legend className="sr-only">Mode</legend>
          {(
            [
              ['demo', 'Demo Mode', 'Sync jobs are marked done without calling ERPNext'],
              ['live', 'Live REST API', 'Server pushes queued records to ERPNext'],
            ] as const
          ).map(([value, title, sub]) => (
            <label
              key={value}
              className={`border-2 rounded p-3 cursor-pointer flex items-start gap-2 surface-2 ${f.mode === value ? 'border-brand' : 'border-crisp'}`}
            >
              <input type="radio" name="cfgMode" value={value} checked={f.mode === value} onChange={() => up({ mode: value })} className="mt-0.5 accent-[var(--brand)]" />
              <div>
                <div className="font-bold ink-primary">{title}</div>
                <div className="text-[11px] ink-muted">{sub}</div>
              </div>
            </label>
          ))}
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Field label="Frappe / ERPNext Site URL">
              <input type="url" placeholder="https://erp.example.com" value={f.site_url} onChange={(e) => up({ site_url: e.target.value })} className={`${input} font-mono-num`} />
            </Field>
          </div>
          <Field label="API Key">
            <input
              type="text"
              autoComplete="off"
              placeholder={s.api_key_hint ? `Stored (${s.api_key_hint}), leave blank to keep` : 'Not set'}
              value={f.api_key}
              onChange={(e) => up({ api_key: e.target.value })}
              className={`${input} font-mono-num`}
            />
          </Field>
          <Field label="API Secret">
            <input
              type="password"
              autoComplete="new-password"
              placeholder={s.has_api_secret ? 'Stored, leave blank to keep' : 'Not set'}
              value={f.api_secret}
              onChange={(e) => up({ api_secret: e.target.value })}
              className={`${input} font-mono-num`}
            />
          </Field>
          <Field label="Company">
            <input type="text" value={f.company} onChange={(e) => up({ company: e.target.value })} className={input} />
          </Field>
          <Field label="Default Warehouse">
            <input type="text" value={f.warehouse} onChange={(e) => up({ warehouse: e.target.value })} className={`${input} font-mono-num`} />
          </Field>
          <Field label="Currency">
            <select value={f.currency} onChange={(e) => up({ currency: e.target.value as Currency })} className={`${input} font-mono-num`}>
              <option value="PHP">PHP (₱)</option>
              <option value="USD">USD ($)</option>
            </select>
          </Field>
          <Field label="POS Profile">
            <select
              value={f.pos_profile}
              onChange={(e) => {
                const p = profiles.find((x) => x.name === e.target.value);
                up({ pos_profile: e.target.value, warehouse: p?.warehouse ?? f.warehouse });
              }}
              className={input}
            >
              {profiles.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
          </Field>
        </div>
        {testResult && (
          <div className="rounded border border-crisp surface-2 p-3 space-y-1" role="status">
            <div className="font-bold ink-primary">
              Connection test: {testResult.site_url}
            </div>
            {testResult.checks.map((c) => (
              <div key={c.label} className="flex gap-2 font-mono-num text-[11px]">
                <span style={{ color: c.ok ? 'var(--emerald)' : 'var(--crimson)' }} className="font-bold w-4 shrink-0">
                  {c.ok ? '✓' : '✗'}
                </span>
                <span className="font-bold ink-secondary shrink-0">{c.label}</span>
                <span className="ink-muted break-words min-w-0">{c.detail}</span>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] ink-muted">
          The API secret is encrypted on the server and never sent back to this screen. Company, warehouse and POS
          profile are checked against the saved settings.
        </p>
      </form>

      <div className="px-5 py-3 border-t border-crisp surface-2 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => test.mutate()}
          disabled={test.isPending || !f.site_url.trim()}
          className="mr-auto tactile px-3 py-2 rounded text-xs font-bold cursor-pointer border border-crisp surface ink-primary disabled:opacity-45"
        >
          {test.isPending ? 'Testing…' : 'Test Connection'}
        </button>
        <button type="button" onClick={close} className="px-3 py-2 rounded text-xs font-bold ink-secondary cursor-pointer">
          Cancel
        </button>
        <button type="submit" form="configForm" disabled={save.isPending} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer disabled:opacity-45">
          {save.isPending ? 'Saving…' : 'Save Settings'}
        </button>
      </div>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block font-bold mb-1 ink-secondary">{label}</span>
      {children}
    </label>
  );
}
