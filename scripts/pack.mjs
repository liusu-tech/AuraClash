// 在本机打各平台的安装包，不用 GitHub。macOS 和 Windows 上都能用。
// 用法：npm run pack -- linux windows macos    （不写平台就全打）
//   linux    x64 的 deb，含隔离服务。在 Docker 里编译
//   linux-arm64  arm64 的 deb。Apple 芯片的 Mac 上用它在原生容器里跑安装包测试
//   windows  x64 的安装程序，含隔离服务。在 Windows 上直接编译，别的系统在 Docker 里交叉编译
//   android  arm64 的 apk。本机需安装 JDK 21 与 Android SDK/NDK
//   macos    arm64 和 x64 的 app、dmg，临时签名。只能在 macOS 上打
//   windows-test  Windows 隔离服务的系统测试包，拿到一次性的 Windows 机器上跑
// 产物在 packages/，附 SHA256SUMS。
// 运营版照旧用环境变量：AURA_API_BASE、AURA_LEASE_PUBLIC_KEY、AURA_UPDATER_PUBKEY；
// 也可以写入项目根目录的 .env.local（不入 Git，命令行传入的环境变量优先级更高；设 AURA_PACK_ENV=none 可临时忽略）。
// 要打更新包时设 TAURI_SIGNING_PRIVATE_KEY（私钥内容或文件路径）和 TAURI_SIGNING_PRIVATE_KEY_PASSWORD。
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { arch as hostArch, homedir } from 'node:os';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'packages');
const LINUX = 'x86_64-unknown-linux-gnu';
const WINDOWS = 'x86_64-pc-windows-msvc';
const PASS = ['AURA_API_BASE', 'AURA_LEASE_PUBLIC_KEY', 'AURA_UPDATER_PUBKEY', 'TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD'];
const ENV_KEYS = new Set([...PASS, 'APPLE_SIGNING_IDENTITY', 'JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'NDK_HOME']);

/** 从本地配置文件（默认 .env.local）加载运营版与签名变量；命令行已有同名变量时不覆盖 */
function loadLocalEnv() {
  const spec = process.env.AURA_PACK_ENV;
  if (spec === 'none' || spec === '0' || spec === 'false') return null;
  const file = spec ? (isAbsolute(spec) ? spec : resolve(ROOT, spec)) : join(ROOT, '.env.local');
  if (!existsSync(file)) return null;
  const loaded = [];
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, rest] = match;
    if (!ENV_KEYS.has(key)) continue;
    let val = rest.trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      val = val.replace(/\s+#.*$/, '').trim();
    }
    if (!val) continue;
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = val;
      loaded.push(key);
    }
  }
  return { file, loaded };
}

/** 若变量值是本地存在的文件路径（如私钥或 .pub 公钥文件），自动读入其文本内容 */
function resolveFileValue(key) {
  const val = process.env[key];
  if (!val) return;
  try {
    const target = isAbsolute(val) ? val : resolve(ROOT, val);
    if (existsSync(target) && statSync(target).isFile()) {
      process.env[key] = readFileSync(target, 'utf8').trim();
    }
  } catch {
    // 非路径文本内容直接按原值使用
  }
}

/** 打包前校验运营版域名与公钥格式，避免客户端编译后因格式不符静默忽略 */
function validateProductionEnv() {
  if (process.env.AURA_API_BASE) {
    const items = process.env.AURA_API_BASE.split(/[,\s]+/).filter(Boolean);
    if (!items.length) throw new Error('AURA_API_BASE 不能为空');
    for (const raw of items) {
      let u;
      try {
        u = new URL(raw);
      } catch {
        throw new Error(`AURA_API_BASE 中的地址缺少协议或格式无效：${raw}（每个域名都必须以 https:// 开头）`);
      }
      const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
      if ((u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) || u.search || u.hash) {
        throw new Error(`AURA_API_BASE 中的地址不被客户端接受：${raw}（仅允许不带查询参数和锚点的 https:// 地址）`);
      }
    }
  }
  if (process.env.AURA_LEASE_PUBLIC_KEY) {
    const raw = process.env.AURA_LEASE_PUBLIC_KEY.trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw) || raw.length % 4 !== 0) {
      throw new Error('AURA_LEASE_PUBLIC_KEY 必须是标准 Base64（长度需为 4 的倍数，32 字节公钥末尾通常带一个 =）');
    }
    const bytes = Buffer.from(raw, 'base64');
    if (bytes.length !== 32) {
      throw new Error(`AURA_LEASE_PUBLIC_KEY 解码后长度应为 32 字节，当前为 ${bytes.length} 字节`);
    }
  }
}

