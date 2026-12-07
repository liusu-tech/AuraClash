// 构建 AuraCore（Go）并放到 Tauri sidecar 目录（或 Android jniLibs 目录）。
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const triple = process.env.TAURI_TARGET_TRIPLE
  || execSync('rustc -vV').toString().match(/host: (\S+)/)[1];

const androidTargets = {
  'aarch64-linux-android': { arch: 'arm64', abi: 'arm64-v8a', cgo: false },
  'x86_64-linux-android': { arch: 'amd64', abi: 'x86_64', cgo: true, ccName: 'x86_64-linux-android26-clang' },
};

const desktopTargets = {
  'aarch64-apple-darwin': ['darwin', 'arm64'],
  'x86_64-apple-darwin': ['darwin', 'amd64'],
  'x86_64-pc-windows-msvc': ['windows', 'amd64'],
  'aarch64-pc-windows-msvc': ['windows', 'arm64'],
  'x86_64-unknown-linux-gnu': ['linux', 'amd64'],
  'aarch64-unknown-linux-gnu': ['linux', 'arm64'],
};

const mihomoVersion = execSync('go list -m -f "{{.Version}}" github.com/metacubex/mihomo', { cwd: join(root, 'core') }).toString().trim();
const ldflags = `-s -w -X github.com/metacubex/mihomo/constant.Version=${mihomoVersion}`;

function findNdkCompiler(name) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const ndkRoot = process.env.NDK_HOME || (sdk && existsSync(join(sdk, 'ndk')) ? join(sdk, 'ndk', readdirSync(join(sdk, 'ndk')).sort().at(-1) ?? '') : '');
  if (!ndkRoot) throw new Error('编译 x86_64-linux-android 内核需要配置 NDK_HOME 或 ANDROID_HOME');
  const hostTag = process.platform === 'win32' ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  const cc = join(ndkRoot, 'toolchains/llvm/prebuilt', hostTag, 'bin', `${name}${suffix}`);
  if (!existsSync(cc)) throw new Error(`找不到 Android NDK 编译器：${cc}`);
  return cc;
}

if (androidTargets[triple]) {
  const spec = androidTargets[triple];
  const outDir = join(root, 'src-tauri/gen/android/app/src/main/jniLibs', spec.abi);
  mkdirSync(outDir, { recursive: true });
  const out = join(outDir, 'libauracore.so');
  const env = { ...process.env, GOOS: 'android', GOARCH: spec.arch, CGO_ENABLED: spec.cgo ? '1' : '0' };
  if (spec.cgo) env.CC = findNdkCompiler(spec.ccName);
  console.log(`构建 Android AuraCore → ${out}`);
  execSync(`go build -trimpath -tags with_gvisor,cmfa -ldflags "${ldflags}" -o "${out}" .`, {
    cwd: join(root, 'core'),
    stdio: 'inherit',
    env,
  });
} else if (desktopTargets[triple]) {
  const [goos, goarch] = desktopTargets[triple];
  const ext = goos === 'windows' ? '.exe' : '';
  const outDir = join(root, 'src-tauri', 'binaries');
  mkdirSync(outDir, { recursive: true });
  const out = join(outDir, `aura-core-${triple}${ext}`);
  console.log(`构建 AuraCore → ${out}`);
  execSync(`go build -trimpath -tags with_gvisor -ldflags "${ldflags}" -o "${out}" .`, {
    cwd: join(root, 'core'),
    stdio: 'inherit',
    env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: '0' },
  });
} else {
  throw new Error(`不支持的目标平台：${triple}`);
}
