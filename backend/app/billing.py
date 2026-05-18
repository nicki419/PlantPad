"""Stripe + plan tiers — Sprint 11.

Design constraints:

* **Self-hosted is the default.** Setting `PLANTPAD_STRIPE_SECRET_KEY` flips
  billing on. Without it, every endpoint here returns 503 and every limit
  helper returns "no cap" so single-tenant installs see no billing UI and
  no behavioural change.
* **Admin always = Pro.** The server admin (role=admin) is treated as if
  on the Pro plan regardless of the `users.plan` column. Makes sure
  ops never gets locked out of their own instance by a billing hiccup.
* **Failures soft-cap, never hard-block.** If Stripe is down or the
  webhook hasn't run yet, we keep serving the user with their last-known
  plan. Better to over-grant access for a few hours than to break an
  active session.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .auth import get_current_user
from .config import settings
from .database import get_db

router = APIRouter(prefix='/api/billing', tags=['billing'])

Plan = Literal['free', 'pro', 'team']


def billing_active() -> bool:
    """Single source of truth for "is billing on right now". Two-key arm:
       1. Operator set the Stripe env vars (settings.billing_enabled), AND
       2. Admin flipped the in-DB kill-switch on (`billing_enabled` in app_settings).

    Both must be true. Default for fresh installs is FALSE because the
    DB toggle defaults to '0' — so even an instance with Stripe keys set
    behaves like self-hosted until the admin explicitly opts in.
    """
    if not settings.billing_enabled:
        return False
    # Import here to avoid a circular admin → billing import chain.
    from .admin import is_billing_admin_enabled
    return is_billing_admin_enabled()

# Per-plan resource caps. `None` means unlimited. AI requests/day applies
# only to authenticated calls into the Planty proxy.
PLAN_LIMITS: dict[str, dict[str, Optional[int]]] = {
    'free': {
        'max_projects':         3,
        'max_files_per_project': 20,
        'ai_requests_per_day':  100,
        'max_members_per_project': 1,
    },
    'pro': {
        'max_projects':         None,
        'max_files_per_project': None,
        'ai_requests_per_day':  None,
        'max_members_per_project': None,
    },
    'team': {
        'max_projects':         None,
        'max_files_per_project': None,
        'ai_requests_per_day':  None,
        'max_members_per_project': None,
    },
}


def effective_plan(user: dict) -> Plan:
    """The plan to actually apply for a user, considering:
       * admin → always pro
       * billing disabled (no Stripe key) → everyone is pro
       * else → users.plan column, defaulting to 'free'
    """
    if not billing_active():
        return 'pro'
    if user.get('role') == 'admin':
        return 'pro'
    plan = user.get('plan') or 'free'
    if plan not in PLAN_LIMITS:
        plan = 'free'
    return plan  # type: ignore[return-value]


def get_limits(user: dict) -> dict[str, Optional[int]]:
    return PLAN_LIMITS[effective_plan(user)]


def _raise_limit(name: str, cap: int, message: str) -> None:
    """402 Payment Required is the conventional code for plan limits."""
    raise HTTPException(
        status_code=402,
        detail={
            'error': 'plan_limit_reached',
            'limit': name,
            'cap': cap,
            'message': message,
        },
    )


def enforce_project_limit(user: dict) -> None:
    """Call before creating a new project. No-op when billing is disabled
    or the user is on an unlimited plan."""
    cap = get_limits(user).get('max_projects')
    if cap is None:
        return
    with get_db() as conn:
        # Owned projects only — being added as a member of someone else's
        # project shouldn't count against your own limit.
        n = conn.execute(
            'SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?',
            (user['id'],),
        ).fetchone()['n']
    if n >= cap:
        _raise_limit('projects', cap,
            f'Free plan allows {cap} projects. Upgrade to Pro for unlimited projects.')


def enforce_file_limit(user: dict, project_id: int, current_file_count: int) -> None:
    cap = get_limits(user).get('max_files_per_project')
    if cap is None:
        return
    if current_file_count >= cap:
        _raise_limit('files', cap,
            f'Free plan allows {cap} diagrams per project. Upgrade to Pro for unlimited.')


def enforce_ai_limit(user: dict) -> None:
    """Soft-counter on AI requests per day. Increments only on success in
    register_ai_usage(); raises 402 here if the user is already at cap."""
    cap = get_limits(user).get('ai_requests_per_day')
    if cap is None:
        return
    today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    with get_db() as conn:
        row = conn.execute(
            'SELECT day, request_count FROM ai_usage WHERE user_id = ?',
            (user['id'],),
        ).fetchone()
    if row and row['day'] == today and int(row['request_count']) >= cap:
        _raise_limit('ai_requests', cap,
            f'Free plan allows {cap} AI requests per day. Upgrade to Pro for unlimited.')


def register_ai_usage(user_id: int) -> None:
    """Increment today's AI counter. Resets when the day rolls over."""
    today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    with get_db() as conn:
        row = conn.execute('SELECT day FROM ai_usage WHERE user_id = ?', (user_id,)).fetchone()
        if row is None:
            conn.execute(
                'INSERT INTO ai_usage (user_id, day, request_count) VALUES (?, ?, 1)',
                (user_id, today),
            )
        elif row['day'] != today:
            conn.execute(
                'UPDATE ai_usage SET day = ?, request_count = 1 WHERE user_id = ?',
                (today, user_id),
            )
        else:
            conn.execute(
                'UPDATE ai_usage SET request_count = request_count + 1 WHERE user_id = ?',
                (user_id,),
            )