const localEnv = loadLocalEnv();
resolveFileValue('AURA_UPDATER_PUBKEY');
resolveFileValue('TAURI_SIGNING_PRIVATE_KEY');
validateProductionEnv();
const signing = !!process.env.TAURI_SIGNING_PRIVATE_KEY;
// 界面在本机构建一次，各平台共用
const COMMON = { build: { beforeBuildCommand: null }, ...(signing ? { bundle: { createUpdaterArtifacts: true } } : {}) };

const onWindows = process.platform === 'win32';
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts });
// Windows 上的 npm、npx 是 .cmd，不能直接启动，改成用 node 跑它们的脚本
const npm = (...args) => (process.env.npm_execpath ? run(process.execPath, [process.env.npm_execpath, ...args]) : run('npm', args));
const tauri = (args, opts) => run(process.execPath, [join(ROOT, 'node_modules/@tauri-apps/cli/tauri.js'), ...args], opts);
const read = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT }).toString().trim();
const step = (text) => console.log(`\n—— ${text}`);

function rustVersion() {
  const path = ['/opt/homebrew/opt/rustup/bin/rustc', 'rustc'].find((p) => p === 'rustc' || existsSync(p));
  return read(path, ['--version']).split(' ')[1];
}

function newestSubdir(dir) {
  if (!existsSync(dir)) return null;
  const entries = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return entries.length ? join(dir, entries[entries.length - 1]) : null;
}

/** 探测 JDK 21、Android SDK/NDK/CMake/Build-Tools 与交叉编译环境变量 */
function resolveAndroidEnv() {
  const ext = onWindows ? '.exe' : '';
  const cmdExt = onWindows ? '.cmd' : '';
  const javaCandidates = [
    process.env.JAVA_HOME,
    'C:/Program Files/Java/jdk-21',
    'C:/Program Files/Eclipse Adoptium/jdk-21',
  ].filter(Boolean);
  const javaHome = javaCandidates.find((p) => existsSync(join(p, 'bin', `java${ext}`)) && existsSync(join(p, 'bin', `keytool${ext}`)));
  if (!javaHome) throw new Error('未找到可用的 JDK（需包含 bin/java 与 bin/keytool），请设置 JAVA_HOME');

  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android/Sdk') : null,
    join(homedir(), 'Android/Sdk'),
    join(homedir(), 'Library/Android/sdk'),
  ].filter(Boolean);
  const androidHome = sdkCandidates.find((p) => existsSync(join(p, 'platforms')) && existsSync(join(p, 'build-tools')));
  if (!androidHome) throw new Error('未找到 Android SDK，请设置 ANDROID_HOME');

  const ndkHome = process.env.NDK_HOME && existsSync(process.env.NDK_HOME) ? process.env.NDK_HOME : newestSubdir(join(androidHome, 'ndk'));
  if (!ndkHome) throw new Error(`未在 ${join(androidHome, 'ndk')} 找到 Android NDK，请设置 NDK_HOME`);

  const buildTools = newestSubdir(join(androidHome, 'build-tools'));
  const zipalign = buildTools ? join(buildTools, `zipalign${ext}`) : '';
  const apksignerJar = buildTools ? join(buildTools, 'lib/apksigner.jar') : '';
  if (!existsSync(zipalign) || !existsSync(apksignerJar)) throw new Error('未在 Android build-tools 中找到 zipalign 或 apksigner.jar');

  const cmakeDir = newestSubdir(join(androidHome, 'cmake'));
  const cmakeBin = cmakeDir ? join(cmakeDir, 'bin') : '';
  const ninja = join(cmakeBin, `ninja${ext}`);
  if (!existsSync(ninja)) throw new Error(`未在 ${join(androidHome, 'cmake')} 找到 CMake/Ninja`);

  const hostTag = onWindows ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const llvmBin = join(ndkHome, 'toolchains/llvm/prebuilt', hostTag, 'bin');
  const cc = join(llvmBin, `aarch64-linux-android26-clang${cmdExt}`);
  const cxx = join(llvmBin, `aarch64-linux-android26-clang++${cmdExt}`);
  const ar = join(llvmBin, `llvm-ar${ext}`);
  if (!existsSync(cc) || !existsSync(cxx) || !existsSync(ar)) throw new Error(`NDK LLVM 工具链缺失：${llvmBin}`);

  const readelf = join(llvmBin, `llvm-readelf${ext}`);
  const rustFlags = [process.env.CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS, '-C link-arg=-Wl,-z,max-page-size=16384'].filter(Boolean).join(' ');
  const env = {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    NDK_HOME: ndkHome,
    CC_aarch64_linux_android: cc,
    CXX_aarch64_linux_android: cxx,
    AR_aarch64_linux_android: ar,
    CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER: cc,
    CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS: rustFlags,
    CMAKE_GENERATOR: 'Ninja',
    CMAKE_MAKE_PROGRAM: ninja,
    PATH: [join(javaHome, 'bin'), cmakeBin, llvmBin, process.env.PATH].filter(Boolean).join(delimiter),
  };
  return { androidHome, apksignerJar, env, javaBin: join(javaHome, 'bin', `java${ext}`), keytoolBin: join(javaHome, 'bin', `keytool${ext}`), ndkHome, readelf, zipalign };
}

