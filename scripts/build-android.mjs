import { existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const localGradle = resolve('native/tools/gradle-8.11.1/bin/gradle.bat');
const useLocal = process.platform === 'win32' && existsSync(localGradle);
const executable = process.env.NINJA_GRADLE_BIN || (useLocal ? localGradle : process.platform === 'win32' ? resolve('android/gradlew.bat') : resolve('android/gradlew'));
const release = process.argv.includes('--release');
const args = [release ? ':app:assembleRelease' : ':app:assembleDebug', '--no-daemon', '--console=plain'];
if (process.env.NINJA_MAVEN_MIRROR === '1') args.push('--init-script', resolve('native/gradle-mirrors.init.gradle'));
const result = spawnSync(executable, args, { cwd: resolve('android'), stdio: 'inherit', shell: process.platform === 'win32' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
mkdirSync('artifacts', { recursive: true });
const apk = release ? 'release/app-release-unsigned.apk' : 'debug/app-debug.apk';
const destination = resolve('artifacts', release ? 'huoyingshe-launcher-release-unsigned.apk' : 'huoyingshe-launcher-debug.apk');
copyFileSync(resolve('android/app/build/outputs/apk', apk), destination);
console.log(`${release ? 'Android 待签名发行包' : 'Android 调试安装包'}：${destination}`);
