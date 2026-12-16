import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

test('JupyterLab Extension Bundle & Manifest Verification', async (t) => {
  const rootDir = process.cwd();

  await t.test('1. package.json contains valid JupyterLab extension metadata', () => {
    const pkgPath = path.resolve(rootDir, 'package.json');
    assert.ok(fs.existsSync(pkgPath), 'package.json must exist');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

    assert.strictEqual(pkg.name, 'jupyterlab-bopp');
    assert.strictEqual(pkg.version, '0.1.0');
    assert.strictEqual(pkg.license, 'ISC');
    assert.ok(pkg.jupyterlab, 'package.json must have jupyterlab config');
    assert.strictEqual(pkg.jupyterlab.extension, true, 'jupyterlab.extension must be true');
    assert.strictEqual(pkg.jupyterlab.outputDir, 'jupyterlab_bopp/labextension');
    assert.strictEqual(pkg.main, 'lib/index.js');
    assert.strictEqual(pkg.types, 'src/extension/index.ts');
  });

  await t.test('2. Python package structure contains required Jupyter extension hooks', () => {
    const pyInitPath = path.resolve(rootDir, 'jupyterlab_bopp/__init__.py');
    assert.ok(fs.existsSync(pyInitPath), 'jupyterlab_bopp/__init__.py must exist');
    const pyInitContent = fs.readFileSync(pyInitPath, 'utf8');

    assert.ok(
      pyInitContent.includes('def _jupyter_labextension_paths():'),
      '__init__.py must define _jupyter_labextension_paths()'
    );
    assert.ok(
      pyInitContent.includes('"dest": "jupyterlab-bopp"'),
      'Destination must be jupyterlab-bopp'
    );
  });

  await t.test('3. pyproject.toml defines standard hatchling and hatch-jupyter-builder targets without triggering YN0028', () => {
    const pyprojectPath = path.resolve(rootDir, 'pyproject.toml');
    assert.ok(fs.existsSync(pyprojectPath), 'pyproject.toml must exist');
    const pyproject = fs.readFileSync(pyprojectPath, 'utf8');

    assert.ok(pyproject.includes('build-backend = "hatchling.build"'));
    assert.ok(pyproject.includes('"jupyterlab_bopp/labextension" = "share/jupyter/labextensions/jupyterlab-bopp"'));
    assert.ok(pyproject.includes('ensured-targets = [\n    "jupyterlab_bopp/labextension/package.json"'));
    assert.ok(
      pyproject.includes('skip-if-exists = ["jupyterlab_bopp/labextension/package.json"]'),
      'pyproject.toml must skip redundant JS rebuild when prebuilt labextension already exists'
    );
    assert.ok(
      pyproject.includes('npm = ["npm"]'),
      'pyproject.toml must use npm instead of jlpm so Yarn Berry YN0028 lockfile errors do not occur'
    );
    assert.ok(
      !pyproject.includes('npm = ["jlpm"]'),
      'pyproject.toml must not invoke jlpm without a yarn.lock file'
    );

    const ciWorkflowPath = path.resolve(rootDir, '.github/workflows/ci.yml');
    if (fs.existsSync(ciWorkflowPath)) {
      const ciYaml = fs.readFileSync(ciWorkflowPath, 'utf8');
      assert.ok(
        ciYaml.includes('YARN_ENABLE_IMMUTABLE_INSTALLS: "false"'),
        'CI workflow must disable Yarn Berry immutable installs for JupyterLab test job'
      );
    }
  });

  await t.test('4. lib/index.js bundled extension exists and contains extension identifier', async () => {
    const libIndexPath = path.resolve(rootDir, 'lib/index.js');
    if (!fs.existsSync(libIndexPath)) {
      const { execSync } = await import('node:child_process');
      execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });
    }
    assert.ok(fs.existsSync(libIndexPath), 'lib/index.js must exist after build');
    const libContent = fs.readFileSync(libIndexPath, 'utf8');

    assert.ok(
      libContent.includes('jupyterlab-bopp:plugin'),
      'Bundled extension must contain plugin id jupyterlab-bopp:plugin'
    );
    assert.ok(
      libContent.includes('application/vnd.bopp+json'),
      'Bundled extension must register application/vnd.bopp+json'
    );
    assert.ok(
      libContent.includes('application/vnd.bopp+msgpack'),
      'Bundled extension must register application/vnd.bopp+msgpack'
    );
    assert.ok(
      libContent.includes('.bopp') && libContent.includes('.msgpack'),
      'Bundled extension must register .bopp and .msgpack file extensions'
    );
  });

  await t.test('5. jupyterlab_bopp/labextension prebuilt webpack assets and install.json exist', () => {
    const labextDir = path.resolve(rootDir, 'jupyterlab_bopp/labextension');
    assert.ok(fs.existsSync(labextDir), 'jupyterlab_bopp/labextension directory must exist');

    const labextPkg = path.resolve(labextDir, 'package.json');
    assert.ok(fs.existsSync(labextPkg), 'labextension package.json must exist');
    const pkgData = JSON.parse(fs.readFileSync(labextPkg, 'utf8'));
    assert.strictEqual(pkgData.name, 'jupyterlab-bopp');

    const installJsonPath = path.resolve(labextDir, 'install.json');
    assert.ok(fs.existsSync(installJsonPath), 'labextension install.json must exist');
    const installData = JSON.parse(fs.readFileSync(installJsonPath, 'utf8'));
    assert.strictEqual(installData.packageManager, 'python');
    assert.strictEqual(installData.packageName, 'jupyterlab_bopp');

    const staticDir = path.resolve(labextDir, 'static');
    assert.ok(fs.existsSync(staticDir), 'labextension static directory must exist');
    const staticFiles = fs.readdirSync(staticDir);
    const remoteEntry = staticFiles.find(f => f.startsWith('remoteEntry') && f.endsWith('.js'));
    assert.ok(remoteEntry, 'Webpack Module Federation remoteEntry.*.js must be present in labextension/static');
  });

  await t.test('6. Python packaging uses pyproject.toml (ISC, dynamic 0.1.0 version, boppview script)', () => {
    const pyproject = fs.readFileSync(path.resolve(rootDir, 'pyproject.toml'), 'utf8');
    assert.ok(
      pyproject.includes('boppview = "jupyterlab_bopp.cli:main"'),
      'pyproject.toml must declare boppview in [project.scripts]'
    );
    assert.ok(
      pyproject.includes('"jupyterlab_bopp/standalone"'),
      'pyproject.toml must include standalone directory in sdist artifacts'
    );
    assert.ok(
      pyproject.includes('license = "ISC"'),
      'pyproject.toml must declare ISC license'
    );
    assert.ok(
      pyproject.includes('path = "jupyterlab_bopp/_version.py"'),
      'pyproject.toml must read dynamic version from jupyterlab_bopp/_version.py'
    );
    assert.ok(fs.existsSync(path.resolve(rootDir, 'LICENSE')), 'LICENSE file must exist');
    assert.ok(!fs.existsSync(path.resolve(rootDir, 'setup.py')), 'Legacy setup.py must be removed');
    assert.ok(!fs.existsSync(path.resolve(rootDir, 'setup.cfg')), 'Legacy setup.cfg must be removed');

    const versionPy = fs.readFileSync(path.resolve(rootDir, 'jupyterlab_bopp/_version.py'), 'utf8');
    assert.ok(versionPy.includes('__version__ = "0.1.0"'), '_version.py must match 0.1.0');
  });

  await t.test('7. jupyterlab_bopp/cli.py and standalone assets exist', () => {
    const cliPath = path.resolve(rootDir, 'jupyterlab_bopp/cli.py');
    assert.ok(fs.existsSync(cliPath), 'jupyterlab_bopp/cli.py must exist');
    const cliContent = fs.readFileSync(cliPath, 'utf8');
    assert.ok(cliContent.includes('def main('), 'cli.py must define main()');
    assert.ok(cliContent.includes('prog="boppview"'), 'cli.py must configure boppview program name');

    const mainPyPath = path.resolve(rootDir, 'jupyterlab_bopp/__main__.py');
    assert.ok(fs.existsSync(mainPyPath), 'jupyterlab_bopp/__main__.py must exist');

    const standaloneIndex = path.resolve(rootDir, 'jupyterlab_bopp/standalone/index.html');
    assert.ok(fs.existsSync(standaloneIndex), 'jupyterlab_bopp/standalone/index.html must exist');

    const standaloneJs = path.resolve(rootDir, 'jupyterlab_bopp/standalone/standalone.js');
    assert.ok(fs.existsSync(standaloneJs), 'jupyterlab_bopp/standalone/standalone.js must exist');
    const jsSize = fs.statSync(standaloneJs).size;
    assert.ok(jsSize > 100000, 'standalone.js must be a substantial bundle (>100KB)');
  });

  await t.test('8. boppview CLI --help, --version, and HTTP server behavior', async () => {
    const { execFileSync } = await import('node:child_process');
    const helpOutput = execFileSync('python3', ['-m', 'jupyterlab_bopp', '--help'], { cwd: rootDir, encoding: 'utf8' });
    assert.ok(helpOutput.includes('boppview'), 'CLI help must mention boppview');
    assert.ok(helpOutput.includes('--port'), 'CLI help must mention --port option');
    assert.ok(helpOutput.includes('--no-browser'), 'CLI help must mention --no-browser option');

    const versionOutput = execFileSync('python3', ['-m', 'jupyterlab_bopp', '--version'], { cwd: rootDir, encoding: 'utf8' });
    assert.ok(versionOutput.includes('0.1.0'), 'CLI --version must report 0.1.0');

    // Exercise ThreadedBOPPServer directly in Python (in-process thread) for /api/ping, /api/data, and headers
    const serverCheckScript = `
import json, tempfile, threading, urllib.request
from pathlib import Path
from jupyterlab_bopp.cli import ThreadedBOPPServer, load_bopp_file

with tempfile.TemporaryDirectory() as tmp:
    # Directory path must be rejected by load_bopp_file
    _, _, dir_err = load_bopp_file(Path(tmp))
    assert dir_err and "not a regular file" in dir_err

    sample = Path(tmp) / "test.bopp.json"
    payload = {"id": "00000000-0000-5000-8000-000000000001", "bopp_version": "1.0", "media_id": "m1", "payload": {"payload_type": "tag", "value": ["ambient"]}}
    sample.write_text(json.dumps(payload), encoding="utf-8")

    standalone_dir = Path("jupyterlab_bopp/standalone").resolve()
    server = ThreadedBOPPServer(("127.0.0.1", 0), sample, standalone_dir, "dark")
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping") as resp:
            assert resp.status == 200
            assert "Access-Control-Allow-Origin" not in resp.headers
            assert json.loads(resp.read())["status"] == "ok"

        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/data") as resp:
            assert resp.status == 200
            assert "Access-Control-Allow-Origin" not in resp.headers
            data = json.loads(resp.read())
            assert data["error"] is None
            assert data["filename"] == "test.bopp.json"
            assert data["theme"] == "dark"
            assert data["annotation"]["media_id"] == "m1"
    finally:
        server.shutdown()
        server.server_close()
print("CLI_SERVER_OK")
`;
    const serverOut = execFileSync('python3', ['-c', serverCheckScript], { cwd: rootDir, encoding: 'utf8' });
    assert.ok(serverOut.includes('CLI_SERVER_OK'), 'ThreadedBOPPServer API check must pass');
  });

  await t.test('9. .gitignore excludes all build artifacts, bundles, and environment caches', () => {
    const gitignorePath = path.resolve(rootDir, '.gitignore');
    assert.ok(fs.existsSync(gitignorePath), '.gitignore must exist');
    const gitignore = fs.readFileSync(gitignorePath, 'utf8');

    assert.ok(gitignore.includes('jupyterlab_bopp/labextension/'), '.gitignore must ignore jupyterlab_bopp/labextension/');
    assert.ok(gitignore.includes('jupyterlab_bopp/standalone/standalone.js'), '.gitignore must ignore standalone.js');
    assert.ok(gitignore.includes('lib/'), '.gitignore must ignore lib/');
    assert.ok(gitignore.includes('src/types/generated/'), '.gitignore must ignore src/types/generated/');
    assert.ok(gitignore.includes('.pnp.*'), '.gitignore must ignore .pnp.*');
    assert.ok(gitignore.includes('.yarn/'), '.gitignore must ignore .yarn/');
    assert.ok(gitignore.includes('yarn.lock'), '.gitignore must ignore yarn.lock');
    assert.ok(gitignore.includes('__pycache__/'), '.gitignore must ignore __pycache__/');
  });
});