/** 首次在本机打包 Android 时静默生成签名密钥库并写入 keystore.properties（两者均不入 Git） */
function ensureAndroidKeystore(keytoolBin) {
  const androidDir = join(ROOT, 'src-tauri/gen/android');
  const propsPath = join(androidDir, 'keystore.properties');
  if (existsSync(propsPath)) return;

  const tauriDir = join(homedir(), '.tauri');
  mkdirSync(tauriDir, { recursive: true });
  const jksPath = join(tauriDir, 'auraclash-android.jks');
  const password = randomBytes(24).toString('base64url');
  const keyAlias = 'auraclash';

  if (existsSync(jksPath)) {
    throw new Error(`发现已存在的 ${jksPath} 但缺少 ${propsPath}，请恢复 keystore.properties 或清理旧密钥后重试`);
  }
  const gen = spawnSync(
    keytoolBin,
    [
      '-genkeypair', '-v',
      '-keystore', jksPath,
      '-storetype', 'PKCS12',
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', '10000',
      '-alias', keyAlias,
      '-storepass', password,
      '-keypass', password,
      '-dname', 'CN=AuraClash, OU=Client, O=AuraClash, L=Local, ST=Local, C=CN',
    ],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (gen.status !== 0) {
    throw new Error(`生成 Android 签名密钥失败：${gen.stderr?.toString().trim() || `exit ${gen.status}`}`);
  }
  const storeFile = jksPath.replaceAll('\\', '/');
  writeFileSync(propsPath, `storeFile=${storeFile}\npassword=${password}\nkeyAlias=${keyAlias}\n`);
  console.log(`—— 已为本机自动生成 Android 签名配置：${propsPath}`);
}

function collectApks(dir) {
  if (!existsSync(dir)) return [];
  const list = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) list.push(...collectApks(full));
    else if (name.endsWith('-release.apk') && !name.endsWith('-unsigned.apk')) list.push(full);
  }
  return list;
}

function verifyElfPageAlign(readelf, soPath) {
  if (!existsSync(readelf) || !existsSync(soPath)) return;
  const out = execFileSync(readelf, ['-l', soPath], { cwd: ROOT }).toString();
  const aligns = out
    .split(/\r?\n/)
    .filter((l) => /^\s*LOAD\s+/.test(l))
    .map((l) => l.trim().split(/\s+/).pop());
  if (!aligns.length) throw new Error(`未在 ${soPath} 中读取到 ELF LOAD 段`);
  for (const raw of aligns) {
    const val = Number.parseInt(raw, 16);
    if (!Number.isFinite(val) || val < 0x4000) {
      throw new Error(`${soPath} 存在未满足 16KB 页对齐的 LOAD 段（align=${raw}）`);
    }
  }
}

