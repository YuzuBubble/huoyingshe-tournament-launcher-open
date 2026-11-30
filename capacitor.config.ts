import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cn.huoyingshe.tournament',
  appName: '火影社赛事启动器',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: true },
};
export default config;
