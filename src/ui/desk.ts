import type { InjectionKey, Ref } from 'vue';

/** The side column a Scaffold offers on the desktop layout; DeskSide blocks move into it. */
export interface DeskAside { target: Ref<HTMLElement | null>; register: () => () => void }
export const asideKey: InjectionKey<DeskAside> = Symbol('desk-aside');
