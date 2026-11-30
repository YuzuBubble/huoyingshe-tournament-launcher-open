import { ref } from 'vue';
import { isNative } from '../native';
import { forget, store, stored } from '../lib/storage';
import type { User } from '../types';

// The bundled default only seeds a fresh native install; browsers use the site they were served from.
export const server = ref(stored('hys-server', isNative ? (import.meta.env.VITE_DEFAULT_SERVER || '') : ''));
export const token = ref(stored('hys-token'));
export const user = ref<User | null>(null);
export const registrationCodeRequired = ref(false);

export function rememberToken(value: string) { token.value = value; store('hys-token', value); }
export function forgetToken() { token.value = ''; user.value = null; forget('hys-token'); }
export function rememberServer(value: string) { server.value = value; store('hys-server', value); }

/** Normalises and validates a server root as typed in the connection page. */
export function normaliseServer(input: string) {
  const value = input.trim().replace(/\/+$/, '');
  if (value && !/^https?:\/\//.test(value)) throw new Error('服务器地址需以 http:// 或 https:// 开头');
  if (value && new URL(value).pathname !== '/') throw new Error('请填写服务器根地址，不要附加 /api 或其他路径');
  if (isNative && !value) throw new Error('手机 App 需要填写服务器地址');
  return value;
}
