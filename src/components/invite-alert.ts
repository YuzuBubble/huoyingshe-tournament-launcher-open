import { watch } from 'vue';
import inviteSound from '../assets/sound/invite.wav';
import { appearance } from '../stores/appearance';
import { toast } from '../stores/feedback';
import { currentPlayer, round } from '../stores/round';

let audio: HTMLAudioElement | null = null;

/**
 * Tells the current player when a new invitation lands: a short cue (if 提示音 is on) and a toast. It never copies,
 * opens the game or asks for a code by itself; entering stays the player's own tap.
 */
export function useInviteAlert() {
  watch(() => [round.value?.id, round.value?.invite?.version, !!round.value?.invite?.raw, currentPlayer.value] as const, (next, previous) => {
    const [roundId, version, hasRaw, isPlayer] = next;
    if (!isPlayer || !hasRaw || !previous) return;
    const [previousRound, previousVersion, previousRaw] = previous;
    if (roundId === previousRound && version === previousVersion && previousRaw) return;
    toast('邀请码已送达，请及时复制并进入游戏', 'success');
    if (!appearance.sound || document.hidden) return;
    try {
      audio ??= new Audio(inviteSound);
      audio.currentTime = 0;
      void audio.play().catch(() => {});
    } catch { /* Audio is a courtesy; the toast and the card already show the code. */ }
  });
}
