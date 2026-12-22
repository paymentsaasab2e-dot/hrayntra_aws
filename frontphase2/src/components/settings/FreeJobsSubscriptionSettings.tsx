'use client';

import { useEffect, useMemo, useState } from 'react';
import { CreditCard, Loader2, RefreshCcw, Sparkles, Star } from 'lucide-react';
import {
  apiActivateJobPostingPremium,
  apiCreateJobPostingPremiumOrder,
  apiGetJobPostingPlan,
  type FreeJobPackOffer,
  type JobPostingQuotaSnapshot,
} from '@/lib/api';
import { openRazorpayCheckout, readCurrentUserPrefill } from '@/lib/razorpayCheckout';
import { RazorpayCloneCheckoutModal } from '@/components/billing/RazorpayCloneCheckoutModal';
import type { SubscriptionPaymentOrder } from '@/lib/api';
import { emitJobPostingQuotaRefresh } from '@/lib/jobPostingQuotaEvents';
import { SettingsPageHero, SettingsPanel } from './SettingsPageHero';

function formatUsd(priceUsd: number, priceLabel?: string) {
  if (priceLabel?.trim()) return priceLabel.trim();
  const n = Number(priceUsd) || 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);
}

function formatPremiumUntil(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function FreeJobsSubscriptionSettings() {
  const [snapshot, setSnapshot] = useState<JobPostingQuotaSnapshot | null>(null);
  const [packs, setPacks] = useState<FreeJobPackOffer[]>([]);
  const [selectedPackId, setSelectedPackId] = useState('');
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [checkoutOrder, setCheckoutOrder] = useState<SubscriptionPaymentOrder | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiGetJobPostingPlan();
      if (res.data?.snapshot) setSnapshot(res.data.snapshot);
      const nextPacks = res.data?.packs || res.data?.offer?.packs || [];
      setPacks(nextPacks);
      setSelectedPackId((current) => {
        if (current && nextPacks.some((pack) => pack.id === current)) return current;
        return (nextPacks.find((pack) => pack.popular) || nextPacks[0])?.id || '';
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load subscription packs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const selectedPack = useMemo(
    () => packs.find((pack) => pack.id === selectedPackId) || null,
    [packs, selectedPackId],
  );

  const finishActivation = async (body: {
    packId?: string;
    paymentReference?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) => {
    const res = await apiActivateJobPostingPremium(body);
    if (res.data?.snapshot) setSnapshot(res.data.snapshot);
    emitJobPostingQuotaRefresh();
    setStatus(
      selectedPack
        ? `${selectedPack.name} is active. You can publish up to ${selectedPack.monthlyLimit} jobs per month.`
        : 'Subscription updated.',
    );
    await load();
  };

  const startCheckout = async () => {
    setError('');
    setStatus('');
    if (!selectedPackId) {
      setError('Select a pack to continue');
      return;
    }
    setPaying(true);
    try {
      const orderRes = await apiCreateJobPostingPremiumOrder({ packId: selectedPackId });
      const order = orderRes.data;
      if (!order?.orderId) throw new Error('Could not start checkout');

      if (order.mode === 'live' && order.keyId) {
        await openRazorpayCheckout({
          keyId: order.keyId,
          orderId: order.orderId,
          amount: Number(order.amountPaise || order.amount),
          currency: order.currency || 'INR',
          merchantName: order.merchantName || 'HRYANTRA',
          description: order.description || (selectedPack ? `Free Jobs: ${selectedPack.name}` : 'Free Jobs pack'),
          merchantUpi: order.merchantUpi,
          prefill: readCurrentUserPrefill(),
          onSuccess: async (response) => {
            await finishActivation({
              packId: selectedPackId,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
          },
        });
        return;
      }

      setCheckoutOrder(order);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Payment failed';
      if (message !== 'Payment cancelled') setError(message);
    } finally {
      setPaying(false);
    }
  };

  const used = snapshot?.used ?? 0;
  const limit = snapshot?.limit ?? 10;
  const premiumUntil = formatPremiumUntil(snapshot?.premiumUntil);

  return (
    <div className="space-y-5">
      <SettingsPageHero
        icon={<CreditCard className="h-3.5 w-3.5" />}
        eyebrow="Subscriptions"
        title="Subscriptions"
        description="Packs created in HQ appear here. Buy a pack to raise this Free Jobs workspace post limit."
      />

      <SettingsPanel title="Current plan" description="Your Free Jobs post limit for this workspace.">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-400">Current plan</p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {snapshot?.tier === 'premium' ? 'Premium posts' : 'Free Jobs'}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {used} of {limit} posts used this month
              {premiumUntil ? ` · active until ${premiumUntil}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
            Refresh
          </button>
        </div>
      </SettingsPanel>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}
      {status ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{status}</div>
      ) : null}

      <SettingsPanel
        title="HQ packs"
        description="These are the upgrade packs HQ created for Free Jobs."
        icon={<Sparkles className="h-4 w-4 text-amber-500" />}
      >

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading packs from HQ
          </div>
        ) : packs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-500">
            No subscription packs are available yet. HQ can add them on Free Jobs.
          </p>
        ) : (
          <div className="space-y-3">
            {packs.map((pack) => {
              const selected = pack.id === selectedPackId;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => setSelectedPackId(pack.id)}
                  className={`w-full rounded-2xl border px-4 py-4 text-left transition ${
                    selected
                      ? 'border-indigo-500 bg-indigo-50/70 shadow-sm ring-2 ring-indigo-100'
                      : 'border-slate-200 bg-white hover:border-indigo-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{pack.name}</span>
                        {pack.popular ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-800">
                            <Star className="h-2.5 w-2.5" />
                            Popular
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        {pack.monthlyLimit} posts / month · {pack.durationDays} days
                        {pack.description ? ` · ${pack.description}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-base font-bold text-slate-900">
                      {formatUsd(pack.priceUsd, pack.priceLabel)}
                    </span>
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              disabled={paying || !selectedPackId}
              onClick={() => void startCheckout()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto"
            >
              {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
              {paying ? 'Opening checkout…' : selectedPack ? `Buy ${selectedPack.name}` : 'Buy pack'}
            </button>
          </div>
        )}
      </SettingsPanel>

      <RazorpayCloneCheckoutModal
        open={Boolean(checkoutOrder)}
        order={checkoutOrder}
        onClose={() => setCheckoutOrder(null)}
        onConfirmPaid={async (order) => {
          await finishActivation({
            packId: selectedPackId,
            paymentReference: `pay_clone_${order.orderId}_${Date.now()}`,
          });
          setCheckoutOrder(null);
        }}
      />
    </div>
  );
}