let dockerBackend;
/** 检测本机 Docker；Windows 未安装 Docker Desktop 时自动回落到 WSL2 内的 Docker Engine */
function getDockerBackend() {
  if (dockerBackend) return dockerBackend;
  if (!onWindows || spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0) {
    dockerBackend = { mode: 'native' };
    return dockerBackend;
  }
  const distro = process.env.AURA_WSL_DISTRO ? ['-d', process.env.AURA_WSL_DISTRO] : [];
  if (spawnSync('wsl', [...distro, '--', 'docker', 'info'], { stdio: 'ignore' }).status === 0) {
    console.log(`—— 使用 WSL2 内的 Docker${process.env.AURA_WSL_DISTRO ? `（${process.env.AURA_WSL_DISTRO}）` : ''}`);
    dockerBackend = { mode: 'wsl', distro };
    return dockerBackend;
  }
  throw new Error('未检测到可用的 Docker：请安装并启动 Docker Desktop，或在 WSL2 中安装并启动 docker 服务');
}

function toDockerPath(p) {
  const b = getDockerBackend();
  if (b.mode !== 'wsl') return p;
  return read('wsl', [...b.distro, '--', 'wslpath', '-u', p.replaceAll('\\', '/')]);
}

function dockerArgsAndEnv(args, passEnv = []) {
  const b = getDockerBackend();
  if (b.mode !== 'wsl') return { cmd: 'docker', args, env: process.env };
  const extraWslEnv = passEnv.map((k) => `${k}/u`).join(':');
  const wslEnv = [process.env.WSLENV, extraWslEnv].filter(Boolean).join(':');
  return {
    cmd: 'wsl',
    args: [...b.distro, '--', 'docker', ...args],
    env: wslEnv ? { ...process.env, WSLENV: wslEnv } : process.env,
  };
}

function runDocker(args, passEnv = []) {
  const { cmd, args: finalArgs, env } = dockerArgsAndEnv(args, passEnv);
  run(cmd, finalArgs, { env });
}

function image(name, platform, file = name) {
  const cli = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')).packages['node_modules/@tauri-apps/cli'].version;
  const tag = `aura-pack-${name}`;
  runDocker(['build', ...(platform ? ['--platform', platform] : []), '-t', tag, '--build-arg', `RUST=${rustVersion()}`, '--build-arg', `TAURI_CLI=${cli}`, '-f', `scripts/pack/${file}.Dockerfile`, 'scripts/pack']);
  return tag;
}

/** 异架构的容器要靠模拟。模拟的登记是整个虚拟机共用的，被别的特权容器清掉时，错误只有一句 exec format error */
function emulation(arch) {
  if (arch === { arm64: 'arm64', x64: 'amd64' }[hostArch()]) return;
  const { cmd, args, env } = dockerArgsAndEnv(['run', '--rm', '--platform', `linux/${arch}`, 'ubuntu:22.04', 'true']);
  const r = spawnSync(cmd, args, { cwd: ROOT, env });
  if (`${r.stderr}`.includes('exec format error')) throw new Error(`Docker 里的 ${arch} 模拟没在运行，重启 Docker Desktop 后再打`);
}

/** 源码同步到容器自己的卷里编译：不碰本机的 target，编译缓存也留得住 */
function inDocker(name, platform, script, file) {
  const tag = image(name, platform, file);
  const envKeys = PASS.filter((k) => process.env[k] !== undefined);
  const env = envKeys.flatMap((k) => ['-e', k]);
  const srcMount = `${toDockerPath(ROOT)}:/src:ro`;
  const outMount = `${toDockerPath(OUT)}:/out`;
  runDocker([
    'run', '--rm', ...(platform ? ['--platform', platform] : []), ...env,
    '-v', srcMount, '-v', outMount, '-v', `aura-pack-${name}-work:/work`, '-v', `aura-pack-${name}-registry:/opt/cargo/registry`, '-v', `aura-pack-${name}-cache:/cache`,
    tag, 'bash', '-euo', 'pipefail', '-c',
    `rsync -a --chmod=go-w --delete --exclude /.git --exclude node_modules --exclude target --exclude /packages /src/ /work/\ncd /work\n${script}`,
  ], envKeys);
}

