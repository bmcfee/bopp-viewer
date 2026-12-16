/**
 * @license
 * SPDX-License-Identifier: ISC
 *
 * JupyterLab Extension & Standalone CLI Bundler Script
 * 1. Bundles TypeScript extension into lib/index.js with esbuild
 * 2. Compiles Webpack Module Federation bundle into jupyterlab_bopp/labextension
 * 3. Generates install.json and Python package manifests
 * 4. Bundles standalone boppview viewer into jupyterlab_bopp/standalone/standalone.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

async function prepareLabExtension() {
  const rootDir = process.cwd();
  const rootPkg = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf-8'));
  const pkgVersion = rootPkg.version || '0.1.0';

  const pyPkgDir = path.resolve(rootDir, 'jupyterlab_bopp');
  const labextDir = path.resolve(pyPkgDir, 'labextension');
  const libDir = path.resolve(rootDir, 'lib');
  const coreMetaDir = path.resolve(rootDir, '.core-meta');

  console.log(`[JupyterLab Bundler] 1. Bundling TypeScript extension v${pkgVersion} to lib/index.js...`);
  fs.mkdirSync(libDir, { recursive: true });

  const extensionEntry = path.resolve(rootDir, 'src/extension/index.ts');
  const libOutput = path.resolve(libDir, 'index.js');
  const esbuild = await import('esbuild');

  await esbuild.build({
    entryPoints: [extensionEntry],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    external: ['@jupyterlab/*', '@lumino/*'],
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    outfile: libOutput,
  });

  console.log('[JupyterLab Bundler] 2. Preparing core-meta configuration...');
  fs.mkdirSync(coreMetaDir, { recursive: true });
  const coreMetaPackageJsonPath = path.join(coreMetaDir, 'package.json');
  const req = createRequire(path.resolve(rootDir, 'package.json'));

  let coreMetaContent = null;

  try {
    const resolvedCoreMeta = req.resolve('@jupyterlab/core-meta/core.package.json');
    coreMetaContent = fs.readFileSync(resolvedCoreMeta, 'utf-8');
  } catch {
    const directPath = path.resolve(rootDir, 'node_modules/@jupyterlab/core-meta/core.package.json');
    if (fs.existsSync(directPath)) {
      coreMetaContent = fs.readFileSync(directPath, 'utf-8');
    }
  }

  if (!coreMetaContent) {
    const fallbackCoreMeta = {
      name: '@jupyterlab/application-top',
      version: '4.5.0',
      dependencies: {
        '@jupyterlab/application': '^4.0.0',
        '@jupyterlab/apputils': '^4.0.0',
        '@jupyterlab/docregistry': '^4.0.0',
        '@jupyterlab/rendermime': '^4.0.0',
        '@jupyterlab/rendermime-interfaces': '^3.0.0',
        '@lumino/widgets': '^2.0.0',
        react: '^18.2.0',
        'react-dom': '^18.2.0',
      },
      resolutions: {},
      jupyterlab: {
        singletonPackages: [
          '@jupyterlab/application',
          '@jupyterlab/apputils',
          '@jupyterlab/docregistry',
          '@jupyterlab/rendermime',
          '@jupyterlab/rendermime-interfaces',
          '@lumino/algorithm',
          '@lumino/application',
          '@lumino/commands',
          '@lumino/coreutils',
          '@lumino/disposable',
          '@lumino/messaging',
          '@lumino/properties',
          '@lumino/signaling',
          '@lumino/virtualdom',
          '@lumino/widgets',
          'react',
          'react-dom',
        ],
        linkedPackages: {},
        staticDir: '../static',
      },
    };
    coreMetaContent = JSON.stringify(fallbackCoreMeta, null, 2);
  }

  fs.writeFileSync(coreMetaPackageJsonPath, coreMetaContent, 'utf-8');

  console.log('[JupyterLab Bundler] 3. Running build-labextension webpack compiler...');
  let buildLabExtScript;
  try {
    buildLabExtScript = req.resolve('@jupyterlab/builder/lib/build-labextension.js');
  } catch {
    buildLabExtScript = path.resolve(rootDir, 'node_modules/@jupyterlab/builder/lib/build-labextension.js');
  }

  if (!fs.existsSync(buildLabExtScript)) {
    throw new Error(`@jupyterlab/builder build script not found at ${buildLabExtScript}`);
  }

  execFileSync(process.execPath, [buildLabExtScript, '--core-path', coreMetaDir, rootDir], {
    stdio: 'inherit',
    cwd: rootDir,
  });

  console.log('[JupyterLab Bundler] 4. Writing install.json and Python package metadata...');
  fs.mkdirSync(labextDir, { recursive: true });
  const installJson = {
    packageManager: 'python',
    packageName: 'jupyterlab_bopp',
    uninstallInstructions: 'Use your Python package manager (pip, conda, etc.) to uninstall jupyterlab_bopp',
  };
  const installJsonStr = JSON.stringify(installJson, null, 2) + '\n';
  fs.writeFileSync(path.join(labextDir, 'install.json'), installJsonStr, 'utf-8');
  fs.writeFileSync(path.join(rootDir, 'install.json'), installJsonStr, 'utf-8');
  fs.writeFileSync(path.join(pyPkgDir, 'install.json'), installJsonStr, 'utf-8');

  const pyPkgPackageJson = {
    name: rootPkg.name || 'jupyterlab-bopp',
    version: pkgVersion,
    description: rootPkg.description,
    license: rootPkg.license || 'ISC',
    keywords: rootPkg.keywords || ['jupyter', 'jupyterlab', 'jupyterlab-extension'],
    main: 'lib/index.js',
    dependencies: {
      process: rootPkg.dependencies?.process || '^0.11.10',
      'path-browserify': rootPkg.dependencies?.['path-browserify'] || '^1.0.1',
    },
    devDependencies: {
      '@jupyterlab/builder': rootPkg.devDependencies?.['@jupyterlab/builder'] || '^4.5.11',
    },
    jupyterlab: {
      extension: true,
      outputDir: 'labextension',
      webpackConfig: 'webpack.config.cjs',
    },
  };
  fs.writeFileSync(
    path.join(pyPkgDir, 'package.json'),
    JSON.stringify(pyPkgPackageJson, null, 2) + '\n',
    'utf-8'
  );

  console.log('[JupyterLab Bundler] 5. Bundling standalone boppview CLI viewer...');
  const standaloneDir = path.resolve(pyPkgDir, 'standalone');
  fs.mkdirSync(standaloneDir, { recursive: true });
  const standaloneEntry = path.resolve(rootDir, 'src/standalone/index.ts');
  const standaloneOutput = path.resolve(standaloneDir, 'standalone.js');

  await esbuild.build({
    entryPoints: [standaloneEntry],
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'iife',
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    outfile: standaloneOutput,
  });

  console.log('[JupyterLab Bundler] Build complete! Extension ready in jupyterlab_bopp/labextension');
}

prepareLabExtension().catch(err => {
  console.error('[JupyterLab Bundler] Build failed:', err);
  process.exit(1);
});
