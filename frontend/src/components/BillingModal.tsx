import { useEffect, useState } from 'react';
import { billingApi, type BillingStatus } from '../api/client';

interface Props {
  onClose: () => void;
}

const PLAN_PRICES: Record<'pro' | 'team', { label: string; tagline: string }> = {
  pro:  { label: 'Pro',  tagline: 'Unlimited projects, diagrams, and AI requests.' },
  team: { label: 'Team', tagline: 'Pro + project members + priority support.' },
};

function fmtCap(n: number | null): string {
  return n == null ? 'unlimited' : String(n);
}

function fmtRenewal(iso: string | null): string {
  if (!iso) return '';
  try {
    return `Renews ${new Date(iso).toLocaleDateString()}`;
  } catch {
    return iso;
  }
}

/**
 * Per-user billing surface. On self-hosted instances (`enabled === false`)
 * we show a friendly "Self-hosted, unlimited" card and skip the upgrade
 * controls entirely — no point dangling Stripe buttons that 503.
 */
export function BillingModal({ onClose }: Props) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pro' | 'team' | 'portal' | 'redeem' | null>(null);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);

  useEffect(() => {
    billingApi.status()
      .then(setStatus)
      .catch(e => setErr(e instanceof Error ? e.message : 'Failed to load billing status'));
  }, []);

  async function handleUpgrade(plan: 'pro' | 'team') {
    setBusy(plan);
    setErr(null);
    try {
      const { url } = await billingApi.startCheckout(plan);
      window.location.assign(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Checkout failed');
      setBusy(null);
    }
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    if (!redeemCode.trim()) return;
    setBusy('redeem');
    setErr(null);
    setRedeemMsg(null);
    try {
      const r = await billingApi.redeem(redeemCode.trim());
      setRedeemMsg(r.message);
      setRedeemCode('');
      // Reload status so the UI reflects the new plan immediately.
      const next = await billingApi.status();
      setStatus(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Redeem failed');
    } finally {
      setBusy(null);
    }
  }

  async function handleOpenPortal() {
    setBusy('portal');
    setErr(null);
    try {
      const { url } = await billingApi.openPortal();
      window.location.assign(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Portal failed');
      setBusy(null);
    }
  }

  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="modal billing-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Plan &amp; billing</div>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        {err && <div className="billing-error">⚠ {err}</div>}
        {redeemMsg && <div className="billing-success">✓ {redeemMsg}</div>}

        {!status ? (
          <div className="billing-loading">Loading billing status…</div>
        ) : !status.enabled ? (
          <div className="billing-selfhosted">
            <div className="billing-selfhosted-badge">✓ Self-hosted instance</div>
            <p>
              This PlantPad instance is running without Stripe configured, so
              all features are unlimited. No upgrade required.
            </p>
            <p className="billing-hint">
              Operators: set <code>PLANTPAD_STRIPE_SECRET_KEY</code> +{' '}
              <code>PLANTPAD_STRIPE_PRICE_ID_PRO</code> to enable plan tiers.
            </p>
          </div>
        ) : (
          <>
            <div className="billing-current">
              <div className={`billing-plan-pill ${status.plan}`}>{status.plan.toUpperCase()}</div>
              <div className="billing-plan-meta">
                {status.subscription_status && (
                  <span className="billing-sub-status">{status.subscription_status}</span>
                )}
                {fmtRenewal(status.plan_renews_at) && (
                  <span className="billing-renews">{fmtRenewal(status.plan_renews_at)}</span>
                )}
              </div>
            </div>

            <div className="billing-usage">
              <div className="billing-usage-row">
                <span className="billing-usage-label">Projects</span>
                <span className="billing-usage-value">
                  {status.usage.projects} / {fmtCap(status.limits.max_projects)}
                </span>
              </div>
              <div className="billing-usage-row">
                <span className="billing-usage-label">Diagrams per project</span>
                <span className="billing-usage-value">
                  up to {fmtCap(status.limits.max_files_per_project)}
                </span>
              </div>
              <div className="billing-usage-row">
                <span className="billing-usage-label">AI requests today</span>
                <span className="billing-usage-value">
                  {status.usage.ai_requests_today} / {fmtCap(status.limits.ai_requests_per_day)}
                </span>
              </div>
            </div>

            {status.plan === 'free' ? (
              <div className="billing-upgrade-grid">
                {(['pro', 'team'] as const).map(plan => (
                  <div key={plan} className="billing-upgrade-card">
                    <h4>{PLAN_PRICES[plan].label}</h4>
                    <p>{PLAN_PRICES[plan].tagline}</p>
                    <button
                      className="btn primary"
                      disabled={busy !== null}
                      onClick={() => handleUpgrade(plan)}
                    >
                      {busy === plan ? 'Redirecting…' : `Upgrade to ${PLAN_PRICES[plan].label}`}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="billing-manage">
                <button
                  className="btn"
                  disabled={busy !== null}
                  onClick={handleOpenPortal}
                >
                  {busy === 'portal' ? 'Opening portal…' : 'Manage subscription'}
                </button>
                <p className="billing-hint">
                  Stripe customer portal lets you update payment, see invoices, or cancel.
                </p>
              </div>
            )}
          </>
        )}

        {/* Redeem field — always available, even when billing is off, so
            users can apply admin-issued gift codes without going through
            Stripe at all. */}
        <form className="billing-redeem" onSubmit={handleRedeem}>
          <label className="field-label">
            Have a redemption code?
            <div className="billing-redeem-row">
              <input
                type="text"
                value={redeemCode}
                onChange={e => setRedeemCode(e.target.value)}
                placeholder="paste your code"
                autoComplete="off"
                spellCheck={false}
              />
              <button className="btn primary sm" disabled={!redeemCode.trim() || busy !== null}>
                {busy === 'redeem' ? 'Applying…' : 'Apply'}
              </button>
            </div>
          </label>
        </form>
      </div>
    </div>
  );
}