function core(triple) {
  run('node', ['scripts/build-core.mjs'], { env: { ...process.env, TAURI_TARGET_TRIPLE: triple } });
}

const q = (v) => `'${JSON.stringify(v).replaceAll("'", `'\\''`)}'`;

function linux(arch = 'amd64') {
  emulation(arch);
  const triple = { amd64: LINUX, arm64: 'aarch64-unknown-linux-gnu' }[arch];
  core(triple);
  inDocker(arch === 'amd64' ? 'linux' : `linux-${arch}`, `linux/${arch}`, `
(cd guard/service && cargo build --locked --release)
tauri build --target ${triple} --bundles deb --config ${q(COMMON)} --config src-tauri/tauri.isolation.linux.conf.json
cp src-tauri/target/${triple}/release/bundle/deb/*.deb* /out/`, 'linux');
}

const SERVICE = join(ROOT, 'guard/service');

/** 在 Windows 上直接编译。要在 guard/service 里跑 cargo，那里的配置把运行库编进程序 */
function windowsNative() {
  core(WINDOWS);
  run('cargo', ['build', '--locked', '--release', '--target', WINDOWS], { cwd: SERVICE });
  copyFileSync(join(SERVICE, 'target', WINDOWS, 'release/aura-isolation.exe'), join(ROOT, `src-tauri/binaries/aura-isolation-${WINDOWS}.exe`));
  tauri(['build', '--target', WINDOWS, '--bundles', 'nsis', '--config', JSON.stringify(COMMON), '--config', 'src-tauri/tauri.isolation.windows.conf.json']);
  const bundle = join(ROOT, 'src-tauri/target', WINDOWS, 'release/bundle/nsis');
  for (const f of readdirSync(bundle).filter((f) => /-setup\.exe(\.sig)?$/.test(f))) copyFileSync(join(bundle, f), join(OUT, f));
}

function windowsTestNative() {
  core(WINDOWS);
  run('cargo', ['build', '--locked', '--release', '--target', WINDOWS, '--features', 'test-hooks', '--target-dir', 'target/hooks'], { cwd: SERVICE });
  const messages = execFileSync('cargo', ['test', '--locked', '--no-run', '--target', WINDOWS, '--message-format=json'], { cwd: SERVICE, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 }).toString();
  const unit = messages.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).filter((m) => m.executable && m.profile?.test).pop().executable;
  const dir = join(OUT, 'windows-isolation-test');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(SERVICE, 'target/hooks', WINDOWS, 'release/aura-isolation.exe'), join(dir, 'aura-isolation.exe'));
  copyFileSync(join(ROOT, `src-tauri/binaries/aura-core-${WINDOWS}.exe`), join(dir, `aura-core-${WINDOWS}.exe`));
  copyFileSync(join(SERVICE, 'tests/windows/run.py'), join(dir, 'run.py'));
  copyFileSync(unit, join(dir, 'unit-tests.exe'));
  writeFileSync(join(dir, 'run.cmd'), ['@echo off', 'cd /d %~dp0', 'unit-tests.exe || goto end', `python run.py aura-isolation.exe aura-core-${WINDOWS}.exe`, ':end', 'pause', ''].join('\r\n'));
}

function windows() {
  core(WINDOWS);
  inDocker('windows', '', `
(cd guard/service && cargo xwin build --locked --release --target ${WINDOWS})
cp guard/service/target/${WINDOWS}/release/aura-isolation.exe src-tauri/binaries/aura-isolation-${WINDOWS}.exe
tauri build --runner cargo-xwin --target ${WINDOWS} --bundles nsis --config ${q(COMMON)} --config src-tauri/tauri.isolation.windows.conf.json
cp src-tauri/target/${WINDOWS}/release/bundle/nsis/*-setup.exe* /out/`);
}

