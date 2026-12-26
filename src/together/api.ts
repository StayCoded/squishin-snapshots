import { createClient } from '@supabase/supabase-js';

export type Layout = 'duo' | 'alternating' | 'grid';
export type Role = 'host' | 'guest';
export type Phase = 'lobby' | 'capturing' | 'complete' | 'timed_out';
export interface Room {
  id: string; invite: string | null; role: Role; guest_joined: boolean;
  layout: Layout; frame: string; phase: Phase; rounds: number;
  host_ready: boolean; guest_ready: boolean; starts_at: string | null;
  server_now: string; host_photos: number; guest_photos: number; expires_at: string;
}
export interface SharedPhoto { role: Role; round: number; jpeg: string; }
export interface RoomSample { room: Room; offset: number; }

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const configured = !!url && /^https:\/\/[^\s]+$/.test(url) && !!key && key.startsWith('sb_publishable_');
export const togetherEnabled = configured && import.meta.env.VITE_TOGETHER_ENABLED === 'true';
const client = togetherEnabled ? createClient(url!, key!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
}) : null;

function backend() {
  if (!client) throw new Error('Squish Together is not configured yet.');
  return client;
}

export async function ensureGuest(captchaToken?: string) {
  const supabase = backend();
  const session = await supabase.auth.getSession();
  if (session.error) throw session.error;
  if (session.data.session) return;
  const { error } = await supabase.auth.signInAnonymously({ options: { captchaToken } });
  if (error) throw error;
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await backend().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

async function sample(name: string, args?: Record<string, unknown>): Promise<RoomSample> {
  const before = Date.now();
  const room = await rpc<Room>(name, args);
  const after = Date.now();
  return { room, offset: Date.parse(room.server_now) - (before + after) / 2 };
}

export const rooms = {
  create: () => sample('squish_create_room'),
  join: (invite: string) => sample('squish_join_room', { p_invite: invite }),
  state: (id: string) => sample('squish_room_state', { p_room: id }),
  configure: (id: string, layout: Layout, frame: string) => sample('squish_configure_room', { p_room: id, p_layout: layout, p_frame: frame }),
  ready: (id: string, ready: boolean) => sample('squish_set_ready', { p_room: id, p_ready: ready }),
  start: (id: string) => sample('squish_start_room', { p_room: id }),
  upload: (id: string, round: number, jpeg: string) => sample('squish_upload_photo', { p_room: id, p_round: round, p_jpeg: jpeg }),
  photos: (id: string) => rpc<SharedPhoto[]>('squish_room_photos', { p_room: id }),
  close: (id: string) => rpc<boolean>('squish_close_room', { p_room: id }),
};