# ── HTTP API ──────────────────────────────────────────────────────────────

class BillingStatus(BaseModel):
    """Surface for the frontend Billing tab."""
    enabled: bool
    plan: Plan
    plan_renews_at: str | None = None
    subscription_status: str | None = None
    limits: dict[str, Optional[int]]
    usage: dict[str, int]


class CheckoutRequest(BaseModel):
    plan: Literal['pro', 'team']
    success_url: str | None = None
    cancel_url: str | None = None


class RedeemRequest(BaseModel):
    code: str


class RedeemResult(BaseModel):
    plan: Plan
    plan_renews_at: str | None = None
    message: str


@router.get('/status', response_model=BillingStatus)
def get_status(user: dict = Depends(get_current_user)) -> BillingStatus:
    plan = effective_plan(user)
    today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    with get_db() as conn:
        projects_n = conn.execute(
            'SELECT COUNT(*) AS n FROM projects WHERE owner_id = ?',
            (user['id'],),
        ).fetchone()['n']
        ai_row = conn.execute(
            'SELECT day, request_count FROM ai_usage WHERE user_id = ?',
            (user['id'],),
        ).fetchone()
    ai_today = int(ai_row['request_count']) if ai_row and ai_row['day'] == today else 0
    return BillingStatus(
        enabled=billing_active(),
        plan=plan,
        plan_renews_at=user.get('plan_renews_at'),
        subscription_status=user.get('subscription_status'),
        limits=PLAN_LIMITS[plan],
        usage={'projects': projects_n, 'ai_requests_today': ai_today},
    )


@router.post('/checkout')
def create_checkout_session(payload: CheckoutRequest, user: dict = Depends(get_current_user)) -> dict[str, Any]:
    """Create a Stripe Checkout session and return the URL the frontend
    redirects to. Requires billing to be configured AND the admin toggle on."""
    if not billing_active():
        raise HTTPException(status_code=503, detail='Billing is disabled on this instance')
    try:
        import stripe  # type: ignore[import-not-found]
    except ImportError:
        raise HTTPException(status_code=503, detail='Stripe SDK not installed')
    stripe.api_key = settings.stripe_secret_key

    price_id = (
        settings.stripe_price_id_team
        if payload.plan == 'team' else
        settings.stripe_price_id_pro
    )
    if not price_id:
        raise HTTPException(status_code=503, detail=f'No price configured for plan {payload.plan!r}')

    # Reuse an existing Stripe customer if we have one for this user — keeps
    # the billing history coherent across subscriptions.
    customer_id = user.get('stripe_customer_id')
    success = payload.success_url or f'{settings.app_url}/?billing=success'
    cancel = payload.cancel_url or f'{settings.app_url}/?billing=cancel'
    try:
        session = stripe.checkout.Session.create(
            mode='subscription',
            payment_method_types=['card'],
            line_items=[{'price': price_id, 'quantity': 1}],
            customer=customer_id if customer_id else None,
            customer_email=user['email'] if not customer_id else None,
            client_reference_id=str(user['id']),
            success_url=success,
            cancel_url=cancel,
            metadata={'user_id': str(user['id']), 'plan': payload.plan},
        )
    except Exception as exc:  # stripe.error.*Error
        raise HTTPException(status_code=502, detail=f'Stripe checkout failed: {exc}')
    return {'url': session.url, 'session_id': session.id}