function windowsTest() {
  core(WINDOWS);
  inDocker('windows', '', `
(cd guard/service && cargo xwin build --locked --release --target ${WINDOWS} --features test-hooks --target-dir target/hooks && cargo xwin test --locked --no-run --target ${WINDOWS})
rm -rf /out/windows-isolation-test && mkdir -p /out/windows-isolation-test
cp guard/service/target/hooks/${WINDOWS}/release/aura-isolation.exe src-tauri/binaries/aura-core-${WINDOWS}.exe guard/service/tests/windows/run.py /out/windows-isolation-test/
cp $(ls -t guard/service/target/${WINDOWS}/debug/deps/aura_isolation-*.exe guard/service/target/${WINDOWS}/debug/build/*/out/aura_isolation-*.exe 2>/dev/null | head -1) /out/windows-isolation-test/unit-tests.exe
printf '@echo off\\r\\ncd /d %%~dp0\\r\\nunit-tests.exe || goto end\\r\\npython run.py aura-isolation.exe aura-core-${WINDOWS}.exe\\r\\n:end\\r\\npause\\r\\n' > /out/windows-isolation-test/run.cmd`);
}

function macos() {
  if (process.platform !== 'darwin') throw new Error('macOS 的安装包只能在 macOS 上打');
  const installed = read(existsSync('/opt/homebrew/opt/rustup/bin/rustup') ? '/opt/homebrew/opt/rustup/bin/rustup' : 'rustup', ['target', 'list', '--installed']);
  for (const triple of ['aarch64-apple-darwin', 'x86_64-apple-darwin']) {
    if (!installed.includes(triple)) {
      console.log(`跳过 ${triple}：先运行 rustup target add ${triple}`);
      continue;
    }
    core(triple);
    run('node', ['scripts/build-guard.mjs'], { env: { ...process.env, TAURI_TARGET_TRIPLE: triple } });
    // 没有证书时用临时签名，签名要完整：只有链接器签名的包，下载后会被系统当成损坏
    const config = { ...COMMON, bundle: { ...COMMON.bundle, macOS: { signingIdentity: process.env.APPLE_SIGNING_IDENTITY ?? '-' } } };
    // CI=true：不打开访达排版窗口
    tauri(['build', '--target', triple, '--bundles', 'app,dmg', '--config', JSON.stringify(config)], { env: { ...process.env, CI: 'true' } });
    const bundle = join(ROOT, 'src-tauri/target', triple, 'release/bundle');
    const app = join(bundle, 'macos/AuraClash.app');
    run('codesign', ['--verify', '--deep', '--strict', app]);
    for (const f of readdirSync(join(bundle, 'dmg')).filter((f) => f.endsWith('.dmg'))) copyFileSync(join(bundle, 'dmg', f), join(OUT, f));
    for (const f of readdirSync(join(bundle, 'macos')).filter((f) => /\.tar\.gz(\.sig)?$/.test(f))) copyFileSync(join(bundle, 'macos', f), join(OUT, f.replace('.app.', `_${triple.split('-')[0]}.app.`)));
  }
}

function android() {
  const { apksignerJar, env, javaBin, keytoolBin, readelf, zipalign } = resolveAndroidEnv();
  const rustupBin = existsSync('/opt/homebrew/opt/rustup/bin/rustup') ? '/opt/homebrew/opt/rustup/bin/rustup' : 'rustup';
  const installed = read(rustupBin, ['target', 'list', '--installed']);
  if (!installed.includes('aarch64-linux-android')) {
    run(rustupBin, ['target', 'add', 'aarch64-linux-android'], { env });
  }

  ensureAndroidKeystore(keytoolBin);
  run('node', ['scripts/build-core.mjs'], { env: { ...env, TAURI_TARGET_TRIPLE: 'aarch64-linux-android' } });

  // BuildTask.kt 在 Windows 无开发者模式时会直接检查 jniLibs 中的 .so，因此先显式编好 Rust 动态库并复制过去
  run('cargo', ['build', '--locked', '--release', '--lib', '--target', 'aarch64-linux-android'], {
    cwd: join(ROOT, 'src-tauri'),
    env,
  });
  const rustSoSrc = join(ROOT, 'src-tauri/target/aarch64-linux-android/release/libauraclash_lib.so');
  const jniDir = join(ROOT, 'src-tauri/gen/android/app/src/main/jniLibs/arm64-v8a');
  mkdirSync(jniDir, { recursive: true });
  const rustSoDst = join(jniDir, 'libauraclash_lib.so');
  copyFileSync(rustSoSrc, rustSoDst);
  const coreSo = join(jniDir, 'libauracore.so');
  verifyElfPageAlign(readelf, coreSo);
  verifyElfPageAlign(readelf, rustSoDst);

  const androidCfg = JSON.stringify({ build: { beforeBuildCommand: '' } });
  try {
    tauri(['android', 'build', '--apk', '--split-per-abi', '--target', 'aarch64', '--ci', '--config', androidCfg], { env });
  } catch (err) {
    const androidDir = join(ROOT, 'src-tauri/gen/android');
    if (!existsSync(join(androidDir, 'app/tauri.properties'))) throw err;
    console.log('—— tauri android CLI 未直接返回，改用 Gradle 兜底完成 APK 装配');
    run(javaBin, ['-classpath', join(androidDir, 'gradle/wrapper/gradle-wrapper.jar'), 'org.gradle.wrapper.GradleWrapperMain', 'assembleArm64Release'], {
      cwd: androidDir,
      env,
    });
  }

  const apkRoot = join(ROOT, 'src-tauri/gen/android/app/build/outputs/apk');
  const apks = collectApks(apkRoot).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!apks.length) throw new Error(`未在 ${apkRoot} 找到已签名的 release APK`);
  const apk = apks[0];

  run(zipalign, ['-c', '-P', '16', '4', apk], { env });
  run(javaBin, ['-jar', apksignerJar, 'verify', '--min-sdk-version', '26', apk], { env });

  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const outApk = join(OUT, `AuraClash_${version}_arm64.apk`);
  copyFileSync(apk, outApk);
}

