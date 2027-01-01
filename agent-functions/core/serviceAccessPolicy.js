// Commercial access is separate from research data, roles and local licence previews.
// This function is mirrored on the server; the server always uses its own clock.
export const TRIAL_MS = 72 * 60 * 60 * 1000;
const paid = new Set(['paid','personal','institution']);
export const stampMs = x => typeof x === 'number' ? x : typeof x?.toMillis === 'function' ? x.toMillis() : 0;
export function assistantAccess(profile, now = Date.now()) {
  if (!profile || profile.status === 'blocked') return {state:'blocked',allowed:false};
  if (['admin','super_user'].includes(profile.role)) return {state:'staff',allowed:true};
  if (paid.has(profile.plan)) {
    const until=stampMs(profile.subscriptionUntil);
    return until && now>=until ? {state:'expired',allowed:false,expiresAt:until} : {state:'subscribed',allowed:true,...(until?{expiresAt:until}:{})};
  }
  const start=stampMs(profile.aiTrialStartedAt);
  if (!start) return {state:'eligible',allowed:false};
  const expiresAt=start+TRIAL_MS;
  if (start<=now && now<expiresAt) return {state:'trial',allowed:true,expiresAt};
  return {state:'expired',allowed:false,expiresAt};
}
