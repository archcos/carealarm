import { load } from './store';

// Same numbers as supabase/schema.sql and the livekit-token function. Those hold people to them, except for the
// length of a voice message, which only the app checks.
export const PLANS = {
  free: { voiceSeconds: 15, video: false, callMinutes: 5, callsPerDay: 10, patients: 5 },
  premium: { voiceSeconds: 30, video: true, callMinutes: 30, callsPerDay: 30, patients: Infinity },
};

export const isPremium = () => !load('subscriptions') || Date.parse(load('premiumUntil') ?? '') > Date.now();
export const plan = () => PLANS[isPremium() ? 'premium' : 'free'];