const TARGETS = { linux: () => linux(), 'linux-arm64': () => linux('arm64'), windows: onWindows ? windowsNative : windows, android, macos, 'windows-test': onWindows ? windowsTestNative : windowsTest };
const asked = process.argv.slice(2);
// Windows 上默认只打 Windows 的；Linux 的要 Docker，要打就写明
const list = asked.length ? asked : onWindows ? ['windows'] : ['linux', 'windows', ...(process.platform === 'darwin' ? ['macos'] : [])];
for (const t of list) if (!TARGETS[t]) throw new Error(`不认识的平台：${t}`);
if (process.env.TAURI_SIGNING_PRIVATE_KEY_PATH && !signing) throw new Error('打更新包请用 TAURI_SIGNING_PRIVATE_KEY，值可以是私钥文件的路径');
if (localEnv?.loaded.length) console.log(`—— 已从 ${localEnv.file} 读取配置：${localEnv.loaded.join('、')}`);
if (process.env.AURA_API_BASE) {
  console.log(`—— 打包模式：运营版（AURA_API_BASE=${process.env.AURA_API_BASE}，后台公钥：${process.env.AURA_LEASE_PUBLIC_KEY ? '已设置' : '未设置'}，更新签名：${signing ? '已开启' : '未开启'}）`);
} else {
  console.log('—— 打包模式：通用基础版（未设置 AURA_API_BASE；如需运营版请在 .env.local 填写）');
}

// cargo 可能不在默认路径里
if (existsSync('/opt/homebrew/opt/rustup/bin')) process.env.PATH = `/opt/homebrew/opt/rustup/bin:${process.env.PATH}`;
mkdirSync(OUT, { recursive: true });
step('构建界面');
npm('run', 'build');
const failed = [];
for (const t of list) {
  const at = Date.now();
  step(`打包 ${t}`);
  try {
    TARGETS[t]();
    console.log(`—— ${t} 完成，用了 ${Math.round((Date.now() - at) / 1000)} 秒`);
  } catch (e) {
    failed.push(t);
    console.error(`—— ${t} 失败：${e.message.split('\n')[0]}`);
  }
}
const files = readdirSync(OUT).filter((f) => /\.(deb|exe|dmg|apk|tar\.gz)$/.test(f)).sort();
rmSync(join(OUT, 'SHA256SUMS'), { force: true });
writeFileSync(join(OUT, 'SHA256SUMS'), files.map((f) => `${createHash('sha256').update(readFileSync(join(OUT, f))).digest('hex')}  ${f}\n`).join(''));
step('packages/');
for (const f of files) console.log(`  ${f}`);
if (failed.length) {
  console.error(`\n没打成：${failed.join('、')}`);
  process.exit(1);
}
