import fs from 'node:fs';
import path from 'node:path';
import type { ProfileNote, ProjectKind, ProjectProfile } from './types';

/*
 * Project type detection. When a new (not yet configured) folder is selected,
 * PushFTP fills in the settings that fit that project instead of one generic default:
 * which folder to upload, which build command to run, and which paths must never
 * reach the server (e.g. WordPress' wp-config.php).
 */

export const BASE_IGNORE = ['node_modules/', '.env', '.env.*'];

const LABELS: Record<ProjectKind, string> = {
  wordpress: 'WordPress',
  laravel: 'Laravel',
  php: 'PHP',
  static: 'HTML / CSS / JS',
  next: 'Next.js (static export)',
  nuxt: 'Nuxt (generate)',
  gatsby: 'Gatsby',
  sveltekit: 'SvelteKit',
  astro: 'Astro',
  vite: 'Vite',
  cra: 'Create React App',
  'vue-cli': 'Vue CLI',
  angular: 'Angular',
  eleventy: 'Eleventy',
  'node-build': 'Node.js (build)',
  unknown: 'Web'
};

function exists(dir: string, rel: string): boolean {
  try {
    return fs.existsSync(path.join(dir, rel));
  } catch {
    return false;
  }
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function hasRootFileWithExt(dir: string, ext: string): boolean {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .some((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(ext));
  } catch {
    return false;
  }
}

function runScript(dir: string, script: string): string {
  if (exists(dir, 'pnpm-lock.yaml')) return `pnpm run ${script}`;
  if (exists(dir, 'yarn.lock')) return `yarn ${script}`;
  if (exists(dir, 'bun.lockb') || exists(dir, 'bun.lock')) return `bun run ${script}`;
  return `npm run ${script}`;
}

function angularOutputDir(dir: string): string {
  const angular = readJson<{
    projects?: Record<
      string,
      { architect?: { build?: { builder?: string; options?: { outputPath?: string | { base?: string } } } } }
    >;
  }>(path.join(dir, 'angular.json'));
  const first = angular?.projects ? Object.values(angular.projects)[0] : undefined;
  const build = first?.architect?.build;
  const out = build?.options?.outputPath;
  const base = typeof out === 'string' ? out : out?.base;
  if (!base) return 'dist';
  // The Angular 17+ "application" builder puts the browser bundle in a /browser subfolder
  return build?.builder?.includes(':application') ? `${base}/browser` : base;
}

function make(kind: ProjectKind, localDir: string, buildCommand: string, extraIgnore: string[] = [], notes: ProfileNote[] = []): ProjectProfile {
  return {
    kind,
    label: LABELS[kind],
    localDir,
    buildCommand,
    ignore: Array.from(new Set([...BASE_IGNORE, ...extraIgnore])),
    notes
  };
}

export function detectProjectProfile(projectDir: string): ProjectProfile {
  const dir = path.resolve(projectDir);

  // 1. WordPress: never overwrite the live wp-config.php or user uploads
  if (
    exists(dir, 'wp-config.php') ||
    exists(dir, 'wp-config-sample.php') ||
    (exists(dir, 'wp-content') && exists(dir, 'wp-includes'))
  ) {
    return make(
      'wordpress',
      '.',
      '',
      ['wp-config.php', 'wp-content/uploads/', 'wp-content/cache/', 'wp-content/upgrade/', 'wp-content/debug.log'],
      ['profileNoteWordpress']
    );
  }

  // 2. Laravel: upload the app (vendor included, shared hosts have no composer) but not runtime caches
  if (exists(dir, 'artisan') && exists(dir, 'composer.json')) {
    return make(
      'laravel',
      '.',
      '',
      [
        'storage/logs/',
        'storage/framework/cache/',
        'storage/framework/sessions/',
        'storage/framework/views/',
        'tests/'
      ],
      ['profileNoteLaravel']
    );
  }

  // 3. JavaScript projects that need a build step
  const pkg = readJson<{
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  }>(path.join(dir, 'package.json'));

  if (pkg) {
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const has = (name: string) => Object.prototype.hasOwnProperty.call(deps, name);
    const scripts = pkg.scripts ?? {};
    const build = scripts.build ? runScript(dir, 'build') : '';

    if (has('next') && build) return make('next', 'out', build, [], ['profileNoteNext']);
    if (has('nuxt') && (scripts.generate || build)) {
      return make('nuxt', '.output/public', scripts.generate ? runScript(dir, 'generate') : build);
    }
    if (has('gatsby') && build) return make('gatsby', 'public', build);
    if (has('@sveltejs/kit') && build) return make('sveltekit', 'build', build);
    if (has('astro') && build) return make('astro', 'dist', build);
    if (has('@angular/core') && build) return make('angular', angularOutputDir(dir), build);
    if (has('@11ty/eleventy') && build) return make('eleventy', '_site', build);
    if (has('react-scripts') && build) return make('cra', 'build', build);
    if (has('@vue/cli-service') && build) return make('vue-cli', 'dist', build);
    if (has('vite') && build) return make('vite', 'dist', build);
  }

  // 4. Plain PHP or HTML sites: upload the folder as it is
  if (hasRootFileWithExt(dir, '.php')) {
    return make('php', '.', '', pkg ? ['package.json', 'package-lock.json'] : []);
  }
  if (exists(dir, 'index.html') || exists(dir, 'index.htm') || hasRootFileWithExt(dir, '.html')) {
    return make('static', '.', '', pkg ? ['package.json', 'package-lock.json'] : []);
  }

  // 5. Some other Node project with a build script
  if (pkg?.scripts?.build) {
    const out = exists(dir, 'build') && !exists(dir, 'dist') ? 'build' : 'dist';
    return make('node-build', out, runScript(dir, 'build'));
  }

  return make('unknown', '.', '');
}