@router.post('/redeem', response_model=RedeemResult)
def redeem_code(payload: RedeemRequest, user: dict = Depends(get_current_user)) -> RedeemResult:
    """User redeems an admin-issued code to upgrade their plan without
    going through Stripe. Used for friends-and-family Pro grants and
    promo codes. Works even when Stripe-mode billing is disabled — the
    admin toggle gates the *paid* flows, not gift codes."""
    from datetime import timedelta
    code = (payload.code or '').strip()
    if not code:
        raise HTTPException(status_code=400, detail='Code required')
    now = datetime.now(timezone.utc)
    with get_db() as conn:
        row = conn.execute('SELECT * FROM redemption_codes WHERE code = ?', (code,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail='Code not found')
        if int(row['revoked']) == 1:
            raise HTTPException(status_code=410, detail='Code has been revoked')
        if row['expires_at']:
            try:
                if datetime.fromisoformat(row['expires_at']) < now:
                    raise HTTPException(status_code=410, detail='Code has expired')
            except ValueError:
                pass
        if int(row['used_count']) >= int(row['max_uses']):
            raise HTTPException(status_code=410, detail='Code has reached its use limit')
        already = conn.execute(
            'SELECT 1 FROM redemptions WHERE user_id = ? AND code = ?',
            (user['id'], code),
        ).fetchone()
        if already:
            raise HTTPException(status_code=409, detail='You have already redeemed this code')

        renews_at = None
        if row['duration_days']:
            renews_at = (now + timedelta(days=int(row['duration_days']))).isoformat()

        conn.execute(
            'UPDATE users SET plan = ?, subscription_status = ?, plan_renews_at = ? WHERE id = ?',
            (row['plan'], 'active', renews_at, user['id']),
        )
        conn.execute(
            'UPDATE redemption_codes SET used_count = used_count + 1 WHERE code = ?',
            (code,),
        )
        conn.execute(
            'INSERT INTO redemptions (user_id, code, redeemed_at) VALUES (?, ?, ?)',
            (user['id'], code, now.isoformat()),
        )

    duration_txt = f' for {row["duration_days"]} days' if row['duration_days'] else ''
    return RedeemResult(
        plan=row['plan'],
        plan_renews_at=renews_at,
        message=f"You're on the {row['plan']} plan{duration_txt}. Enjoy!",
    )


@router.post('/portal')
def create_billing_portal(user: dict = Depends(get_current_user)) -> dict[str, Any]:
    """Send the user to Stripe's hosted billing portal to manage their
    subscription / payment method / invoices."""
    if not billing_active():
        raise HTTPException(status_code=503, detail='Billing is disabled on this instance')
    if not user.get('stripe_customer_id'):
        raise HTTPException(status_code=404, detail='No Stripe customer on file for this user')
    try:
        import stripe  # type: ignore[import-not-found]
    except ImportError:
        raise HTTPException(status_code=503, detail='Stripe SDK not installed')
    stripe.api_key = settings.stripe_secret_key
    try:
        session = stripe.billing_portal.Session.create(
            customer=user['stripe_customer_id'],
            return_url=f'{settings.app_url}/?billing=portal-returned',
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f'Stripe portal failed: {exc}')
    return {'url': session.url}


@router.post('/webhook')
async def stripe_webhook(request: Request) -> dict[str, Any]:
    """Receive subscription lifecycle events. Verifies the Stripe signature
    using `stripe_webhook_secret`. Updates `users.plan` / `subscription_status`
    based on the event type."""
    if not billing_active() or not settings.stripe_webhook_secret:
        raise HTTPException(status_code=503, detail='Webhook not configured')
    try:
        import stripe  # type: ignore[import-not-found]
    except ImportError:
        raise HTTPException(status_code=503, detail='Stripe SDK not installed')
    stripe.api_key = settings.stripe_secret_key

    payload = await request.body()
    sig = request.headers.get('stripe-signature', '')
    try:
        event = stripe.Webhook.construct_event(
            payload, sig, settings.stripe_webhook_secret,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f'Invalid webhook signature: {exc}')

    etype: str = event['type']
    obj = event['data']['object']
    _handle_stripe_event(etype, obj)
    return {'received': True}


def _handle_stripe_event(etype: str, obj: dict[str, Any]) -> None:
    """Update users.plan / subscription_status based on the event. We
    deliberately only handle a small set of event types; everything else
    is acknowledged but ignored."""
    user_id = _user_id_from_event(obj)
    if not user_id:
        return

    plan: str | None = None
    sub_status: str | None = obj.get('status')
    renews_at: str | None = None

    if etype == 'checkout.session.completed':
        # Pull the price ID out of the subscription's first item — it
        # tells us which plan they bought.
        sub_id = obj.get('subscription')
        if sub_id:
            try:
                import stripe  # type: ignore[import-not-found]
                stripe.api_key = settings.stripe_secret_key
                sub = stripe.Subscription.retrieve(sub_id)
                price_id = sub['items']['data'][0]['price']['id']
                plan = _price_to_plan(price_id)
                sub_status = sub['status']
                if sub.get('current_period_end'):
                    renews_at = datetime.fromtimestamp(int(sub['current_period_end']), tz=timezone.utc).isoformat()
            except Exception:
                pass
        customer_id = obj.get('customer')
        _update_user_plan(user_id, plan or 'pro', sub_status or 'active', renews_at, customer_id)

    elif etype in ('customer.subscription.updated', 'customer.subscription.created'):
        try:
            price_id = obj['items']['data'][0]['price']['id']
            plan = _price_to_plan(price_id)
        except Exception:
            plan = None
        sub_status = obj.get('status') or sub_status
        if obj.get('current_period_end'):
            renews_at = datetime.fromtimestamp(int(obj['current_period_end']), tz=timezone.utc).isoformat()
        customer_id = obj.get('customer')
        # Cancelled/past_due/unpaid should drop the user back to free.
        if sub_status in ('canceled', 'unpaid', 'incomplete_expired'):
            plan = 'free'
        _update_user_plan(user_id, plan or 'pro', sub_status or 'active', renews_at, customer_id)

    elif etype == 'customer.subscription.deleted':
        customer_id = obj.get('customer')
        _update_user_plan(user_id, 'free', 'canceled', None, customer_id)


def _user_id_from_event(obj: dict[str, Any]) -> int | None:
    """Stripe puts the user_id we passed at checkout in two different
    places depending on the event type; try them in priority order."""
    meta = obj.get('metadata') or {}
    raw = meta.get('user_id') or obj.get('client_reference_id')
    if raw:
        try:
            return int(raw)
        except (TypeError, ValueError):
            return None
    # As a last resort, look up by stripe_customer_id (event types like
    # subscription.* carry only the customer ref).
    customer_id = obj.get('customer')
    if customer_id:
        with get_db() as conn:
            row = conn.execute(
                'SELECT id FROM users WHERE stripe_customer_id = ?',
                (customer_id,),
            ).fetchone()
        if row:
            return int(row['id'])
    return None


def _price_to_plan(price_id: str) -> str:
    if price_id == settings.stripe_price_id_pro:
        return 'pro'
    if price_id == settings.stripe_price_id_team:
        return 'team'
    return 'free'


def _update_user_plan(
    user_id: int, plan: str, sub_status: str,
    renews_at: str | None, customer_id: str | None,
) -> None:
    with get_db() as conn:
        conn.execute(
            'UPDATE users SET plan = ?, subscription_status = ?, plan_renews_at = ?, '
            'stripe_customer_id = COALESCE(?, stripe_customer_id) WHERE id = ?',
            (plan, sub_status, renews_at, customer_id, user_id),
        )
